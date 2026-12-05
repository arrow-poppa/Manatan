use std::{collections::HashSet, sync::OnceLock};

use serde::{Deserialize, Serialize};

const NO_SPACE_LANGUAGES_JSON: &str =
    include_str!("../../../WebUI/src/Manatan/utils/noSpaceLanguages.json");

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NoSpaceLanguagesConfig {
    no_space_languages: Vec<String>,
}

fn no_space_languages() -> &'static HashSet<OcrLanguage> {
    static SET: OnceLock<HashSet<OcrLanguage>> = OnceLock::new();
    SET.get_or_init(|| {
        let parsed: NoSpaceLanguagesConfig =
            serde_json::from_str(NO_SPACE_LANGUAGES_JSON).expect("valid noSpaceLanguages.json");
        parsed
            .no_space_languages
            .iter()
            .map(|name| {
                OcrLanguage::from_name(name)
                    .unwrap_or_else(|| panic!("unknown no-space language in JSON: {name}"))
            })
            .collect()
    })
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(Default)]
pub enum OcrLanguage {
    #[default]
    Japanese,
    English,
    Chinese,
    Korean,
    Arabic,
    Spanish,
    French,
    German,
    Portuguese,
    Bulgarian,
    Czech,
    Danish,
    Greek,
    Estonian,
    Persian,
    Finnish,
    Hebrew,
    Hindi,
    Hungarian,
    Indonesian,
    Italian,
    Latin,
    Lao,
    Latvian,
    Georgian,
    Kannada,
    Khmer,
    Mongolian,
    Maltese,
    Dutch,
    Norwegian,
    Polish,
    Romanian,
    Russian,
    Swedish,
    Thai,
    Tagalog,
    Turkish,
    Ukrainian,
    Vietnamese,
    Welsh,
    Cantonese,
}

impl OcrLanguage {
    pub fn as_str(&self) -> &'static str {
        match self {
            OcrLanguage::Japanese => "japanese",
            OcrLanguage::English => "english",
            OcrLanguage::Chinese => "chinese",
            OcrLanguage::Korean => "korean",
            OcrLanguage::Arabic => "arabic",
            OcrLanguage::Spanish => "spanish",
            OcrLanguage::French => "french",
            OcrLanguage::German => "german",
            OcrLanguage::Portuguese => "portuguese",
            OcrLanguage::Bulgarian => "bulgarian",
            OcrLanguage::Czech => "czech",
            OcrLanguage::Danish => "danish",
            OcrLanguage::Greek => "greek",
            OcrLanguage::Estonian => "estonian",
            OcrLanguage::Persian => "persian",
            OcrLanguage::Finnish => "finnish",
            OcrLanguage::Hebrew => "hebrew",
            OcrLanguage::Hindi => "hindi",
            OcrLanguage::Hungarian => "hungarian",
            OcrLanguage::Indonesian => "indonesian",
            OcrLanguage::Italian => "italian",
            OcrLanguage::Latin => "latin",
            OcrLanguage::Lao => "lao",
            OcrLanguage::Latvian => "latvian",
            OcrLanguage::Georgian => "georgian",
            OcrLanguage::Kannada => "kannada",
            OcrLanguage::Khmer => "khmer",
            OcrLanguage::Mongolian => "mongolian",
            OcrLanguage::Maltese => "maltese",
            OcrLanguage::Dutch => "dutch",
            OcrLanguage::Norwegian => "norwegian",
            OcrLanguage::Polish => "polish",
            OcrLanguage::Romanian => "romanian",
            OcrLanguage::Russian => "russian",
            OcrLanguage::Swedish => "swedish",
            OcrLanguage::Thai => "thai",
            OcrLanguage::Tagalog => "tagalog",
            OcrLanguage::Turkish => "turkish",
            OcrLanguage::Ukrainian => "ukrainian",
            OcrLanguage::Vietnamese => "vietnamese",
            OcrLanguage::Welsh => "welsh",
            OcrLanguage::Cantonese => "cantonese",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        match name {
            "japanese" => Some(OcrLanguage::Japanese),
            "english" => Some(OcrLanguage::English),
            "chinese" => Some(OcrLanguage::Chinese),
            "korean" => Some(OcrLanguage::Korean),
            "arabic" => Some(OcrLanguage::Arabic),
            "spanish" => Some(OcrLanguage::Spanish),
            "french" => Some(OcrLanguage::French),
            "german" => Some(OcrLanguage::German),
            "portuguese" => Some(OcrLanguage::Portuguese),
            "bulgarian" => Some(OcrLanguage::Bulgarian),
            "czech" => Some(OcrLanguage::Czech),
            "danish" => Some(OcrLanguage::Danish),
            "greek" => Some(OcrLanguage::Greek),
            "estonian" => Some(OcrLanguage::Estonian),
            "persian" => Some(OcrLanguage::Persian),
            "finnish" => Some(OcrLanguage::Finnish),
            "hebrew" => Some(OcrLanguage::Hebrew),
            "hindi" => Some(OcrLanguage::Hindi),
            "hungarian" => Some(OcrLanguage::Hungarian),
            "indonesian" => Some(OcrLanguage::Indonesian),
            "italian" => Some(OcrLanguage::Italian),
            "latin" => Some(OcrLanguage::Latin),
            "lao" => Some(OcrLanguage::Lao),
            "latvian" => Some(OcrLanguage::Latvian),
            "georgian" => Some(OcrLanguage::Georgian),
            "kannada" => Some(OcrLanguage::Kannada),
            "khmer" => Some(OcrLanguage::Khmer),
            "mongolian" => Some(OcrLanguage::Mongolian),
            "maltese" => Some(OcrLanguage::Maltese),
            "dutch" => Some(OcrLanguage::Dutch),
            "norwegian" => Some(OcrLanguage::Norwegian),
            "polish" => Some(OcrLanguage::Polish),
            "romanian" => Some(OcrLanguage::Romanian),
            "russian" => Some(OcrLanguage::Russian),
            "swedish" => Some(OcrLanguage::Swedish),
            "thai" => Some(OcrLanguage::Thai),
            "tagalog" => Some(OcrLanguage::Tagalog),
            "turkish" => Some(OcrLanguage::Turkish),
            "ukrainian" => Some(OcrLanguage::Ukrainian),
            "vietnamese" => Some(OcrLanguage::Vietnamese),
            "welsh" => Some(OcrLanguage::Welsh),
            "cantonese" => Some(OcrLanguage::Cantonese),
            _ => None,
        }
    }

