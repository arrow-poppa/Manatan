use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use tracing::error;
use wordbase_api::{
    DictionaryId, FrequencyValue, Record, RecordEntry, RecordId, Span, Term,
    dict::yomitan::{Glossary, GlossaryTag, structured},
};

use crate::{
    deinflector::{Deinflector, Language as DeinflectLanguage},
    state::{AppState, StoredRecord},
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KanjiEntry {
    pub character: String,
    pub dictionary_name: String,
    pub onyomi: Vec<String>,
    pub kunyomi: Vec<String>,
    pub tags: Vec<String>,
    pub meanings: Vec<String>,
    pub stats: std::collections::HashMap<String, String>,
    pub frequencies: Vec<KanjiFrequency>,
    #[serde(skip_serializing)]
    pub priority: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KanjiFrequency {
    pub dictionary_name: String,
    pub value: String,
}

pub struct LookupService {
    deinflector: Deinflector,
}

const COMPACT_GLOSSARY_BIN_V1_PREFIX: &[u8; 4] = b"MGB1";
const COMPACT_GLOSSARY_JSON_V1_PREFIX: &[u8; 4] = b"MGC1";

pub const CHAR_SCAN_MAX_CHARS: usize = 24;
pub const WORD_SCAN_MAX_WORDS: usize = 6;
pub const WORD_SCAN_MAX_CHARS: usize = 64;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LookupResolution {
    #[default]
    Character,
    Word,
}

impl LookupResolution {
    pub fn from_param(value: Option<&str>) -> Self {
        match value.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
            Some("word") => Self::Word,
            _ => Self::Character,
        }
    }
}

#[derive(Deserialize)]
struct CompactGlossaryPayloadV1 {
    popularity: i64,
    content_raw: Vec<Box<RawValue>>,
    #[serde(default)]
    definition_tags_raw: Option<String>,
    #[serde(default)]
    term_tags_raw: Option<String>,
    #[serde(default)]
    reading: Option<String>,
    #[serde(default)]
    headword: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Candidate {
    pub word: String,
    pub source_len: usize,
    pub _reason: String,
}

impl Default for LookupService {
    fn default() -> Self {
        Self::new()
    }
}

impl LookupService {
    pub fn new() -> Self {
        Self {
            deinflector: Deinflector::new(),
        }
    }

    pub fn unload_tokenizer(&self) {}

    pub fn search(
        &self,
        state: &AppState,
        text: &str,
        cursor_offset: usize,
        language: DeinflectLanguage,
    ) -> Vec<(RecordEntry, Option<Vec<GlossaryTag>>)> {
        self.search_with_resolution(
            state,
            text,
            cursor_offset,
            language,
            LookupResolution::Character,
        )
    }

    pub fn search_with_resolution(
        &self,
        state: &AppState,
        text: &str,
        cursor_offset: usize,
        language: DeinflectLanguage,
        resolution: LookupResolution,
    ) -> Vec<(RecordEntry, Option<Vec<GlossaryTag>>)> {
        let mut results = Vec::new();
        let mut processed_candidates = HashSet::new();

        let conn = match state.pool.get() {
            Ok(c) => c,
            Err(e) => {
                error!("❌ Failed to get DB connection: {}", e);
                return vec![];
            }
        };

        let dict_configs: HashMap<DictionaryId, (bool, i64)> = {
            let dicts = state.dictionaries.read().expect("lock");
            dicts
                .iter()
                .map(|(id, d)| (*id, (d.enabled, d.priority)))
                .collect()
        };

        let mut stmt = match conn.prepare("SELECT dictionary_id, json FROM terms WHERE term = ?") {
            Ok(s) => s,
            Err(e) => {
                error!("❌ DB Prepare Error: {}", e);
                return vec![];
            }
        };

        let start_index = self.snap_to_char_boundary(text, cursor_offset);
        if start_index >= text.len() {
            return vec![];
        }

        let search_text = &text[start_index..];
        let mut decoder = snap::raw::Decoder::new();

        let substrings: Vec<String> = match resolution {
            LookupResolution::Character => {
                let chars: Vec<char> = search_text.chars().take(CHAR_SCAN_MAX_CHARS).collect();
                (1..=chars.len())
                    .rev()
                    .map(|len| chars[0..len].iter().collect())
                    .collect()
            }
            LookupResolution::Word => collect_word_bounded_prefixes(search_text),
        };

        for substring in substrings {
            let len = substring.chars().count();

            // Skip single character Latin/Symbol lookups in character mode unless explicitly desired
            if resolution == LookupResolution::Character
                && should_skip_single_character(language)
                && len < 2
                && !substring.eq_ignore_ascii_case("a")
                && !substring.eq_ignore_ascii_case("i")
            {
                continue;
            }

            let lookup_substring = match resolution {
                LookupResolution::Word => normalize_word_mode_apostrophes(&substring),
                LookupResolution::Character => substring.clone(),
            };
            let candidates = self.generate_candidates(&lookup_substring, language);

            for candidate in candidates {
                if !self.is_valid_candidate(&lookup_substring, &candidate.word, language) {
                    continue;
                }

                if processed_candidates.contains(&candidate.word) {
                    continue;
                }
                processed_candidates.insert(candidate.word.clone());

                let rows = stmt.query_map(rusqlite::params![candidate.word], |row| {
                    let dict_id: i64 = row.get(0)?;
                    let compressed: Vec<u8> = row.get(1)?;
                    Ok((dict_id, compressed))
                });

                if let Ok(mapped_rows) = rows {
                    for (dict_id_raw, compressed_data) in mapped_rows.flatten() {
                        let dict_id = DictionaryId(dict_id_raw);

                        if let Some((enabled, _)) = dict_configs.get(&dict_id)
                            && !*enabled
                        {
                            continue;
                        }

                        if let Ok(decompressed) = decoder.decompress_vec(&compressed_data)
                            && let Some(mut stored) =
                                Self::decode_stored_record_payload(&decompressed)
                        {
                            stored.dictionary_id = dict_id;
                            let match_len = candidate.source_len;

                            let headword = stored
                                .headword
                                .as_deref()
                                .unwrap_or(candidate.word.as_str());
                            let term_obj =
                                Term::from_parts(Some(headword), stored.reading.as_deref())
                                    .unwrap_or_else(|| {
                                        Term::from_headword(headword.to_string())
                                            .expect("headword should produce a valid term")
                                    });

                            let freq = if let Record::YomitanGlossary(g) = &stored.record {
                                g.popularity
                            } else {
                                0
                            };

                            results.push((
                                RecordEntry {
                                    span_bytes: Span {
                                        start: 0,
                                        end: candidate.word.len() as u64,
                                    },
                                    span_chars: Span {
                                        start: 0,
                                        end: match_len as u64,
                                    },
                                    source: stored.dictionary_id,
                                    term: term_obj,
                                    record_id: RecordId(0),
                                    record: stored.record.clone(),
                                    profile_sorting_frequency: None,
                                    source_sorting_frequency: Some(FrequencyValue::Rank(freq)),
                                },
                                stored.term_tags,
                            ));
                        }
                    }
                }
            }
        }

        results.sort_by(|a, b| {
            let len_cmp = b.0.span_chars.end.cmp(&a.0.span_chars.end);
            if len_cmp != std::cmp::Ordering::Equal {
                return len_cmp;
            }

            let prio_a = dict_configs
                .get(&a.0.source)
                .map(|(_, p)| *p)
                .unwrap_or(999);
            let prio_b = dict_configs
                .get(&b.0.source)
                .map(|(_, p)| *p)
                .unwrap_or(999);

            let prio_cmp = prio_a.cmp(&prio_b);
            if prio_cmp != std::cmp::Ordering::Equal {
                return prio_cmp;
            }

            let get_val = |f: Option<&FrequencyValue>| -> i64 {
                match f {
                    Some(FrequencyValue::Rank(v)) => *v,
                    Some(FrequencyValue::Occurrence(v)) => *v,
                    None => 0,
                }
            };
            get_val(b.0.source_sorting_frequency.as_ref())
                .cmp(&get_val(a.0.source_sorting_frequency.as_ref()))
        });

        results
    }

    fn decode_stored_record_payload(payload: &[u8]) -> Option<StoredRecord> {
        if payload.starts_with(COMPACT_GLOSSARY_BIN_V1_PREFIX) {
            return Self::decode_compact_glossary_payload_binary(
                &payload[COMPACT_GLOSSARY_BIN_V1_PREFIX.len()..],
            );
        }
        if payload.starts_with(COMPACT_GLOSSARY_JSON_V1_PREFIX) {
            return Self::decode_compact_glossary_payload_json(
                &payload[COMPACT_GLOSSARY_JSON_V1_PREFIX.len()..],
            );
        }
        serde_json::from_slice::<StoredRecord>(payload).ok()
    }

    fn decode_compact_glossary_payload_json(payload: &[u8]) -> Option<StoredRecord> {
        let compact = serde_json::from_slice::<CompactGlossaryPayloadV1>(payload).ok()?;
        let tags = compact
            .definition_tags_raw
            .as_deref()
            .map(Self::parse_space_separated_tags)
            .unwrap_or_default();
        let term_tags = compact
            .term_tags_raw
            .as_deref()
            .map(Self::parse_space_separated_tags)
            .filter(|parsed| !parsed.is_empty());

        let mut content = Vec::new();
        for raw in compact.content_raw {
            let raw = raw.get();
            let trimmed = raw.trim_start();
            if trimmed.starts_with('"') {
                if let Ok(value) = serde_json::from_str::<String>(raw) {
                    content.push(structured::Content::String(value));
                }
            } else if trimmed.starts_with('{') || trimmed.starts_with('[') {
                content.push(structured::Content::String(raw.to_string()));
            }
        }

        Some(StoredRecord {
            dictionary_id: DictionaryId(0),
            record: Record::YomitanGlossary(Glossary {
                popularity: compact.popularity,
                tags,
                content,
            }),
            term_tags,
            reading: compact.reading,
            headword: compact.headword,
        })
    }

    fn decode_compact_glossary_payload_binary(payload: &[u8]) -> Option<StoredRecord> {
        let mut offset = 0usize;

        let popularity = Self::read_i64_le(payload, &mut offset)?;
        let content_count = Self::read_u32_le(payload, &mut offset)? as usize;
        let mut content = Vec::with_capacity(content_count);
        for _ in 0..content_count {
            let raw = Self::read_len_prefixed_str(payload, &mut offset)?;
            let trimmed = raw.trim_start();
            if trimmed.starts_with('"') {
                if let Ok(value) = serde_json::from_str::<String>(raw) {
                    content.push(structured::Content::String(value));
                }
            } else if trimmed.starts_with('{') || trimmed.starts_with('[') {
                content.push(structured::Content::String(raw.to_string()));
            }
        }

        let definition_tags_raw = Self::read_opt_string(payload, &mut offset)?;
        let term_tags_raw = Self::read_opt_string(payload, &mut offset)?;
        let reading = Self::read_opt_string(payload, &mut offset)?;
        let headword = Self::read_opt_string(payload, &mut offset)?;
        if offset != payload.len() {
            return None;
        }

        let tags = definition_tags_raw
            .as_deref()
            .map(Self::parse_space_separated_tags)
            .unwrap_or_default();
        let term_tags = term_tags_raw
            .as_deref()
            .map(Self::parse_space_separated_tags)
            .filter(|parsed| !parsed.is_empty());

        Some(StoredRecord {
            dictionary_id: DictionaryId(0),
            record: Record::YomitanGlossary(Glossary {
                popularity,
                tags,
                content,
            }),
            term_tags,
            reading,
            headword,
        })
    }

    fn read_u32_le(bytes: &[u8], offset: &mut usize) -> Option<u32> {
        let end = offset.checked_add(4)?;
        let slice = bytes.get(*offset..end)?;
        let mut arr = [0u8; 4];
        arr.copy_from_slice(slice);
        *offset = end;
        Some(u32::from_le_bytes(arr))
    }

    fn read_i64_le(bytes: &[u8], offset: &mut usize) -> Option<i64> {
        let end = offset.checked_add(8)?;
        let slice = bytes.get(*offset..end)?;
        let mut arr = [0u8; 8];
        arr.copy_from_slice(slice);
        *offset = end;
        Some(i64::from_le_bytes(arr))
    }

    fn read_len_prefixed_str<'a>(bytes: &'a [u8], offset: &mut usize) -> Option<&'a str> {
        let len = Self::read_u32_le(bytes, offset)? as usize;
        let end = offset.checked_add(len)?;
        let slice = bytes.get(*offset..end)?;
        *offset = end;
        std::str::from_utf8(slice).ok()
    }

    fn read_opt_string(bytes: &[u8], offset: &mut usize) -> Option<Option<String>> {
        let len = Self::read_u32_le(bytes, offset)?;
        if len == u32::MAX {
            return Some(None);
        }
        let len = len as usize;
        let end = offset.checked_add(len)?;
        let slice = bytes.get(*offset..end)?;
        *offset = end;
        Some(Some(String::from_utf8(slice.to_vec()).ok()?))
    }

    fn parse_space_separated_tags(raw: &str) -> Vec<GlossaryTag> {
        let mut seen = HashSet::new();
        let mut tags = Vec::new();
        for tag in raw.split_whitespace() {
            if !tag.is_empty() && seen.insert(tag.to_string()) {
                tags.push(GlossaryTag {
                    name: tag.to_string(),
                    category: String::new(),
                    description: String::new(),
                    order: 0,
                });
            }
        }
        tags
    }

    pub fn search_kanji(
        &self,
        state: &AppState,
        text: &str,
        cursor_offset: usize,
    ) -> Vec<KanjiEntry> {
        use wordbase_api::DictionaryId;
        let mut results = Vec::new();

        let conn = match state.pool.get() {
            Ok(c) => c,
            Err(_) => return results,
        };

        let dict_configs: std::collections::HashMap<DictionaryId, (bool, String, i64)> = {
            let dicts = state.dictionaries.read().expect("lock");
            dicts
                .iter()
                .map(|(id, d)| (*id, (d.enabled, d.name.clone(), d.priority)))
                .collect()
        };

        let start_index = self.snap_to_char_boundary(text, cursor_offset);
        if start_index >= text.len() {
            return results;
        }

        let search_text = &text[start_index..];
        let chars: Vec<char> = search_text.chars().take(10).collect();

        for len in (1..=chars.len()).rev() {
            let character: String = chars[0..len].iter().collect();
            if character.chars().count() != len {
                continue;
            }

            let mut kanji_stmt = match conn.prepare(
                "SELECT dictionary_id, onyomi, kunyomi, tags, meanings, stats FROM kanji WHERE character = ?"
            ) {
                Ok(s) => s,
                Err(_) => continue,
            };

            let mut meta_stmt = match conn.prepare(
                "SELECT km.meta_type, km.data, d.name FROM kanji_meta km JOIN dictionaries d ON km.dictionary_id = d.id WHERE km.character = ?"
            ) {
                Ok(s) => s,
                Err(_) => continue,
            };

            // Use query_map to get ALL kanji entries for this character (not just first)
            let kanji_iter = match kanji_stmt.query_map(rusqlite::params![&character], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1).unwrap_or_default(),
                    row.get::<_, String>(2).unwrap_or_default(),
                    row.get::<_, String>(3).unwrap_or_default(),
                    row.get::<_, String>(4).unwrap_or_default(),
                    row.get::<_, String>(5).unwrap_or_default(),
                ))
            }) {
                Ok(iter) => iter,
                Err(_) => continue,
            };

            // Query kanji_meta for frequencies
            let meta_result = meta_stmt.query_map(rusqlite::params![&character], |row| {
                Ok::<_, rusqlite::Error>((
                    row.get::<_, String>(0)?,                    // meta_type
                    row.get::<_, String>(1).unwrap_or_default(), // data
                    row.get::<_, String>(2).unwrap_or_default(), // dict name
                ))
            });

            // Build frequencies map: dict_id -> Vec<(dict_name, value)>
            let mut freq_map: std::collections::HashMap<i64, Vec<(String, String)>> =
                std::collections::HashMap::new();

            if let Ok(meta_iter) = meta_result {
                for (meta_type, data, dict_name) in meta_iter.flatten() {
                    if meta_type == "freq" {
                        // Parse frequency data - try JSON first, otherwise use as-is
                        let freq_value: String = serde_json::from_str(&data).unwrap_or(data);
                        freq_map.entry(0).or_default().push((dict_name, freq_value));
                    }
                }
            }

            // Process ALL kanji entries for this character
            for kanji_result in kanji_iter.flatten() {
                let (dict_id, onyomi, kunyomi, tags, meanings_json, stats_json) = kanji_result;
                let dict_id = DictionaryId(dict_id);

                let (enabled, dict_name, priority) =
                    if let Some(config) = dict_configs.get(&dict_id) {
                        if !config.0 {
                            continue;
                        }
                        (config.0, config.1.clone(), config.2)
                    } else {
                        // Get dictionary name and priority for this kanji - look up from DB directly to ensure we get the name
                        conn.query_row(
                            "SELECT enabled, name, priority FROM dictionaries WHERE id = ?",
                            rusqlite::params![dict_id.0],
                            |row| {
                                Ok((
                                    row.get::<_, bool>(0)?,
                                    row.get::<_, String>(1)?,
                                    row.get::<_, i64>(2)?,
                                ))
                            },
                        )
                        .unwrap_or((true, "Unknown".to_string(), 999))
                    };

                if !enabled {
                    continue;
                }

                let onyomi_vec: Vec<String> = onyomi.split_whitespace().map(String::from).collect();
                let kunyomi_vec: Vec<String> =
                    kunyomi.split_whitespace().map(String::from).collect();
                let tags_vec: Vec<String> = tags.split_whitespace().map(String::from).collect();
                let meanings: Vec<String> =
                    serde_json::from_str(&meanings_json).unwrap_or_default();
                let stats: std::collections::HashMap<String, String> =
                    serde_json::from_str(&stats_json).unwrap_or_default();

                // Get frequencies for this dictionary
                let frequencies: Vec<KanjiFrequency> = freq_map
                    .get(&dict_id.0)
                    .map(|vec| {
                        vec.iter()
                            .map(|(dict_name, value)| KanjiFrequency {
                                dictionary_name: dict_name.clone(),
                                value: value.clone(),
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                results.push(KanjiEntry {
                    character: character.clone(),
                    dictionary_name: dict_name,
                    onyomi: onyomi_vec,
                    kunyomi: kunyomi_vec,
                    tags: tags_vec,
                    meanings,
                    stats,
                    frequencies,
                    priority,
                });
            }
        }

        results.sort_by(|a, b| {
            let len_a = a.character.chars().count();
            let len_b = b.character.chars().count();
            if len_a != len_b {
                return len_b.cmp(&len_a);
            }

            // Primary sort by character length (desc), secondary by dictionary priority (asc)
            let prio_cmp = a.priority.cmp(&b.priority);
            if prio_cmp != std::cmp::Ordering::Equal {
                return prio_cmp;
            }

            let freq_a = a
                .frequencies
                .first()
                .and_then(|f| f.value.parse::<i64>().ok())
                .unwrap_or(999999);
            let freq_b = b
                .frequencies
                .first()
                .and_then(|f| f.value.parse::<i64>().ok())
                .unwrap_or(999999);
            freq_a.cmp(&freq_b)
        });

        results
    }

    fn snap_to_char_boundary(&self, text: &str, index: usize) -> usize {
        if index >= text.len() {
            return text.len();
        }
        let mut i = index;
        while i > 0 && !text.is_char_boundary(i) {
            i -= 1;
        }
        i
    }

    fn is_valid_candidate(
        &self,
        source: &str,
        candidate: &str,
        language: DeinflectLanguage,
    ) -> bool {
        if source == candidate {
            return true;
        }
        match language {
            DeinflectLanguage::Japanese | DeinflectLanguage::Chinese => {
                let source_kanji: Vec<char> =
                    source.chars().filter(|c| self.is_ideograph(*c)).collect();
                let cand_kanji: Vec<char> = candidate
                    .chars()
                    .filter(|c| self.is_ideograph(*c))
                    .collect();
                if !cand_kanji.is_empty() {
                    for k in cand_kanji {
                        if source_kanji.contains(&k) {
                            return true;
                        }
                    }
                    return false;
                }
                true
            }
            _ => true,
        }
    }

    fn is_ideograph(&self, c: char) -> bool {
        ('\u{4E00}'..='\u{9FFF}').contains(&c)
    }

    fn katakana_to_hiragana(&self, text: &str) -> String {
        text.chars()
            .map(|c| {
                let code = c as u32;
                if (0x30A1..=0x30F6).contains(&code) {
                    std::char::from_u32(code - 0x60).unwrap_or(c)
                } else {
                    c
                }
            })
            .collect()
    }

    fn replace_prolonged_sound_mark(&self, text: &str) -> String {
        let mut result = String::with_capacity(text.len());
        let mut previous = None;

        for c in text.chars() {
            if c == 'ー'
                && let Some(prev) = previous
                && let Some(vowel) = self.prolonged_vowel(prev)
            {
                result.push(vowel);
                previous = Some(vowel);
                continue;
            }

            result.push(c);
            previous = Some(c);
        }

        result
    }

    fn prolonged_vowel(&self, kana: char) -> Option<char> {
        const A_ROW: &str = "ぁあかがさざただなはばぱまやゃらわゎ";
        const I_ROW: &str = "ぃいきぎしじちぢにひびぴみりゐ";
        const U_ROW: &str = "ぅうくぐすずつづぬふぶぷむゆゅる";
        const E_ROW: &str = "ぇえけげせぜてでねへべぺめれゑ";
        const O_ROW: &str = "ぉおこごそぞとどのほぼぽもよょろを";

        if A_ROW.contains(kana) {
            Some('あ')
        } else if I_ROW.contains(kana) {
            Some('い')
        } else if U_ROW.contains(kana) {
            Some('う')
        } else if E_ROW.contains(kana) {
            Some('え')
        } else if O_ROW.contains(kana) {
            Some('う')
        } else {
            None
        }
    }

    fn generate_candidates(&self, text: &str, language: DeinflectLanguage) -> Vec<Candidate> {
        let mut candidates = Vec::new();
        let source_len = text.chars().count();

        candidates.push(Candidate {
            word: text.to_string(),
            source_len,
            _reason: "Original".to_string(),
        });

        match language {
            DeinflectLanguage::Japanese => {
                let mut variants = HashSet::new();
                variants.insert(text.to_string());

                let normalized = self.katakana_to_hiragana(text);
                variants.insert(normalized.clone());

                let prolonged = self.replace_prolonged_sound_mark(&normalized);
                variants.insert(prolonged);

                for variant in variants {
                    self.add_deinflections(
                        DeinflectLanguage::Japanese,
                        &variant,
                        source_len,
                        &mut candidates,
                    );
                }
            }
            DeinflectLanguage::Korean => {
                self.add_deinflections(
                    DeinflectLanguage::Korean,
                    text,
                    source_len,
                    &mut candidates,
                );
            }
            language if should_lowercase(language) => {
                let lower = text.to_lowercase();
                let sources = if lower == text {
                    vec![text.to_string()]
                } else {
                    vec![text.to_string(), lower]
                };

                for source in sources {
                    self.add_deinflections(language, &source, source_len, &mut candidates);
                }
            }
            DeinflectLanguage::Chinese => {
                self.add_deinflections(
                    DeinflectLanguage::Chinese,
                    text,
                    source_len,
                    &mut candidates,
                );
            }
            DeinflectLanguage::Arabic => {
                let mut variants = HashSet::new();
                variants.insert(text.to_string());
                let normalized = crate::deinflector::arabic::strip_diacritics(text);
                variants.insert(normalized);
                for variant in variants {
                    self.add_deinflections(
                        DeinflectLanguage::Arabic,
                        &variant,
                        source_len,
                        &mut candidates,
                    );
                }
            }
            _ => {
                self.add_deinflections(language, text, source_len, &mut candidates);
            }
        }

        candidates
    }

    fn add_deinflections(
        &self,
        language: DeinflectLanguage,
        text: &str,
        source_len: usize,
        candidates: &mut Vec<Candidate>,
    ) {
        for word in self.deinflector.deinflect(language, text) {
            if word.is_empty() {
                continue;
            }
            candidates.push(Candidate {
                word,
                source_len,
                _reason: "Deinflect".to_string(),
            });
        }
    }
}

fn should_skip_single_character(language: DeinflectLanguage) -> bool {
    should_lowercase(language)
}

fn should_lowercase(language: DeinflectLanguage) -> bool {
    matches!(
        language,
        DeinflectLanguage::English
            | DeinflectLanguage::Spanish
            | DeinflectLanguage::French
            | DeinflectLanguage::German
            | DeinflectLanguage::Portuguese
            | DeinflectLanguage::Italian
            | DeinflectLanguage::Dutch
            | DeinflectLanguage::Norwegian
            | DeinflectLanguage::Swedish
            | DeinflectLanguage::Danish
            | DeinflectLanguage::Finnish
            | DeinflectLanguage::Estonian
            | DeinflectLanguage::Latvian
            | DeinflectLanguage::Romanian
            | DeinflectLanguage::Polish
            | DeinflectLanguage::Czech
            | DeinflectLanguage::Hungarian
            | DeinflectLanguage::Turkish
            | DeinflectLanguage::Indonesian
            | DeinflectLanguage::Vietnamese
            | DeinflectLanguage::Tagalog
            | DeinflectLanguage::Maltese
            | DeinflectLanguage::Welsh
            | DeinflectLanguage::Bulgarian
            | DeinflectLanguage::Russian
            | DeinflectLanguage::Ukrainian
            | DeinflectLanguage::Greek
            | DeinflectLanguage::Latin
            | DeinflectLanguage::Mongolian
    )
}

fn is_internal_word_connector(ch: char) -> bool {
    matches!(ch, '\'' | '\u{2019}' | '-' | '\u{2010}' | '\u{2011}')
}

fn is_combining_mark(ch: char) -> bool {
    let cp = ch as u32;
    (0x0300..=0x036F).contains(&cp)
        || (0x1AB0..=0x1AFF).contains(&cp)
        || (0x1DC0..=0x1DFF).contains(&cp)
        || (0x20D0..=0x20FF).contains(&cp)
        || (0xFE20..=0xFE2F).contains(&cp)
}

fn is_word_core_char(ch: char) -> bool {
    ch.is_alphanumeric() || is_combining_mark(ch)
}

fn is_word_char_at(chars: &[char], idx: usize) -> bool {
    let Some(&ch) = chars.get(idx) else {
        return false;
    };
    if is_word_core_char(ch) {
        return true;
    }
    if !is_internal_word_connector(ch) {
        return false;
    }
    idx > 0
        && idx + 1 < chars.len()
        && is_word_core_char(chars[idx - 1])
        && is_word_core_char(chars[idx + 1])
}

fn is_horizontal_space(ch: char) -> bool {
    ch == ' ' || ch == '\t' || ch == '\u{00A0}'
}

fn normalize_word_mode_apostrophes(text: &str) -> String {
    text.chars()
        .map(|ch| match ch {
            '\u{2019}' | '\u{02BC}' => '\'',
            _ => ch,
        })
        .collect()
}

/// Collects word-bounded prefix candidates (longest to shortest) from `search_text`, bounded by at
/// most `WORD_SCAN_MAX_WORDS` words and `WORD_SCAN_MAX_CHARS` characters. Never returns a candidate
/// that terminates mid-word. For the first word, also emits boundary ends immediately before each
/// internal word connector (`'`, `’`, `-`, `‐`, `‑`) so enclitics and hyphenated compounds fall
/// back cleanly (e.g., `levantou-se` -> `levantou-se`, `levantou`).
pub fn collect_word_bounded_prefixes(search_text: &str) -> Vec<String> {
    let line_text = search_text
        .split(['\n', '\r', '\u{200B}'])
        .next()
        .unwrap_or("");
    let all_chars: Vec<char> = line_text.chars().take(WORD_SCAN_MAX_CHARS + 2).collect();
    if all_chars.is_empty() {
        return Vec::new();
    }

    let window_len = all_chars.len().min(WORD_SCAN_MAX_CHARS);
    let mut word_ends = Vec::new();
    let mut word_count = 0usize;
    let mut pos = 0usize;

    while word_count < WORD_SCAN_MAX_WORDS && pos < window_len {
        let word_start = pos;
        let is_first_word = word_count == 0;
        while pos < window_len && is_word_char_at(&all_chars, pos) {
            if is_first_word && pos > word_start && is_internal_word_connector(all_chars[pos]) {
                word_ends.push(pos);
            }
            pos += 1;
        }
        if pos == word_start {
            break;
        }

        // If we hit the char window limit and the next character continues the same word, drop this
        // truncated word so we never match mid-word.
        if pos == window_len && pos < all_chars.len() && is_word_char_at(&all_chars, pos) {
            break;
        }

        word_ends.push(pos);
        word_count += 1;

        let ws_start = pos;
        while pos < window_len && is_horizontal_space(all_chars[pos]) {
            pos += 1;
        }
        if pos == ws_start {
            break;
        }
    }

    word_ends.sort_unstable();
    word_ends.dedup();
    word_ends
        .into_iter()
        .rev()
        .map(|end| all_chars[0..end].iter().collect())
        .collect()
}

#[cfg(test)]
mod tests {
    use std::time::{SystemTime, UNIX_EPOCH};

    use wordbase_api::dict::yomitan::{Glossary, structured};

    use super::*;
    use crate::state::DictionaryData;

    fn make_test_state(terms: &[(&str, &str)]) -> (AppState, std::path::PathBuf) {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let pid = std::process::id();
        let dir = std::env::temp_dir().join(format!("manatan_lookup_test_{pid}_{nanos}"));
        let state = AppState::new(dir.clone());
        let dict_id = DictionaryId(1);
        {
            let mut dicts = state.dictionaries.write().expect("lock");
            dicts.insert(
                dict_id,
                DictionaryData {
                    id: dict_id,
                    name: "TestDict".to_string(),
                    priority: 0,
                    enabled: true,
                    styles: None,
                },
            );
        }

        let conn = state.pool.get().expect("conn");
        let mut encoder = snap::raw::Encoder::new();
        for (term, gloss) in terms {
            let stored = StoredRecord {
                dictionary_id: dict_id,
                record: Record::YomitanGlossary(Glossary {
                    popularity: 100,
                    tags: vec![],
                    content: vec![structured::Content::String((*gloss).to_string())],
                }),
                term_tags: None,
                reading: None,
                headword: Some((*term).to_string()),
            };
            let json = serde_json::to_vec(&stored).expect("serialize");
            let compressed = encoder.compress_vec(&json).expect("compress");
            conn.execute(
                "INSERT INTO terms (term, reading, dictionary_id, json) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![term, "", dict_id.0, compressed],
            )
            .expect("insert term");
        }

        (state, dir)
    }

    #[test]
    fn word_mode_matches_phrasal_entries_longest_first() {
        let (state, dir) = make_test_state(&[("look", "to see"), ("look up", "to search for")]);
        let service = LookupService::new();

        let results = service.search_with_resolution(
            &state,
            "look up the word",
            0,
            DeinflectLanguage::English,
            LookupResolution::Word,
        );

        assert!(!results.is_empty());
        assert_eq!(results[0].0.span_chars.end, "look up".chars().count() as u64);
        let headwords: Vec<String> = results
            .iter()
            .map(|(entry, _)| match &entry.term {
                Term::Full(h, _) | Term::Headword(h) => h.to_string(),
                Term::Reading(r) => r.to_string(),
            })
            .collect();
        assert_eq!(headwords[0], "look up");
        assert!(headwords.contains(&"look".to_string()));

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn word_mode_never_matches_mid_word_for_spaced_languages() {
        let (state, dir) =
            make_test_state(&[("pal", "friend"), ("palav", "prefix"), ("car", "vehicle")]);
        let service = LookupService::new();

        let pt_results = service.search_with_resolution(
            &state,
            "palavra",
            0,
            DeinflectLanguage::Portuguese,
            LookupResolution::Word,
        );
        assert!(pt_results.is_empty());

        let en_results = service.search_with_resolution(
            &state,
            "carpet",
            0,
            DeinflectLanguage::English,
            LookupResolution::Word,
        );
        assert!(en_results.is_empty());

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn word_mode_deinflects_whole_word_and_preserves_connectors() {
        let (state, dir) = make_test_state(&[("run", "move fast"), ("bem-estar", "well-being")]);
        let service = LookupService::new();

        let inflected = service.search_with_resolution(
            &state,
            "running quickly",
            0,
            DeinflectLanguage::English,
            LookupResolution::Word,
        );
        assert!(!inflected.is_empty());
        assert_eq!(inflected[0].0.span_chars.end, "running".chars().count() as u64);

        let hyphenated = service.search_with_resolution(
            &state,
            "bem-estar social",
            0,
            DeinflectLanguage::Portuguese,
            LookupResolution::Word,
        );
        assert!(!hyphenated.is_empty());
        assert_eq!(
            hyphenated[0].0.span_chars.end,
            "bem-estar".chars().count() as u64
        );

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn character_mode_preserves_existing_prefix_scan() {
        let (state, dir) = make_test_state(&[("日本語", "Japanese"), ("car", "vehicle")]);
        let service = LookupService::new();

        let jp_results = service.search_with_resolution(
            &state,
            "日本語のテスト",
            0,
            DeinflectLanguage::Japanese,
            LookupResolution::Character,
        );
        assert!(!jp_results.is_empty());
        assert_eq!(jp_results[0].0.span_chars.end, 3);

        let en_char_results = service.search_with_resolution(
            &state,
            "carpet",
            0,
            DeinflectLanguage::English,
            LookupResolution::Character,
        );
        assert!(!en_char_results.is_empty());
        assert_eq!(en_char_results[0].0.span_chars.end, 3);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn word_prefix_collector_enforces_word_and_char_limits_without_mid_word_cut() {
        let many_words = "one two three four five six seven eight";
        let prefixes = collect_word_bounded_prefixes(many_words);
        assert_eq!(prefixes.len(), WORD_SCAN_MAX_WORDS);
        assert_eq!(prefixes[0], "one two three four five six");
        assert_eq!(prefixes.last().map(String::as_str), Some("one"));

        let long_tail = format!("{} supercalifragilisticexpialidocious", "a ".repeat(25).trim());
        let long_prefixes = collect_word_bounded_prefixes(&long_tail);
        assert!(
            long_prefixes
                .iter()
                .all(|p| p.chars().count() <= WORD_SCAN_MAX_CHARS)
        );
        assert!(long_prefixes.iter().all(|p| !p.contains("supercal")));
    }

    #[test]
    fn word_mode_matches_portuguese_enclitic_and_french_typographic_elision() {
        let (state, dir) = make_test_state(&[
            ("levantou", "stood up"),
            ("esprit", "mind"),
            ("bem-estar", "well-being"),
            ("bem", "well"),
        ]);
        let service = LookupService::new();

        let enclitic = service.search_with_resolution(
            &state,
            "levantou-se cedo",
            0,
            DeinflectLanguage::Portuguese,
            LookupResolution::Word,
        );
        assert!(!enclitic.is_empty());
        assert_eq!(
            enclitic[0].0.span_chars.end,
            "levantou".chars().count() as u64
        );

        let french_elision = service.search_with_resolution(
            &state,
            "l\u{2019}esprit libre",
            0,
            DeinflectLanguage::French,
            LookupResolution::Word,
        );
        assert!(!french_elision.is_empty());
        assert_eq!(
            french_elision[0].0.span_chars.end,
            "l\u{2019}esprit".chars().count() as u64
        );

        let compound = service.search_with_resolution(
            &state,
            "bem-estar social",
            0,
            DeinflectLanguage::Portuguese,
            LookupResolution::Word,
        );
        assert!(!compound.is_empty());
        assert_eq!(
            compound[0].0.span_chars.end,
            "bem-estar".chars().count() as u64
        );

        let _ = std::fs::remove_dir_all(dir);
    }
}
