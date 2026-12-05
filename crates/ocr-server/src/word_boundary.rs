//! Multilingual script spacing and OCR line/fragment join policy.
//!
//! Origin note: `ScriptSpacing`, `CONTINUATION_GAP_RATIO`, `spacing_of`, `dominant_spacing`,
//! `line_separator`, `fragment_separator`, `gap_ratio`, `is_closing_punctuation`, and
//! `is_opening_punctuation` are ported from owner `arrow-poppa`'s MIT-relicensed code in their
//! Chimahon fork (`OcrTextBoundaries.kt`).

use crate::logic::BoundingBox;

/// How a script delimits words when joining OCR fragments.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScriptSpacing {
    /// Words are separated by spaces (Latin, Cyrillic, Greek, Arabic, Hebrew, Hangul, Indic, ...).
    Spaced,
    /// Words are written without spaces (Han, kana, Thai, Lao, Khmer, Myanmar, Tibetan, ...).
    Unspaced,
    /// Digits, punctuation, symbols, whitespace and marks: decided by surrounding text.
    Neutral,
}

/// Gap between two fragments on the same visual line, divided by text thickness, at or below which
/// the fragments are treated as parts of one word.
pub const CONTINUATION_GAP_RATIO: f64 = 0.18;

const CLOSING_POINTS: &[char] = &[
    ',', '.', ';', ':', '!', '?', '%', '…', '،', '؛', '؟', '۔', '।', '॥', '։', ')', ']', '}', '»',
    '”', '’', '›',
];

const OPENING_POINTS: &[char] = &['(', '[', '{', '«', '“', '‘', '‹', '¿', '¡'];

pub fn is_combining_mark(ch: char) -> bool {
    let cp = ch as u32;
    (0x0300..=0x036F).contains(&cp)
        || (0x1AB0..=0x1AFF).contains(&cp)
        || (0x1DC0..=0x1DFF).contains(&cp)
        || (0x20D0..=0x20FF).contains(&cp)
        || (0xFE20..=0xFE2F).contains(&cp)
}

fn is_unspaced_script(ch: char) -> bool {
    let cp = ch as u32;
    // CJK symbols/punctuation, fullwidth forms, katakana middle dot / prolonged sound mark.
    (0x3000..=0x303F).contains(&cp)
        || (0xFF00..=0xFF9F).contains(&cp)
        || (0x30FB..=0x30FC).contains(&cp)
        // Hiragana & Katakana (+ phonetic extensions)
        || (0x3040..=0x309F).contains(&cp)
        || (0x30A0..=0x30FF).contains(&cp)
        || (0x31F0..=0x31FF).contains(&cp)
        // Bopomofo
        || (0x3100..=0x312F).contains(&cp)
        || (0x31A0..=0x31BF).contains(&cp)
        // Han (CJK Unified Ideographs + Extension A + Compatibility + Extensions B-G)
        || (0x3400..=0x4DBF).contains(&cp)
        || (0x4E00..=0x9FFF).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0x20000..=0x2FA1F).contains(&cp)
        // Yi
        || (0xA000..=0xA4CF).contains(&cp)
        // Thai, Lao, Tibetan, Myanmar, Khmer
        || (0x0E00..=0x0E7F).contains(&cp)
        || (0x0E80..=0x0EFF).contains(&cp)
        || (0x0F00..=0x0FFF).contains(&cp)
        || (0x1000..=0x109F).contains(&cp)
        || (0x1780..=0x17FF).contains(&cp)
        || (0x19E0..=0x19FF).contains(&cp)
}

pub fn spacing_of(ch: char) -> ScriptSpacing {
    if ch.is_whitespace() {
        return ScriptSpacing::Neutral;
    }
    if is_unspaced_script(ch) {
        return ScriptSpacing::Unspaced;
    }
    if ch.is_alphabetic() {
        return ScriptSpacing::Spaced;
    }
    ScriptSpacing::Neutral
}

pub fn dominant_spacing(text: &str) -> ScriptSpacing {
    let mut spaced = 0usize;
    let mut unspaced = 0usize;
    for ch in text.chars() {
        match spacing_of(ch) {
            ScriptSpacing::Spaced => spaced += 1,
            ScriptSpacing::Unspaced => unspaced += 1,
            ScriptSpacing::Neutral => {}
        }
    }
    if unspaced == 0 && spaced == 0 {
        ScriptSpacing::Neutral
    } else if unspaced > spaced {
        ScriptSpacing::Unspaced
    } else {
        ScriptSpacing::Spaced
    }
}

pub fn is_closing_punctuation(ch: char) -> bool {
    CLOSING_POINTS.contains(&ch)
}

pub fn is_opening_punctuation(ch: char) -> bool {
    OPENING_POINTS.contains(&ch)
}

fn is_line_break_hyphen(ch: char) -> bool {
    matches!(ch, '-' | '\u{2010}' | '\u{00AD}')
}

fn is_apostrophe(ch: char) -> bool {
    matches!(ch, '\'' | '\u{2019}')
}

fn last_base_char_index(text: &str) -> Option<(usize, char)> {
    text.char_indices()
        .rev()
        .find(|(_, ch)| !is_combining_mark(*ch))
}

fn nearest_spacing(text: &str, from_end: bool) -> ScriptSpacing {
    if from_end {
        for ch in text.chars().rev() {
            let spacing = spacing_of(ch);
            if spacing != ScriptSpacing::Neutral {
                return spacing;
            }
            if ch.is_whitespace() {
                return ScriptSpacing::Neutral;
            }
        }
    } else {
        for ch in text.chars() {
            let spacing = spacing_of(ch);
            if spacing != ScriptSpacing::Neutral {
                return spacing;
            }
            if ch.is_whitespace() {
                return ScriptSpacing::Neutral;
            }
        }
    }
    ScriptSpacing::Neutral
}