    /// BCP 47 / ISO 639 language hint passed to `chrome_lens_ocr::LensClient::process_image_bytes`
    /// (`LocaleContext.language`).
    pub fn lens_language_hint(&self) -> &'static str {
        match self {
            // kept as upstream sent it; switching to 'ja' is unverified against the live endpoint
            OcrLanguage::Japanese => "jp",
            OcrLanguage::English => "en",
            OcrLanguage::Chinese => "zh",
            OcrLanguage::Korean => "ko",
            OcrLanguage::Arabic => "ar",
            OcrLanguage::Spanish => "es",
            OcrLanguage::French => "fr",
            OcrLanguage::German => "de",
            OcrLanguage::Portuguese => "pt",
            OcrLanguage::Bulgarian => "bg",
            OcrLanguage::Czech => "cs",
            OcrLanguage::Danish => "da",
            OcrLanguage::Greek => "el",
            OcrLanguage::Estonian => "et",
            OcrLanguage::Persian => "fa",
            OcrLanguage::Finnish => "fi",
            OcrLanguage::Hebrew => "he",
            OcrLanguage::Hindi => "hi",
            OcrLanguage::Hungarian => "hu",
            OcrLanguage::Indonesian => "id",
            OcrLanguage::Italian => "it",
            OcrLanguage::Latin => "la",
            OcrLanguage::Lao => "lo",
            OcrLanguage::Latvian => "lv",
            OcrLanguage::Georgian => "ka",
            OcrLanguage::Kannada => "kn",
            OcrLanguage::Khmer => "km",
            OcrLanguage::Mongolian => "mn",
            OcrLanguage::Maltese => "mt",
            OcrLanguage::Dutch => "nl",
            OcrLanguage::Norwegian => "no",
            OcrLanguage::Polish => "pl",
            OcrLanguage::Romanian => "ro",
            OcrLanguage::Russian => "ru",
            OcrLanguage::Swedish => "sv",
            OcrLanguage::Thai => "th",
            OcrLanguage::Tagalog => "tl",
            OcrLanguage::Turkish => "tr",
            OcrLanguage::Ukrainian => "uk",
            OcrLanguage::Vietnamese => "vi",
            OcrLanguage::Welsh => "cy",
            OcrLanguage::Cantonese => "yue",
        }
    }

    pub fn prefers_vertical(&self) -> bool {
        matches!(
            self,
            OcrLanguage::Japanese | OcrLanguage::Chinese | OcrLanguage::Cantonese
        )
    }

    pub fn prefers_no_space(&self) -> bool {
        no_space_languages().contains(self)
    }

    pub fn is_japanese(&self) -> bool {
        matches!(self, OcrLanguage::Japanese)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_no_space_json_matches_expected_languages() {
        for lang in [
            OcrLanguage::Japanese,
            OcrLanguage::Chinese,
            OcrLanguage::Cantonese,
            OcrLanguage::Thai,
            OcrLanguage::Lao,
            OcrLanguage::Khmer,
        ] {
            assert!(
                lang.prefers_no_space(),
                "{lang:?} should prefer no spaces per shared JSON"
            );
        }

        for lang in [
            OcrLanguage::English,
            OcrLanguage::Portuguese,
            OcrLanguage::Spanish,
            OcrLanguage::French,
            OcrLanguage::Korean,
            OcrLanguage::Arabic,
        ] {
            assert!(
                !lang.prefers_no_space(),
                "{lang:?} should be a spaced language"
            );
        }
    }

    #[test]
    fn lens_language_hints_use_bcp47_codes() {
        assert_eq!(OcrLanguage::Japanese.lens_language_hint(), "jp");
        assert_eq!(OcrLanguage::English.lens_language_hint(), "en");
        assert_eq!(OcrLanguage::Portuguese.lens_language_hint(), "pt");
        assert_eq!(OcrLanguage::Spanish.lens_language_hint(), "es");
        assert_eq!(OcrLanguage::Chinese.lens_language_hint(), "zh");
        assert_eq!(OcrLanguage::Cantonese.lens_language_hint(), "yue");
        assert_eq!(OcrLanguage::Korean.lens_language_hint(), "ko");
        assert_eq!(OcrLanguage::Thai.lens_language_hint(), "th");
    }
}
