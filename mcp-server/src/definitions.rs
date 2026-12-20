use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::similarity::strip_html;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DefinitionSense {
    pub part_of_speech: String,
    pub definition: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WordDefinition {
    pub word: String,
    pub language: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phonetic: Option<String>,
    pub senses: Vec<DefinitionSense>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub synonyms: Vec<String>,
    pub source: String,
    pub wiktionary_url: String,
}

#[derive(Debug, Clone, Default)]
pub struct DefinitionCache {
    entries: Arc<RwLock<HashMap<String, Option<WordDefinition>>>>,
}

impl DefinitionCache {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }
}

#[derive(Debug, Deserialize)]
struct FreeDictEntry {
    phonetic: Option<String>,
    phonetics: Option<Vec<FreeDictPhonetic>>,
    meanings: Option<Vec<FreeDictMeaning>>,
}

#[derive(Debug, Deserialize)]
struct FreeDictPhonetic {
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FreeDictMeaning {
    part_of_speech: Option<String>,
    definitions: Option<Vec<FreeDictDef>>,
    synonyms: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct FreeDictDef {
    definition: Option<String>,
}

async fn fetch_free_dictionary_en(client: &reqwest::Client, word: &str) -> Option<WordDefinition> {
    let url = format!(
        "https://api.dictionaryapi.dev/api/v2/entries/en/{}",
        urlencoding::encode(word)
    );
    let res = client
        .get(url)
        .timeout(Duration::from_millis(3800))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let list = res.json::<Vec<FreeDictEntry>>().await.ok()?;
    let entry = list.into_iter().next()?;
    let meanings = entry.meanings?;
    if meanings.is_empty() {
        return None;
    }

    let mut senses = Vec::new();
    let mut syn_set = HashSet::new();
    let mut synonyms = Vec::new();
    for m in meanings {
        let pos = m.part_of_speech.unwrap_or_default();
        for s in m.synonyms.unwrap_or_default() {
            if !s.is_empty() && synonyms.len() < 6 && syn_set.insert(s.clone()) {
                synonyms.push(s);
            }
        }
        for d in m.definitions.unwrap_or_default() {
            if let Some(def) = d.definition {
                let text = def.trim();
                if !text.is_empty() && senses.len() < 4 {
                    senses.push(DefinitionSense {
                        part_of_speech: pos.clone(),
                        definition: text.to_string(),
                    });
                }
            }
        }
        if senses.len() >= 4 {
            break;
        }
    }
    if senses.is_empty() {
        return None;
    }

    let phonetic = entry.phonetic.filter(|p| !p.trim().is_empty()).or_else(|| {
        entry
            .phonetics
            .unwrap_or_default()
            .into_iter()
            .filter_map(|p| p.text)
            .find(|t| !t.trim().is_empty())
    });

    Some(WordDefinition {
        word: word.to_string(),
        language: "English".to_string(),
        phonetic,
        senses,
        synonyms,
        source: "dictionaryapi".to_string(),
        wiktionary_url: format!(
            "https://en.wiktionary.org/wiki/{}",
            urlencoding::encode(word)
        ),
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WiktRestEntry {
    part_of_speech: Option<String>,
    language: Option<String>,
    definitions: Option<Vec<WiktRestDef>>,
}

#[derive(Debug, Deserialize)]
struct WiktRestDef {
    definition: Option<String>,
}

async fn fetch_wiktionary_multilingual(
    client: &reqwest::Client,
    word: &str,
    preferred_langs: &[String],
) -> Option<WordDefinition> {
    let url = format!(
        "https://en.wiktionary.org/api/rest_v1/page/definition/{}",
        urlencoding::encode(word)
    );
    let res = client
        .get(url)
        .timeout(Duration::from_millis(3800))
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let data = res
        .json::<HashMap<String, Vec<WiktRestEntry>>>()
        .await
        .ok()?;
    if data.is_empty() {
        return None;
    }

    let mut ordered_keys: Vec<String> = preferred_langs
        .iter()
        .filter(|c| data.contains_key(*c))
        .cloned()
        .collect();
    if data.contains_key("en") && !ordered_keys.iter().any(|k| k == "en") {
        ordered_keys.push("en".to_string());
    }
    for k in data.keys() {
        if !ordered_keys.contains(k) {
            ordered_keys.push(k.clone());
        }
    }

    for lang_key in ordered_keys {
        let Some(entries) = data.get(&lang_key) else {
            continue;
        };
        let mut senses = Vec::new();
        let mut language_name = lang_key.to_ascii_uppercase();
        for e in entries {
            if let Some(l) = &e.language
                && !l.is_empty()
            {
                language_name.clone_from(l);
            }
            let pos = e.part_of_speech.clone().unwrap_or_default();
            for d in e.definitions.as_deref().unwrap_or(&[]) {
                let clean = strip_html(d.definition.as_deref().unwrap_or(""));
                if clean.len() >= 3 && senses.len() < 4 {
                    senses.push(DefinitionSense {
                        part_of_speech: pos.clone(),
                        definition: clean,
                    });
                }
            }
            if senses.len() >= 4 {
                break;
            }
        }
        if !senses.is_empty() {
            return Some(WordDefinition {
                word: word.to_string(),
                language: language_name,
                phonetic: None,
                senses,
                synonyms: Vec::new(),
                source: "wiktionary".to_string(),
                wiktionary_url: format!(
                    "https://en.wiktionary.org/wiki/{}",
                    urlencoding::encode(word)
                ),
            });
        }
    }
    None
}

/// Looks up the live dictionary definition for any domain stem across English and
/// multilingual Wiktionary entries.
pub async fn lookup_word_definition(
    client: &reqwest::Client,
    cache: &DefinitionCache,
    stem: &str,
    preferred_langs: &[String],
) -> Option<WordDefinition> {
    let clean = stem.trim().to_ascii_lowercase();
    if clean.len() < 2 || !clean.bytes().all(|b| b.is_ascii_lowercase()) {
        return None;
    }

    let mut sorted = preferred_langs.to_vec();
    sorted.sort();
    let cache_key = format!("{clean}:{}", sorted.join(","));
    if let Ok(guard) = cache.entries.read()
        && let Some(hit) = guard.get(&cache_key)
    {
        return hit.clone();
    }

    let prefer_non_en = preferred_langs.iter().any(|c| c != "en");
    let result = if prefer_non_en {
        match fetch_wiktionary_multilingual(client, &clean, preferred_langs).await {
            Some(def) => Some(def),
            None => fetch_free_dictionary_en(client, &clean).await,
        }
    } else {
        match fetch_free_dictionary_en(client, &clean).await {
            Some(def) => Some(def),
            None => fetch_wiktionary_multilingual(client, &clean, preferred_langs).await,
        }
    };

    if let Ok(mut guard) = cache.entries.write() {
        if guard.len() > 4000 {
            guard.clear();
        }
        guard.insert(cache_key, result.clone());
    }
    result
}

/// Returns `true` when a dictionary gloss only describes a grammatical inflection,
/// declension, or conjugation (rather than a standalone dictionary headword).
#[must_use]
pub fn is_inflection_definition(text: &str) -> bool {
    const MARKERS: &[&str] = &[
        "inflection of ",
        "genitive singular of ",
        "genitive plural of ",
        "dative singular of ",
        "dative plural of ",
        "dative / ablative ",
        "dative / locative ",
        "ablative singular of ",
        "ablative plural of ",
        "accusative singular of ",
        "accusative plural of ",
        "accusative supine of ",
        "vocative singular of ",
        "vocative plural of ",
        "nominative plural of ",
        "first-person singular ",
        "second-person singular ",
        "third-person singular ",
        "first-person plural ",
        "second-person plural ",
        "third-person plural ",
        "plural of ",
        "plural preterite ",
        "singular past ",
        "present active infinitive of ",
        "future active infinitive of ",
        "perfect passive participle of ",
        "present active participle of ",
        "present subjunctive of ",
        "conditional of ",
        "gerund of ",
        "supine of ",
    ];
    let lower = text.to_ascii_lowercase();
    MARKERS.iter().any(|m| lower.contains(m))
}

#[derive(Debug, Deserialize)]
struct MwBatchResponse {
    query: Option<MwBatchQuery>,
}

#[derive(Debug, Deserialize)]
struct MwBatchQuery {
    pages: Option<HashMap<String, MwBatchPage>>,
}

#[derive(Debug, Deserialize)]
struct MwBatchPage {
    title: Option<String>,
    missing: Option<serde_json::Value>,
    revisions: Option<Vec<MwBatchRevision>>,
}

#[derive(Debug, Deserialize)]
struct MwBatchRevision {
    slots: Option<MwBatchSlots>,
}

#[derive(Debug, Deserialize)]
struct MwBatchSlots {
    main: Option<MwBatchMain>,
}

#[derive(Debug, Deserialize)]
struct MwBatchMain {
    #[serde(rename = "*")]
    content: Option<String>,
}

fn lang_code_to_wikt_heading(code: &str) -> Option<&'static str> {
    match code.to_ascii_lowercase().as_str() {
        "en" => Some("English"),
        "la" => Some("Latin"),
        "el" => Some("Greek"),
        "nl" => Some("Dutch"),
        "ja" => Some("Japanese"),
        "fr" => Some("French"),
        "de" => Some("German"),
        "es" => Some("Spanish"),
        "it" => Some("Italian"),
        "pt" => Some("Portuguese"),
        "sv" => Some("Swedish"),
        "no" => Some("Norwegian"),
        "da" => Some("Danish"),
        "fi" => Some("Finnish"),
        "pl" => Some("Polish"),
        "ru" => Some("Russian"),
        "tr" => Some("Turkish"),
        "ar" => Some("Arabic"),
        "he" => Some("Hebrew"),
        "ko" => Some("Korean"),
        "zh" => Some("Chinese"),
        "hi" => Some("Hindi"),
        "sa" => Some("Sanskrit"),
        _ => None,
    }
}

fn clean_wikitext_gloss(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if i + 1 < bytes.len() && bytes[i] == b'{' && bytes[i + 1] == b'{' {
            let start = i + 2;
            let mut depth = 1usize;
            let mut j = start;
            while j + 1 < bytes.len() && depth > 0 {
                if bytes[j] == b'{' && bytes[j + 1] == b'{' {
                    depth += 1;
                    j += 2;
                } else if bytes[j] == b'}' && bytes[j + 1] == b'}' {
                    depth -= 1;
                    j += 2;
                } else {
                    j += 1;
                }
            }
            let inner = &raw[start..j.saturating_sub(2)];
            let parts: Vec<&str> = inner.split('|').collect();
            let tpl = parts.first().map(|s| s.trim().to_ascii_lowercase());
            match tpl.as_deref() {
                Some("lb") if parts.len() >= 3 => {
                    out.push('(');
                    out.push_str(&parts[2..].join(", "));
                    out.push(')');
                }
                Some("inflection of" | "form of") if parts.len() >= 3 => {
                    out.push_str("inflection of ");
                    out.push_str(parts[2].trim());
                }
                Some("alt form" | "alternative form of" | "alt spelling of")
                    if parts.len() >= 3 =>
                {
                    out.push_str("alternative form of ");
                    out.push_str(parts[2].trim());
                }
                Some("l" | "m") if parts.len() >= 3 => {
                    out.push_str(parts[2].trim());
                }
                Some("gloss") if parts.len() >= 2 => {
                    out.push('(');
                    out.push_str(parts[1].trim());
                    out.push(')');
                }
                Some("taxlink") if parts.len() >= 2 => {
                    out.push_str(parts[1].trim());
                }
                _ => {}
            }
            i = j;
            continue;
        }
        if i + 1 < bytes.len() && bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let start = i + 2;
            if let Some(rel_end) = raw[start..].find("]]") {
                let inner = &raw[start..start + rel_end];
                let text = inner.rsplit('|').next().unwrap_or(inner);
                out.push_str(text);
                i = start + rel_end + 2;
                continue;
            }
        }
        if let Some(ch) = raw[i..].chars().next() {
            if ch != '\'' {
                out.push(ch);
            }
            i += ch.len_utf8();
        } else {
            break;
        }
    }
    out.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .trim_matches(|c: char| matches!(c, ' ' | ',' | ';' | ':' | '-'))
        .to_string()
}

/// Extracts a concise 1-line `(POS) gloss` from Wiktionary wikitext, prioritizing `preferred_langs`.
#[must_use]
pub fn extract_wikitext_gloss(wikitext: &str, preferred_langs: &[String]) -> Option<String> {
    const POS_HEADINGS: &[&str] = &[
        "Noun",
        "Verb",
        "Adjective",
        "Adverb",
        "Proper noun",
        "Interjection",
        "Conjunction",
        "Pronoun",
        "Particle",
        "Determiner",
        "Participle",
    ];
    if wikitext.is_empty() {
        return None;
    }

    let mut headings: Vec<&str> = preferred_langs
        .iter()
        .filter_map(|c| lang_code_to_wikt_heading(c))
        .collect();
    if !headings.contains(&"English") {
        headings.push("English");
    }

    let section = headings
        .iter()
        .find_map(|h| {
            let marker = format!("=={h}==");
            let spaced = format!("== {h} ==");
            let start = wikitext
                .find(&marker)
                .map(|p| p + marker.len())
                .or_else(|| wikitext.find(&spaced).map(|p| p + spaced.len()))?;
            let rest = &wikitext[start..];
            let end = rest
                .find("\n==")
                .filter(|&pos| !rest[pos + 3..].starts_with('='))
                .unwrap_or(rest.len());
            Some(&rest[..end])
        })
        .unwrap_or(wikitext);

    let mut current_pos: Option<&str> = None;
    for line in section.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("===") && trimmed.ends_with("===") {
            let inner = trimmed.trim_matches('=').trim();
            current_pos = POS_HEADINGS.iter().copied().find(|&p| p == inner);
            continue;
        }
        if let Some(rest) = line.strip_prefix("# ")
            && !rest.starts_with(':')
            && !rest.starts_with('*')
        {
            let gloss = clean_wikitext_gloss(rest);
            if gloss.len() >= 3 {
                let prefixed = match current_pos {
                    Some(pos) => format!("({pos}) {gloss}"),
                    None => gloss,
                };
                if prefixed.chars().count() <= 115 {
                    return Some(prefixed);
                }
                let mut truncated: String = prefixed.chars().take(114).collect();
                truncated.push('…');
                return Some(truncated);
            }
        }
    }
    None
}

/// Batched Wiktionary definition lookup (50 titles per HTTP request) so filtering large
/// sweeps by `definition_filter` (`defined`/`undefined`) or `headwords_only` runs fast with zero 429s.
pub async fn batch_lookup_definitions(
    client: &reqwest::Client,
    stems: &[String],
    preferred_langs: &[String],
) -> HashMap<String, Option<String>> {
    let mut out: HashMap<String, Option<String>> = HashMap::new();
    let mut unique: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for raw in stems {
        let clean = raw.trim().to_ascii_lowercase();
        if clean.len() < 2 || !clean.bytes().all(|b| b.is_ascii_lowercase()) {
            if !clean.is_empty() {
                out.insert(clean, None);
            }
            continue;
        }
        if seen.insert(clean.clone()) {
            unique.push(clean);
        }
    }

    for chunk in unique.chunks(50) {
        let titles = chunk.join("|");
        let url = format!(
            "https://en.wiktionary.org/w/api.php?action=query&titles={}&prop=revisions&rvprop=content&rvslots=main&format=json",
            urlencoding::encode(&titles)
        );
        let Ok(res) = client
            .get(&url)
            .timeout(Duration::from_millis(8000))
            .send()
            .await
        else {
            continue;
        };
        if !res.status().is_success() {
            continue;
        }
        let Ok(payload) = res.json::<MwBatchResponse>().await else {
            continue;
        };
        let mut found_titles: HashSet<String> = HashSet::new();
        if let Some(pages) = payload.query.and_then(|q| q.pages) {
            for page in pages.into_values() {
                let Some(title) = page.title.map(|t| t.to_ascii_lowercase()) else {
                    continue;
                };
                found_titles.insert(title.clone());
                let gloss = if page.missing.is_some() {
                    None
                } else {
                    page.revisions
                        .and_then(|mut r| r.pop())
                        .and_then(|r| r.slots)
                        .and_then(|s| s.main)
                        .and_then(|m| m.content)
                        .and_then(|wt| extract_wikitext_gloss(&wt, preferred_langs))
                };
                out.insert(title, gloss);
            }
        }
        for w in chunk {
            if !found_titles.contains(w) {
                out.entry(w.clone()).or_insert(None);
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::{extract_wikitext_gloss, is_inflection_definition};

    #[test]
    fn detects_inflection_vs_standalone_headword() {
        assert!(is_inflection_definition(
            "(Verb) first-person singular perfect active indicative of abdō"
        ));
        assert!(is_inflection_definition("(Noun) genitive singular of arx"));
        assert!(!is_inflection_definition("(Noun) A Gaulish javelin"));
        assert!(!is_inflection_definition(
            "(Noun) a mediator , arbiter , umpire"
        ));
    }

    #[test]
    fn extracts_preferred_language_wikitext_gloss() {
        let wt = "==Latin==\n===Noun===\n# {{lb|la|classical}} [[eclogue]], a chosen [[poem]]\n==English==\n===Noun===\n# fallback";
        assert_eq!(
            extract_wikitext_gloss(wt, &["la".to_string()]).as_deref(),
            Some("(Noun) (classical) eclogue, a chosen poem")
        );
    }
}