struct Edges {
    last: char,
    first: char,
    left_spacing: ScriptSpacing,
    right_spacing: ScriptSpacing,
}

impl Edges {
    fn of(previous: &str, next: &str) -> Option<Self> {
        let last = last_base_char_index(previous)
            .map(|(_, ch)| ch)
            .or_else(|| previous.chars().next_back())?;
        let first = next.chars().next()?;
        Some(Self {
            last,
            first,
            left_spacing: nearest_spacing(previous, true),
            right_spacing: nearest_spacing(next, false),
        })
    }

    fn touches_whitespace(&self) -> bool {
        self.last.is_whitespace() || self.first.is_whitespace()
    }

    fn is_unspaced(&self, context: ScriptSpacing) -> bool {
        if spacing_of(self.last) == ScriptSpacing::Unspaced
            || spacing_of(self.first) == ScriptSpacing::Unspaced
        {
            return true;
        }
        let left = if self.left_spacing == ScriptSpacing::Neutral {
            context
        } else {
            self.left_spacing
        };
        let right = if self.right_spacing == ScriptSpacing::Neutral {
            context
        } else {
            self.right_spacing
        };
        left == ScriptSpacing::Unspaced || right == ScriptSpacing::Unspaced
    }

    fn letter_before_last(previous: &str) -> bool {
        let Some((last_idx, _)) = last_base_char_index(previous) else {
            return false;
        };
        previous[..last_idx]
            .chars()
            .next_back()
            .is_some_and(char::is_alphabetic)
    }
}

/// Returns true when two consecutive spaced-script lines join without a break because the previous
/// line ends with a hyphenated word break or an elision apostrophe (`l'` + `esprit`).
pub fn is_hyphen_or_elision_join(previous: &str, next: &str, context: ScriptSpacing) -> bool {
    let Some(edges) = Edges::of(previous, next) else {
        return false;
    };
    if edges.touches_whitespace() || edges.is_unspaced(context) {
        return false;
    }
    (is_line_break_hyphen(edges.last) || is_apostrophe(edges.last))
        && Edges::letter_before_last(previous)
        && edges.first.is_alphabetic()
}

/// Separator between two consecutive lines of one OCR block.
pub fn line_separator(previous: &str, next: &str, context: ScriptSpacing) -> &'static str {
    let Some(edges) = Edges::of(previous, next) else {
        return "";
    };
    if edges.touches_whitespace() || edges.is_unspaced(context) {
        return "";
    }
    if is_closing_punctuation(edges.first) || is_opening_punctuation(edges.last) {
        return "";
    }
    if is_hyphen_or_elision_join(previous, next, context) {
        return "";
    }
    " "
}

/// Separator between two fragments on the same visual line.
pub fn fragment_separator(
    previous: &str,
    next: &str,
    gap_ratio: Option<f64>,
    context: ScriptSpacing,
) -> &'static str {
    let Some(edges) = Edges::of(previous, next) else {
        return "";
    };
    if edges.touches_whitespace() || edges.is_unspaced(context) {
        return "";
    }
    let Some(ratio) = gap_ratio else {
        return "";
    };
    if !ratio.is_finite() || ratio <= CONTINUATION_GAP_RATIO {
        return "";
    }
    if is_closing_punctuation(edges.first) || is_opening_punctuation(edges.last) {
        return "";
    }
    " "
}

/// Gap between two OCR boxes along the reading axis divided by the text thickness.
pub fn gap_ratio(a: &BoundingBox, b: &BoundingBox, vertical: bool) -> Option<f64> {
    let rotation = (a.rotation.unwrap_or(0.0) + b.rotation.unwrap_or(0.0)) / 2.0;
    let ux = if vertical {
        -rotation.sin()
    } else {
        rotation.cos()
    };
    let uy = if vertical {
        rotation.cos()
    } else {
        rotation.sin()
    };
    let a_cx = a.x + a.width / 2.0;
    let a_cy = a.y + a.height / 2.0;
    let b_cx = b.x + b.width / 2.0;
    let b_cy = b.y + b.height / 2.0;
    let dx = b_cx - a_cx;
    let dy = b_cy - a_cy;
    let distance = (dx * ux + dy * uy).abs();
    let a_len = if vertical { a.height } else { a.width };
    let b_len = if vertical { b.height } else { b.width };
    let thickness = if vertical {
        a.width.max(b.width)
    } else {
        a.height.max(b.height)
    };
    if thickness <= 0.0 {
        return None;
    }
    let ratio = (distance - (a_len + b_len) / 2.0) / thickness;
    ratio.is_finite().then_some(ratio)
}

/// Strips horizontal whitespace only when both surrounding non-whitespace characters belong to an
/// unspaced script (e.g., Han, kana, Thai, Lao, Khmer).
pub fn strip_spaces_between_unspaced(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0usize;

    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() && ch != '\n' && ch != '\r' {
            let ws_start = i;
            while i < chars.len()
                && chars[i].is_whitespace()
                && chars[i] != '\n'
                && chars[i] != '\r'
            {
                i += 1;
            }
            let prev_unspaced = ws_start > 0
                && !chars[ws_start - 1].is_whitespace()
                && spacing_of(chars[ws_start - 1]) == ScriptSpacing::Unspaced;
            let next_unspaced = i < chars.len()
                && !chars[i].is_whitespace()
                && spacing_of(chars[i]) == ScriptSpacing::Unspaced;
            if !(prev_unspaced && next_unspaced) {
                for &ws in &chars[ws_start..i] {
                    out.push(ws);
                }
            }
        } else {
            out.push(ch);
            i += 1;
        }
    }

    out
}
