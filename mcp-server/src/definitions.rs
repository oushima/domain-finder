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

#[cfg(test)]
mod tests {
    use super::is_inflection_definition;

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
}
