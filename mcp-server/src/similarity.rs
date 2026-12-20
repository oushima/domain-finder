use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

use crate::languages::is_valid_language_code;
use crate::patterns::{is_vowel, sanitize_stem};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SimilarityAxis {
    Look,
    Sound,
    Meaning,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SimilarityLangScope {
    #[default]
    All,
    Selected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimilarWordMatch {
    pub stem: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    pub look_score: u32,
    pub sound_score: u32,
    pub meaning_score: u32,
    pub composite_score: u32,
    pub matched_axes: Vec<SimilarityAxis>,
    pub is_real_word: bool,
}

#[derive(Debug, Clone, Default)]
pub struct RemoteCloud {
    pub meaning: Vec<RemoteEntry>,
    pub sound: Vec<RemoteEntry>,
    pub look: Vec<RemoteEntry>,
}

#[derive(Debug, Clone)]
pub struct RemoteEntry {
    pub stem: String,
    pub score: u32,
    pub language: String,
}

#[derive(Debug, Clone, Default)]
pub struct SimilarityCloudCache {
    entries: Arc<RwLock<HashMap<String, RemoteCloud>>>,
}

impl SimilarityCloudCache {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn get(&self, key: &str) -> Option<RemoteCloud> {
        self.entries.read().ok()?.get(key).cloned()
    }

    pub fn insert(&self, key: String, cloud: RemoteCloud) {
        if let Ok(mut guard) = self.entries.write() {
            if guard.len() > 256 {
                guard.clear();
            }
            guard.insert(key, cloud);
        }
    }
}

fn normalize_wikt_lang(raw: &str) -> Option<String> {
    let clean = raw.trim().to_ascii_lowercase();
    let mapped = match clean.as_str() {
        "cmn" | "yue" | "zh" => "zh",
        "nb" | "nn" | "no" => "no",
        "sh" => "hr",
        "fil" => "tl",
        "iw" => "he",
        "in" => "id",
        other => other,
    };
    if is_valid_language_code(mapped) {
        Some(mapped.to_string())
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// 1. Typographic Look Similarity (0-100)
// ---------------------------------------------------------------------------

fn letter_shape_class(b: u8) -> u8 {
    match b {
        b'b' | b'd' | b'f' | b'h' | b'k' | b'l' | b't' => b'A',
        b'g' | b'j' | b'p' | b'q' | b'y' => b'D',
        b'a' | b'c' | b'e' | b'o' | b's' | b'u' => b'R',
        _ => b'V',
    }
}

fn visual_silhouette(word: &str) -> Vec<u8> {
    word.bytes().map(letter_shape_class).collect()
}

fn damerau_levenshtein(a: &[u8], b: &[u8]) -> usize {
    let m = a.len();
    let n = b.len();
    if m == 0 {
        return n;
    }
    if n == 0 {
        return m;
    }
    let width = n + 1;
    let mut dp = vec![0usize; (m + 1) * width];
    for i in 0..=m {
        dp[i * width] = i;
    }
    for (j, cell) in dp.iter_mut().enumerate().take(n + 1) {
        *cell = j;
    }
    for i in 1..=m {
        for j in 1..=n {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            let mut best = (dp[(i - 1) * width + j] + 1)
                .min(dp[i * width + (j - 1)] + 1)
                .min(dp[(i - 1) * width + (j - 1)] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                best = best.min(dp[(i - 2) * width + (j - 2)] + 1);
            }
            dp[i * width + j] = best;
        }
    }
    dp[m * width + n]
}

fn bigram_dice(a: &[u8], b: &[u8]) -> f64 {
    if a.len() < 2 || b.len() < 2 {
        return 0.0;
    }
    let mut map_a: HashMap<(u8, u8), usize> = HashMap::with_capacity(a.len());
    for win in a.windows(2) {
        *map_a.entry((win[0], win[1])).or_insert(0) += 1;
    }
    let mut shared = 0usize;
    for win in b.windows(2) {
        if let Some(count) = map_a.get_mut(&(win[0], win[1]))
            && *count > 0
        {
            shared += 1;
            *count -= 1;
        }
    }
    (2.0 * shared as f64) / ((a.len() - 1) + (b.len() - 1)) as f64
}

#[must_use]
pub fn compute_look_similarity(seed: &str, cand: &str) -> u32 {
    let a = sanitize_stem(seed);
    let b = sanitize_stem(cand);
    if a.is_empty() || b.is_empty() {
        return 0;
    }
    if a == b {
        return 100;
    }
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let max_len = ab.len().max(bb.len()) as f64;
    let edit_sim = (1.0 - damerau_levenshtein(ab, bb) as f64 / max_len).max(0.0);
    let bg_sim = bigram_dice(ab, bb);

    let sil_a = visual_silhouette(&a);
    let sil_b = visual_silhouette(&b);
    let sil_sim = (1.0 - damerau_levenshtein(&sil_a, &sil_b) as f64 / max_len).max(0.0);

    let len_diff = ab.len().abs_diff(bb.len()) as f64;
    let len_score = (1.0 - len_diff / (ab.len().max(4) as f64)).max(0.0);

    let mut anchor = 0.0;
    if ab[0] == bb[0] {
        anchor += 0.45;
    }
    if ab.len() >= 2 && bb.len() >= 2 && ab[..2] == bb[..2] {
        anchor += 0.25;
    }
    if ab[ab.len() - 1] == bb[bb.len() - 1] {
        anchor += 0.30;
    }

    let raw = edit_sim * 40.0 + bg_sim * 24.0 + sil_sim * 18.0 + len_score * 10.0 + anchor * 8.0;
    (raw.round() as u32).min(99)
}

// ---------------------------------------------------------------------------
// 2. Multilingual Phonetic / Sound Similarity (0-100)
// ---------------------------------------------------------------------------

#[must_use]
pub fn phonetic_normalize(word: &str) -> String {
    let mut s = sanitize_stem(word);
    if s.is_empty() {
        return String::new();
    }
    s = s
        .replace("sch", "S")
        .replace("ph", "f")
        .replace("qu", "kw")
        .replace("ck", "k")
        .replace("ch", "S")
        .replace("sh", "S")
        .replace("th", "T")
        .replace("wh", "w");
    if let Some(rest) = s.strip_prefix("kn") {
        s = format!("n{rest}");
    }
    if let Some(rest) = s.strip_prefix("wr") {
        s = format!("r{rest}");
    }
    s = s.replace("gh", "");

    // Context-sensitive 'c' -> 's' before e/i/y, else 'k'
    let bytes = s.as_bytes();
    let mut c_norm = String::with_capacity(bytes.len());
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'c' {
            let next = bytes.get(i + 1).copied();
            if matches!(next, Some(b'e' | b'i' | b'y')) {
                c_norm.push('s');
            } else {
                c_norm.push('k');
            }
        } else {
            c_norm.push(b as char);
        }
    }

    let replaced = c_norm
        .replace('x', "ks")
        .replace("ts", "s")
        .replace("tz", "s")
        .replace('z', "s")
        .replace('w', "v")
        .replace("eu", "yu")
        .replace("ju", "yu")
        .replace("ae", "i")
        .replace("oe", "i")
        .replace("ei", "i")
        .replace("ie", "i")
        .replace("ee", "i")
        .replace("oo", "u")
        .replace("ou", "u")
        .replace("au", "o")
        .replace("aw", "o")
        .replace('y', "i")
        .replace('j', "y");

    let mut dedup = String::with_capacity(replaced.len());
    let mut prev: Option<char> = None;
    for ch in replaced.chars() {
        if Some(ch) != prev {
            dedup.push(ch);
            prev = Some(ch);
        }
    }
    dedup
}

fn vowel_melody(word: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(word.len());
    let mut prev_vowel = false;
    for b in word.bytes() {
        let v = is_vowel(b);
        if v && !prev_vowel {
            out.push(if b == b'y' { b'i' } else { b });
        }
        prev_vowel = v;
    }
    out
}

fn shared_suffix_len(a: &[u8], b: &[u8]) -> usize {
    a.iter()
        .rev()
        .zip(b.iter().rev())
        .take_while(|(x, y)| x == y)
        .count()
}

#[must_use]
pub fn compute_sound_similarity(seed: &str, cand: &str) -> u32 {
    let a = sanitize_stem(seed);
    let b = sanitize_stem(cand);
    if a.is_empty() || b.is_empty() {
        return 0;
    }
    if a == b {
        return 100;
    }
    let pa = phonetic_normalize(&a);
    let pb = phonetic_normalize(&b);
    if pa.is_empty() || pb.is_empty() {
        return 0;
    }
    if pa == pb {
        return 99;
    }

    let pab = pa.as_bytes();
    let pbb = pb.as_bytes();
    let max_p = pab.len().max(pbb.len()) as f64;
    let phon_edit = (1.0 - damerau_levenshtein(pab, pbb) as f64 / max_p).max(0.0);
    let phon_bg = bigram_dice(pab, pbb);

    let va = vowel_melody(&a);
    let vb = vowel_melody(&b);
    let max_v = va.len().max(vb.len()).max(1) as f64;
    let vowel_sim = (1.0 - damerau_levenshtein(&va, &vb) as f64 / max_v).max(0.0);
    let syl_diff = va.len().abs_diff(vb.len());
    let syl_bonus = match syl_diff {
        0 => 1.0,
        1 => 0.55,
        _ => 0.10,
    };

    let suf = shared_suffix_len(pab, pbb);
    let rhyme_sim = match suf {
        4.. => 1.0,
        3 => 0.85,
        2 => 0.55,
        1 => 0.18,
        _ => 0.0,
    };

    let onset_bonus = if pab.len() >= 2 && pbb.len() >= 2 && pab[..2] == pbb[..2] {
        1.0
    } else if pab[0] == pbb[0] {
        0.55
    } else {
        0.0
    };

    let raw = phon_edit * 34.0
        + phon_bg * 16.0
        + vowel_sim * 16.0
        + syl_bonus * 6.0
        + rhyme_sim * 20.0
        + onset_bonus * 8.0;
    (raw.round() as u32).min(99)
}

// ---------------------------------------------------------------------------
// 3. Script-to-Latin Romanizer (for Wiktionary multilingual translations)
// ---------------------------------------------------------------------------

fn strip_bracketed(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut depth_paren = 0usize;
    let mut depth_brack = 0usize;
    for ch in raw.chars() {
        match ch {
            '(' => depth_paren += 1,
            ')' => depth_paren = depth_paren.saturating_sub(1),
            '[' => depth_brack += 1,
            ']' => depth_brack = depth_brack.saturating_sub(1),
            _ if depth_paren == 0 && depth_brack == 0 => out.push(ch),
            _ => {}
        }
    }
    out
}

fn transliterate_char(ch: char) -> Option<&'static str> {
    Some(match ch {
        'ß' => "ss",
        'æ' => "ae",
        'œ' => "oe",
        'ø' | 'ο' | 'ω' | 'о' => "o",
        'ł' | 'λ' | 'л' => "l",
        'đ' | 'ð' | 'δ' | 'д' => "d",
        'þ' | 'θ' => "th",
        'ı' | 'η' | 'ι' | 'и' | 'і' => "i",
        // Greek
        'α' | 'а' => "a",
        'β' | 'в' => "v",
        'γ' | 'г' | 'ґ' => "g",
        'ε' | 'е' | 'э' => "e",
        'ζ' | 'з' => "z",
        'κ' | 'к' => "k",
        'μ' | 'м' => "m",
        'ν' | 'н' => "n",
        'ξ' => "x",
        'π' | 'п' => "p",
        'ρ' | 'р' => "r",
        'σ' | 'ς' | 'с' => "s",
        'τ' | 'т' => "t",
        'υ' | 'у' | 'ў' => "u",
        'φ' | 'ф' => "f",
        'χ' | 'ч' => "ch",
        'ψ' => "ps",
        // Cyrillic
        'б' => "b",
        'ё' => "yo",
        'ж' => "zh",
        'й' | 'ы' => "y",
        'х' => "kh",
        'ц' => "ts",
        'ш' => "sh",
        'щ' => "shch",
        'ю' => "yu",
        'я' => "ya",
        'є' => "ye",
        'ї' => "yi",
        'ј' => "j",
        'љ' => "lj",
        'њ' => "nj",
        'ћ' => "c",
        'ђ' => "dj",
        'џ' => "dz",
        'ъ' | 'ь' => "",
        _ => return None,
    })
}

#[must_use]
pub fn romanize_to_stem(raw: &str) -> String {
    let stripped = strip_bracketed(raw);
    let segments: Vec<&str> = stripped
        .split([',', ';', '/'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let chosen = segments
        .iter()
        .copied()
        .find(|seg| seg.chars().any(|c| c.is_ascii_alphabetic()))
        .or_else(|| segments.first().copied())
        .unwrap_or("");
    if chosen.is_empty() || chosen.contains(' ') {
        return String::new();
    }

    let mut out = String::with_capacity(chosen.len());
    for ch in chosen.to_lowercase().nfkd() {
        let code = ch as u32;
        if (0x0300..=0x036F).contains(&code) {
            continue;
        }
        if ch.is_ascii_lowercase() {
            out.push(ch);
        } else if let Some(rep) = transliterate_char(ch) {
            out.push_str(rep);
        }
    }

    if out.len() >= 3 && out.len() <= 14 {
        out
    } else {
        String::new()
    }
}

// ---------------------------------------------------------------------------
// 4. Remote Semantic, Phonetic & Translation Cloud (Datamuse + Wiktionary)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct DatamuseItem {
    word: String,
}

async fn fetch_datamuse(client: &reqwest::Client, query: &str) -> Vec<String> {
    let url = format!("https://api.datamuse.com/words?{query}");
    let Ok(res) = client
        .get(url)
        .timeout(Duration::from_millis(3200))
        .send()
        .await
    else {
        return Vec::new();
    };
    if !res.status().is_success() {
        return Vec::new();
    }
    res.json::<Vec<DatamuseItem>>()
        .await
        .map(|list| list.into_iter().map(|i| i.word).collect())
        .unwrap_or_default()
}

fn clean_single_word(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() || trimmed.contains(' ') || trimmed.contains('-') {
        return String::new();
    }
    romanize_to_stem(&trimmed)
}

#[derive(Debug, Deserialize)]
struct WiktRestEntry {
    definitions: Option<Vec<WiktRestDef>>,
}

#[derive(Debug, Deserialize)]
struct WiktRestDef {
    definition: Option<String>,
}

async fn resolve_english_gloss(client: &reqwest::Client, seed: &str) -> Option<String> {
    const STOP: &[&str] = &[
        "form",
        "plural",
        "singular",
        "tense",
        "verb",
        "noun",
        "with",
        "from",
        "that",
        "this",
        "state",
        "having",
        "being",
        "something",
        "someone",
        "person",
        "thing",
        "used",
        "refer",
        "meaning",
        "also",
        "especially",
    ];
    let url = format!(
        "https://en.wiktionary.org/api/rest_v1/page/definition/{}",
        urlencoding::encode(seed)
    );
    let res = client
        .get(url)
        .timeout(Duration::from_millis(2800))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let map = res
        .json::<HashMap<String, Vec<WiktRestEntry>>>()
        .await
        .ok()?;
    for (lang, entries) in map {
        if lang == "en" {
            continue;
        }
        for entry in entries {
            for def in entry.definitions.unwrap_or_default() {
                let text = strip_html(&def.definition.unwrap_or_default()).to_ascii_lowercase();
                for token in text.split(|c: char| !c.is_ascii_alphabetic()) {
                    if token.len() >= 4 && token.len() <= 12 && !STOP.contains(&token) {
                        return Some(token.to_string());
                    }
                }
            }
        }
    }
    None
}

#[derive(Debug, Deserialize)]
struct WiktParseResp {
    parse: Option<WiktParseBody>,
}

#[derive(Debug, Deserialize)]
struct WiktParseBody {
    wikitext: Option<WiktText>,
}

#[derive(Debug, Deserialize)]
struct WiktText {
    #[serde(rename = "*")]
    content: Option<String>,
}

async fn fetch_wiktionary_translations(
    client: &reqwest::Client,
    english_word: &str,
) -> Vec<(String, String)> {
    let url = format!(
        "https://en.wiktionary.org/w/api.php?action=parse&page={}&prop=wikitext&format=json",
        urlencoding::encode(english_word)
    );
    let Ok(res) = client
        .get(url)
        .timeout(Duration::from_millis(3200))
        .send()
        .await
    else {
        return Vec::new();
    };
    if !res.status().is_success() {
        return Vec::new();
    }
    let Ok(parsed) = res.json::<WiktParseResp>().await else {
        return Vec::new();
    };
    let Some(wt) = parsed
        .parse
        .and_then(|p| p.wikitext)
        .and_then(|w| w.content)
    else {
        return Vec::new();
    };

    let mut out = Vec::new();
    let mut rest = wt.as_str();
    while let Some(idx) = rest.find("{{t") {
        rest = &rest[idx + 3..];
        let after_marker = if let Some(s) = rest.strip_prefix("+|") {
            s
        } else if let Some(s) = rest.strip_prefix('|') {
            s
        } else {
            continue;
        };
        let Some(end) = after_marker.find("}}") else {
            break;
        };
        let body = &after_marker[..end];
        rest = &after_marker[end + 2..];

        let parts: Vec<&str> = body.split('|').collect();
        if parts.len() < 2 {
            continue;
        }
        let Some(lang) = normalize_wikt_lang(parts[0]) else {
            continue;
        };
        let word_field = parts[1].trim();
        let tr_field = parts[2..]
            .iter()
            .find_map(|p| p.strip_prefix("tr="))
            .map_or("", str::trim);
        let stem = romanize_to_stem(if tr_field.is_empty() {
            word_field
        } else {
            tr_field
        });
        if !stem.is_empty() {
            out.push((stem, lang));
        }
    }
    out
}

pub async fn fetch_remote_similarity_cloud(
    client: &reqwest::Client,
    cache: &SimilarityCloudCache,
    seed: &str,
    axes: &[SimilarityAxis],
    need_multilingual: bool,
) -> RemoteCloud {
    let clean_seed = sanitize_stem(seed);
    if clean_seed.is_empty() || axes.is_empty() {
        return RemoteCloud::default();
    }

    let mut sorted_axes = axes.to_vec();
    sorted_axes.sort_by_key(|a| match a {
        SimilarityAxis::Look => 0,
        SimilarityAxis::Sound => 1,
        SimilarityAxis::Meaning => 2,
    });
    let cache_key = format!(
        "{clean_seed}:{:?}:{}",
        sorted_axes,
        if need_multilingual { "multi" } else { "en" }
    );
    if let Some(hit) = cache.get(&cache_key) {
        return hit;
    }

    let want_meaning = axes.contains(&SimilarityAxis::Meaning);
    let want_sound = axes.contains(&SimilarityAxis::Sound);
    let want_look = axes.contains(&SimilarityAxis::Look);
    let enc = urlencoding::encode(&clean_seed);

    let (ml_raw, syn_raw, trg_raw, sound_raw, nry_raw, look_raw) = tokio::join!(
        async {
            if want_meaning {
                fetch_datamuse(client, &format!("ml={enc}&max=100")).await
            } else {
                Vec::new()
            }
        },
        async {
            if want_meaning {
                fetch_datamuse(client, &format!("rel_syn={enc}&max=40")).await
            } else {
                Vec::new()
            }
        },
        async {
            if want_meaning {
                fetch_datamuse(client, &format!("rel_trg={enc}&max=30")).await
            } else {
                Vec::new()
            }
        },
        async {
            if want_sound {
                fetch_datamuse(client, &format!("sl={enc}&max=60")).await
            } else {
                Vec::new()
            }
        },
        async {
            if want_sound {
                fetch_datamuse(client, &format!("rel_nry={enc}&max=35")).await
            } else {
                Vec::new()
            }
        },
        async {
            if want_look {
                fetch_datamuse(client, &format!("sp={enc}&max=60")).await
            } else {
                Vec::new()
            }
        }
    );

    let mut meaning_seed = clean_seed.clone();
    let mut meaning_items = syn_raw;
    meaning_items.extend(ml_raw);
    if want_meaning
        && meaning_items.len() < 3
        && let Some(gloss) = resolve_english_gloss(client, &clean_seed).await
    {
        meaning_seed = gloss.clone();
        meaning_items = fetch_datamuse(
            client,
            &format!("ml={}&max=55", urlencoding::encode(&gloss)),
        )
        .await;
    }

    let mut meaning_map: HashMap<String, RemoteEntry> = HashMap::new();
    let mut add_meaning = |stem: String, score: u32, language: String| {
        if stem.is_empty() || stem == clean_seed {
            return;
        }
        match meaning_map.get(&stem) {
            Some(prev) if prev.score >= score => {}
            _ => {
                meaning_map.insert(
                    stem.clone(),
                    RemoteEntry {
                        stem,
                        score,
                        language,
                    },
                );
            }
        }
    };

    if meaning_seed != clean_seed {
        add_meaning(meaning_seed.clone(), 95, "en".to_string());
    }
    for (idx, word) in meaning_items.iter().enumerate() {
        let stem = clean_single_word(word);
        if !stem.is_empty() {
            let sc = (96.0 - idx as f64 * 0.65).round().max(58.0) as u32;
            add_meaning(stem, sc, "en".to_string());
        }
    }
    for (idx, word) in trg_raw.iter().enumerate() {
        let stem = clean_single_word(word);
        if !stem.is_empty() {
            let sc = (78.0 - idx as f64 * 0.9).round().max(52.0) as u32;
            add_meaning(stem, sc, "en".to_string());
        }
    }

    if want_meaning && need_multilingual {
        let mut pivots = vec![meaning_seed.clone()];
        for word in &meaning_items {
            let s = clean_single_word(word);
            if !s.is_empty() && s != meaning_seed && s != clean_seed && !pivots.contains(&s) {
                pivots.push(s);
                if pivots.len() >= 6 {
                    break;
                }
            }
        }
        let futures_list = pivots
            .iter()
            .map(|p| fetch_wiktionary_translations(client, p));
        let batches = futures::future::join_all(futures_list).await;
        for (batch_idx, batch) in batches.into_iter().enumerate() {
            let base = if batch_idx == 0 {
                94
            } else {
                86u32.saturating_sub((batch_idx as u32) * 4).max(72)
            };
            for (stem, lang) in batch {
                add_meaning(stem, base, lang);
            }
        }
    }

    let mut sound = Vec::new();
    for (idx, word) in sound_raw.iter().enumerate() {
        let stem = clean_single_word(word);
        if !stem.is_empty() && stem != clean_seed {
            sound.push(RemoteEntry {
                stem,
                score: 95u32.saturating_sub(idx as u32).max(62),
                language: "en".to_string(),
            });
        }
    }
    for (idx, word) in nry_raw.iter().enumerate() {
        let stem = clean_single_word(word);
        if !stem.is_empty() && stem != clean_seed {
            sound.push(RemoteEntry {
                stem,
                score: 84u32.saturating_sub(idx as u32).max(58),
                language: "en".to_string(),
            });
        }
    }

    let mut look = Vec::new();
    for (idx, word) in look_raw.iter().enumerate() {
        let stem = clean_single_word(word);
        if !stem.is_empty() && stem != clean_seed {
            look.push(RemoteEntry {
                stem,
                score: 94u32.saturating_sub(idx as u32).max(62),
                language: "en".to_string(),
            });
        }
    }

    let cloud = RemoteCloud {
        meaning: meaning_map.into_values().collect(),
        sound,
        look,
    };
    cache.insert(cache_key, cloud.clone());
    cloud
}

/// Fetches and merges remote semantic, phonetic, and orthographic clouds across up to 4 seeds.
pub async fn fetch_multi_seed_similarity_cloud(
    client: &reqwest::Client,
    cache: &SimilarityCloudCache,
    seeds: &[String],
    axes: &[SimilarityAxis],
    need_multilingual: bool,
) -> RemoteCloud {
    let mut clean: Vec<String> = Vec::new();
    for s in seeds {
        let st = sanitize_stem(s);
        if st.len() >= 2 && !clean.contains(&st) {
            clean.push(st);
            if clean.len() >= 4 {
                break;
            }
        }
    }
    if clean.is_empty() {
        return RemoteCloud::default();
    }
    if clean.len() == 1 {
        return fetch_remote_similarity_cloud(client, cache, &clean[0], axes, need_multilingual)
            .await;
    }

    let futs = clean
        .iter()
        .map(|s| fetch_remote_similarity_cloud(client, cache, s, axes, need_multilingual));
    let clouds = futures::future::join_all(futs).await;
    let seed_set: HashSet<&str> = clean.iter().map(String::as_str).collect();

    let merge = |lists: Vec<Vec<RemoteEntry>>| -> Vec<RemoteEntry> {
        let mut map: HashMap<String, RemoteEntry> = HashMap::new();
        for list in lists {
            for item in list {
                if seed_set.contains(item.stem.as_str()) {
                    continue;
                }
                map.entry(item.stem.clone())
                    .and_modify(|prev| {
                        prev.score = prev.score.max(item.score).saturating_add(6).min(99);
                    })
                    .or_insert(item);
            }
        }
        map.into_values().collect()
    };

    let mut m_lists = Vec::with_capacity(clouds.len());
    let mut s_lists = Vec::with_capacity(clouds.len());
    let mut l_lists = Vec::with_capacity(clouds.len());
    for c in clouds {
        m_lists.push(c.meaning);
        s_lists.push(c.sound);
        l_lists.push(c.look);
    }

    RemoteCloud {
        meaning: merge(m_lists),
        sound: merge(s_lists),
        look: merge(l_lists),
    }
}

// ---------------------------------------------------------------------------
// 5. Fast 2-Stage Cross-Language Dictionary Similarity Ranking
// ---------------------------------------------------------------------------

fn passes_fast_prefilter(
    seed: &[u8],
    seed_phon: &[u8],
    seed_bigrams: &HashSet<(u8, u8)>,
    seed_end2: &[u8],
    word: &[u8],
) -> bool {
    if word.len().abs_diff(seed.len()) > 4 || word.is_empty() {
        return false;
    }
    if word[0] == seed[0] {
        return true;
    }
    if !seed_end2.is_empty() && word.ends_with(seed_end2) {
        return true;
    }
    if seed_phon.len() >= 2 && word.ends_with(&seed_phon[seed_phon.len() - 2..]) {
        return true;
    }
    let mut shared = 0usize;
    for win in word.windows(2) {
        if seed_bigrams.contains(&(win[0], win[1])) {
            shared += 1;
            if shared >= 2 {
                return true;
            }
        }
    }
    false
}

struct SeedPreMeta {
    seed: Vec<u8>,
    phon: Vec<u8>,
    end2: Vec<u8>,
    bigrams: HashSet<(u8, u8)>,
}

struct SimilarityAcc {
    stem: String,
    language: Option<String>,
    look_score: u32,
    sound_score: u32,
    meaning_score: u32,
    is_real_word: bool,
}

#[must_use]
pub fn rank_similar_words<S: std::hash::BuildHasher>(
    seed_raw: &str,
    axes: &[SimilarityAxis],
    dictionaries: &HashMap<String, Vec<String>, S>,
    allowed_languages: Option<&HashSet<String, S>>,
    remote_cloud: Option<&RemoteCloud>,
    limit: usize,
) -> Vec<SimilarWordMatch> {
    let single = [seed_raw.to_string()];
    rank_similar_words_multi(
        &single,
        axes,
        dictionaries,
        allowed_languages,
        remote_cloud,
        limit,
    )
}

#[must_use]
pub fn rank_similar_words_multi<S: std::hash::BuildHasher>(
    seeds_raw: &[String],
    axes: &[SimilarityAxis],
    dictionaries: &HashMap<String, Vec<String>, S>,
    allowed_languages: Option<&HashSet<String, S>>,
    remote_cloud: Option<&RemoteCloud>,
    limit: usize,
) -> Vec<SimilarWordMatch> {
    let mut seed_list: Vec<String> = Vec::new();
    for s in seeds_raw {
        let clean = sanitize_stem(s);
        if clean.len() >= 2 && !seed_list.contains(&clean) {
            seed_list.push(clean);
            if seed_list.len() >= 4 {
                break;
            }
        }
    }
    if seed_list.is_empty() || axes.is_empty() || limit == 0 {
        return Vec::new();
    }
    let seed_set: HashSet<&str> = seed_list.iter().map(String::as_str).collect();

    let want_look = axes.contains(&SimilarityAxis::Look);
    let want_sound = axes.contains(&SimilarityAxis::Sound);
    let want_meaning = axes.contains(&SimilarityAxis::Meaning);

    let best_look = |cand: &str| -> u32 {
        seed_list
            .iter()
            .map(|s| compute_look_similarity(s, cand))
            .max()
            .unwrap_or(0)
    };
    let best_sound = |cand: &str| -> u32 {
        seed_list
            .iter()
            .map(|s| compute_sound_similarity(s, cand))
            .max()
            .unwrap_or(0)
    };

    let mut acc_map: HashMap<String, SimilarityAcc> = HashMap::new();
    let mut upsert = |stem: &str, lang: Option<&str>, look_s: u32, sound_s: u32, meaning_s: u32| {
        if stem.is_empty() || seed_set.contains(stem) {
            return;
        }
        if let (Some(allow), Some(l)) = (allowed_languages, lang)
            && !allow.contains(l)
        {
            return;
        }
        let entry = acc_map
            .entry(stem.to_string())
            .or_insert_with(|| SimilarityAcc {
                stem: stem.to_string(),
                language: lang.map(str::to_string),
                look_score: 0,
                sound_score: 0,
                meaning_score: 0,
                is_real_word: true,
            });
        if entry.language.is_none()
            && let Some(l) = lang
        {
            entry.language = Some(l.to_string());
        }
        entry.look_score = entry.look_score.max(look_s);
        entry.sound_score = entry.sound_score.max(sound_s);
        entry.meaning_score = entry.meaning_score.max(meaning_s);
    };

    if let Some(cloud) = remote_cloud {
        if want_meaning {
            for m in &cloud.meaning {
                upsert(&m.stem, Some(&m.language), 0, 0, m.score);
            }
        }
        if want_sound {
            for s in &cloud.sound {
                upsert(&s.stem, Some(&s.language), 0, s.score, 0);
            }
        }
        if want_look {
            for l in &cloud.look {
                upsert(&l.stem, Some(&l.language), l.score, 0, 0);
            }
        }
    }

    if want_look || want_sound {
        let seed_meta: Vec<SeedPreMeta> = seed_list
            .iter()
            .map(|s| {
                let sb = s.as_bytes().to_vec();
                let sp = phonetic_normalize(s).into_bytes();
                let end2 = if sb.len() >= 2 {
                    sb[sb.len() - 2..].to_vec()
                } else {
                    Vec::new()
                };
                let bg: HashSet<(u8, u8)> = sb.windows(2).map(|w| (w[0], w[1])).collect();
                SeedPreMeta {
                    seed: sb,
                    phon: sp,
                    end2,
                    bigrams: bg,
                }
            })
            .collect();

        for (lang_code, words) in dictionaries {
            if let Some(allow) = allowed_languages
                && !allow.contains(lang_code)
            {
                continue;
            }
            for w in words {
                if seed_set.contains(w.as_str()) {
                    continue;
                }
                let wb = w.as_bytes();
                let pre_ok = seed_meta
                    .iter()
                    .any(|m| passes_fast_prefilter(&m.seed, &m.phon, &m.bigrams, &m.end2, wb));
                if !pre_ok {
                    continue;
                }
                let look = if want_look { best_look(w) } else { 0 };
                let sound = if want_sound { best_sound(w) } else { 0 };
                if (want_look && look >= 56) || (want_sound && sound >= 60) {
                    upsert(w, Some(lang_code), look, sound, 0);
                }
            }
        }
    }

    let mut scored: Vec<SimilarWordMatch> = Vec::with_capacity(acc_map.len());
    for item in acc_map.into_values() {
        let look = if want_look {
            item.look_score.max(best_look(&item.stem))
        } else {
            0
        };
        let sound = if want_sound {
            item.sound_score.max(best_sound(&item.stem))
        } else {
            0
        };
        let meaning = if want_meaning { item.meaning_score } else { 0 };

        let mut matched_axes = Vec::with_capacity(3);
        if want_look && look >= 54 {
            matched_axes.push(SimilarityAxis::Look);
        }
        if want_sound && sound >= 58 {
            matched_axes.push(SimilarityAxis::Sound);
        }
        if want_meaning && meaning >= 52 {
            matched_axes.push(SimilarityAxis::Meaning);
        }
        if matched_axes.is_empty() {
            continue;
        }

        let mut sum = 0u32;
        if want_look {
            sum += look;
        }
        if want_sound {
            sum += sound;
        }
        if want_meaning {
            sum += meaning;
        }
        let avg = f64::from(sum) / axes.len() as f64;
        let peak = f64::from(look.max(sound).max(meaning));
        let synergy = match matched_axes.len() {
            3.. => 16.0,
            2 => 9.0,
            _ => 0.0,
        };
        let composite = ((avg * 0.62 + peak * 0.38 + synergy).round() as u32).min(99);

        scored.push(SimilarWordMatch {
            stem: item.stem,
            language: item.language,
            look_score: look,
            sound_score: sound,
            meaning_score: meaning,
            composite_score: composite,
            matched_axes,
            is_real_word: item.is_real_word,
        });
    }

    scored.sort_by(|a, b| {
        if b.matched_axes.len() != a.matched_axes.len()
            && b.composite_score.abs_diff(a.composite_score) <= 6
        {
            return b.matched_axes.len().cmp(&a.matched_axes.len());
        }
        b.composite_score
            .cmp(&a.composite_score)
            .then_with(|| a.stem.cmp(&b.stem))
    });

    if axes.len() >= 2 && scored.len() > 20 {
        let mut final_list = Vec::with_capacity(limit.min(scored.len()));
        let mut added = HashSet::with_capacity(limit);

        let multi_cap = (limit * 2 / 5).min(48);
        for m in scored
            .iter()
            .filter(|m| m.matched_axes.len() >= 2)
            .take(multi_cap)
        {
            if added.insert(m.stem.clone()) {
                final_list.push(m.clone());
                if final_list.len() >= limit {
                    return final_list;
                }
            }
        }

        let mut buckets: Vec<Vec<&SimilarWordMatch>> = axes
            .iter()
            .map(|&axis| {
                let mut b: Vec<&SimilarWordMatch> = scored
                    .iter()
                    .filter(|m| m.matched_axes.contains(&axis))
                    .collect();
                b.sort_by(|x, y| {
                    let sx = match axis {
                        SimilarityAxis::Look => x.look_score,
                        SimilarityAxis::Sound => x.sound_score,
                        SimilarityAxis::Meaning => x.meaning_score,
                    };
                    let sy = match axis {
                        SimilarityAxis::Look => y.look_score,
                        SimilarityAxis::Sound => y.sound_score,
                        SimilarityAxis::Meaning => y.meaning_score,
                    };
                    sy.cmp(&sx)
                });
                b
            })
            .collect();

        let max_len = buckets.iter().map(Vec::len).max().unwrap_or(0);
        for i in 0..max_len {
            for bucket in &mut buckets {
                if let Some(&item) = bucket.get(i)
                    && added.insert(item.stem.clone())
                {
                    final_list.push(item.clone());
                    if final_list.len() >= limit {
                        return final_list;
                    }
                }
            }
        }
        return final_list;
    }

    scored.truncate(limit);
    scored
}

pub(crate) fn strip_html(html: &str) -> String {
    // Strip <style>...</style> and <script>...</script> blocks completely before tag removal
    // so MediaWiki inline CSS (.mw-parser-output {...}) never leaks into definitions.
    let mut cleaned = html.to_string();
    for tag in ["style", "script"] {
        let open_needle = format!("<{tag}");
        let close_needle = format!("</{tag}>");
        loop {
            let lower = cleaned.to_ascii_lowercase();
            let Some(start) = lower.find(&open_needle) else {
                break;
            };
            let end = lower[start..]
                .find(&close_needle)
                .map_or(cleaned.len(), |rel| start + rel + close_needle.len());
            cleaned.replace_range(start..end, " ");
        }
    }

    let mut out = String::with_capacity(cleaned.len());
    let mut in_tag = false;
    for ch in cleaned.chars() {
        match ch {
            '<' => {
                in_tag = true;
                out.push(' ');
            }
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::strip_html;

    #[test]
    fn strip_html_removes_mediawiki_style_and_script_blocks() {
        let raw = "to place; to put <style data-mw-deduplicate=\"TemplateStyles:r1\">.mw-parser-output .tag{font-style:italic}</style> to <b>lay</b><script>alert(1)</script>";
        assert_eq!(strip_html(raw), "to place; to put to lay");
    }
}
