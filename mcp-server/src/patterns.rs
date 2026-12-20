use serde::{Deserialize, Serialize};

/// Letter-at-position constraint.
/// Positive `index` is 1-based from the start (1 = 1st letter).
/// Negative `index` counts backward from the end (-1 = last letter).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PositionRule {
    pub index: i32,
    pub value: String,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WordOrigin {
    #[default]
    Any,
    Dictionary,
    Invented,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SoundFeel {
    #[default]
    Any,
    Grounded,
    Crisp,
    Flowing,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DefinitionFilter {
    #[default]
    Any,
    Defined,
    Undefined,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct PatternRules {
    pub contains: Vec<String>,
    pub excludes: Vec<String>,
    pub starts_with: String,
    pub ends_with: String,
    pub positions: Vec<PositionRule>,
    pub min_length: usize,
    pub max_length: usize,
    pub single_word_only: bool,
    pub real_words_only: bool,
    pub word_origin: WordOrigin,
    pub sound_feel: SoundFeel,
    pub definition_filter: DefinitionFilter,
    pub letters_only: bool,
    pub pronounceable_only: bool,
    pub wildcard: String,
}

const FAIRY_SUBSTRINGS: &[&str] = &[
    "fairy", "pixie", "sparkle", "twinkle", "flutter", "whim", "doodle", "giggle", "cuddle",
    "fluff", "bubble", "petal", "bloom", "peppy", "zippy", "jolly", "mirth", "wisp",
];
const FAIRY_ENDINGS: &[&str] = &[
    "elle", "ella", "ette", "etta", "illy", "ily", "itty", "bitty", "ina", "ini",
];

fn is_strong_consonant(b: u8) -> bool {
    matches!(
        b,
        b'c' | b'k'
            | b'd'
            | b't'
            | b'g'
            | b'r'
            | b'v'
            | b'x'
            | b'n'
            | b'm'
            | b'b'
            | b'p'
            | b's'
            | b'z'
    )
}

fn is_flow_char(b: u8) -> bool {
    matches!(
        b,
        b'a' | b'e' | b'i' | b'o' | b'u' | b'l' | b'm' | b'n' | b'r' | b's' | b'v' | b'h'
    )
}

/// Checks whether a domain stem fits the requested phonetic sound character.
#[must_use]
pub fn matches_sound_feel(stem: &str, feel: SoundFeel) -> bool {
    if feel == SoundFeel::Any {
        return true;
    }
    let s = stem.trim().to_ascii_lowercase();
    if s.len() < 3 {
        return false;
    }
    let mut letters = 0usize;
    let mut vowels = 0usize;
    let mut strong = 0usize;
    let mut flow = 0usize;
    let mut max_consec_v = 0usize;
    let mut cur_v = 0usize;

    for b in s.bytes() {
        if !b.is_ascii_lowercase() {
            continue;
        }
        letters += 1;
        if is_vowel(b) {
            vowels += 1;
            cur_v += 1;
            max_consec_v = max_consec_v.max(cur_v);
        } else {
            cur_v = 0;
            if is_strong_consonant(b) {
                strong += 1;
            }
        }
        if is_flow_char(b) {
            flow += 1;
        }
    }
    if letters == 0 {
        return false;
    }
    let cons_ratio = (letters - vowels) as f64 / letters as f64;

    match feel {
        SoundFeel::Any => true,
        SoundFeel::Grounded => {
            if FAIRY_SUBSTRINGS.iter().any(|sub| s.contains(sub)) {
                return false;
            }
            if FAIRY_ENDINGS.iter().any(|end| s.ends_with(end)) {
                return false;
            }
            if s.ends_with("ie")
                || s.ends_with("ey")
                || s.ends_with("zy")
                || s.ends_with("isy")
                || s.ends_with("osy")
            {
                return false;
            }
            if max_consec_v >= 3 {
                return false;
            }
            strong >= 2 && cons_ratio >= 0.42
        }
        SoundFeel::Crisp => {
            (4..=9).contains(&s.len()) && strong >= 2 && cons_ratio >= 0.48 && max_consec_v <= 2
        }
        SoundFeel::Flowing => {
            vowels >= 2 && (flow as f64 / letters as f64) >= 0.65 && cons_ratio <= 0.62
        }
    }
}

impl PatternRules {
    #[must_use]
    pub fn resolved_word_origin(&self) -> WordOrigin {
        match self.word_origin {
            WordOrigin::Dictionary => WordOrigin::Dictionary,
            WordOrigin::Invented => WordOrigin::Invented,
            WordOrigin::Any => {
                if self.real_words_only {
                    WordOrigin::Dictionary
                } else {
                    WordOrigin::Any
                }
            }
        }
    }

    #[must_use]
    pub fn active_count(&self) -> usize {
        let mut count = 0;
        count += self
            .contains
            .iter()
            .filter(|s| !s.trim().is_empty())
            .count();
        count += self
            .excludes
            .iter()
            .filter(|s| !s.trim().is_empty())
            .count();
        if !self.starts_with.trim().is_empty() {
            count += 1;
        }
        if !self.ends_with.trim().is_empty() {
            count += 1;
        }
        count += self
            .positions
            .iter()
            .filter(|p| p.index != 0 && !p.value.trim().is_empty())
            .count();
        if self.min_length > 0 || self.max_length > 0 {
            count += 1;
        }
        if !self.wildcard.trim().is_empty() {
            count += 1;
        }
        if self.letters_only {
            count += 1;
        }
        if self.pronounceable_only {
            count += 1;
        }
        if self.resolved_word_origin() != WordOrigin::Any {
            count += 1;
        }
        if self.sound_feel != SoundFeel::Any {
            count += 1;
        }
        count
    }

    #[must_use]
    pub fn has_any(&self) -> bool {
        self.active_count() > 0 || self.single_word_only
    }
}

#[must_use]
pub fn is_vowel(b: u8) -> bool {
    matches!(b, b'a' | b'e' | b'i' | b'o' | b'u' | b'y')
}

#[must_use]
pub fn is_valid_label(stem: &str) -> bool {
    let bytes = stem.as_bytes();
    if bytes.is_empty() || bytes.len() > 63 {
        return false;
    }
    if bytes[0] == b'-' || bytes[bytes.len() - 1] == b'-' {
        return false;
    }
    bytes
        .iter()
        .all(|&b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

#[must_use]
pub fn is_letters_only(stem: &str) -> bool {
    !stem.is_empty() && stem.bytes().all(|b| b.is_ascii_lowercase())
}

#[must_use]
pub fn sanitize_stem(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    let base = match trimmed.find('.') {
        Some(dot) if dot > 0 => &trimmed[..dot],
        _ => trimmed.as_str(),
    };
    let mut out = String::with_capacity(base.len());
    let mut prev_hyphen = false;
    for ch in base.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            out.push(ch);
            prev_hyphen = false;
        } else if (ch == '-' || ch.is_whitespace()) && !out.is_empty() && !prev_hyphen {
            out.push('-');
            prev_hyphen = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.len() > 63 {
        out.truncate(63);
        while out.ends_with('-') {
            out.pop();
        }
    }
    out
}

#[must_use]
pub fn extract_explicit_tld(raw: &str) -> Option<String> {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.contains(',') || trimmed.contains('\n') || trimmed.contains(' ') {
        return None;
    }
    let (left, right) = trimmed.split_once('.')?;
    if left.is_empty() || right.len() < 2 || right.len() > 24 {
        return None;
    }
    if !is_valid_label(left) || !right.bytes().all(|b| b.is_ascii_lowercase()) {
        return None;
    }
    Some(right.to_string())
}

#[must_use]
pub fn is_pronounceable(stem: &str) -> bool {
    if stem.len() < 2 {
        return stem.len() == 1;
    }
    let mut vowels = 0usize;
    let mut consec_v = 0usize;
    let mut consec_c = 0usize;
    for b in stem.bytes() {
        if !b.is_ascii_lowercase() {
            continue;
        }
        if is_vowel(b) {
            vowels += 1;
            consec_v += 1;
            consec_c = 0;
            if consec_v >= 4 {
                return false;
            }
        } else {
            consec_c += 1;
            consec_v = 0;
            if consec_c >= 4 {
                return false;
            }
        }
    }
    vowels > 0
}

fn match_pattern_char(ch: u8, pat: u8) -> bool {
    match pat {
        b'?' => true,
        b'V' => ch.is_ascii_lowercase() && is_vowel(ch),
        b'C' => ch.is_ascii_lowercase() && !is_vowel(ch),
        other => ch == other.to_ascii_lowercase(),
    }
}

/// Wildcard / phonetic mask matcher (`?` = any char, `*` = any sequence, `C` = consonant, `V` = vowel).
#[must_use]
pub fn match_wildcard(stem: &str, pattern: &str) -> bool {
    let s = stem.as_bytes();
    let p = pattern.as_bytes();
    let mut si = 0usize;
    let mut pi = 0usize;
    let mut star_idx: Option<usize> = None;
    let mut match_idx = 0usize;

    while si < s.len() {
        if pi < p.len() && match_pattern_char(s[si], p[pi]) {
            si += 1;
            pi += 1;
        } else if pi < p.len() && p[pi] == b'*' {
            star_idx = Some(pi);
            match_idx = si;
            pi += 1;
        } else if let Some(star) = star_idx {
            pi = star + 1;
            match_idx += 1;
            si = match_idx;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == b'*' {
        pi += 1;
    }
    pi == p.len()
}

#[must_use]
pub fn matches_rules(stem: &str, rules: &PatternRules, is_single_word: bool) -> bool {
    let s = stem.trim().to_ascii_lowercase();
    if !is_valid_label(&s) {
        return false;
    }
    if rules.min_length > 0 && s.len() < rules.min_length {
        return false;
    }
    if rules.max_length > 0 && s.len() > rules.max_length {
        return false;
    }
    if rules.single_word_only && (!is_single_word || s.contains('-') || !is_letters_only(&s)) {
        return false;
    }
    if rules.letters_only && !is_letters_only(&s) {
        return false;
    }
    if rules.pronounceable_only && !is_pronounceable(&s) {
        return false;
    }
    if rules.sound_feel != SoundFeel::Any && !matches_sound_feel(&s, rules.sound_feel) {
        return false;
    }

    let sw = rules.starts_with.trim().to_ascii_lowercase();
    if !sw.is_empty() && !s.starts_with(&sw) {
        return false;
    }

    let ew = rules.ends_with.trim().to_ascii_lowercase();
    if !ew.is_empty() && !s.ends_with(&ew) {
        return false;
    }

    for needle in &rules.contains {
        let n = needle.trim().to_ascii_lowercase();
        if !n.is_empty() && !s.contains(&n) {
            return false;
        }
    }

    for banned in &rules.excludes {
        let b = banned.trim().to_ascii_lowercase();
        if !b.is_empty() && s.contains(&b) {
            return false;
        }
    }

    for pos in &rules.positions {
        let val = pos.value.trim().to_ascii_lowercase();
        if val.is_empty() || pos.index == 0 {
            continue;
        }
        let s_len = s.len() as i32;
        let v_len = val.len() as i32;
        let start = if pos.index > 0 {
            pos.index - 1
        } else {
            s_len + pos.index - (v_len - 1)
        };
        if start < 0 || start + v_len > s_len {
            return false;
        }
        let start_u = start as usize;
        if s[start_u..start_u + val.len()] != val {
            return false;
        }
    }

    let wc = rules.wildcard.trim();
    if !wc.is_empty() && !match_wildcard(&s, wc) {
        return false;
    }

    true
}
