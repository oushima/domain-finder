use std::collections::HashMap;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageProfile {
    pub code: String,
    pub flag: String,
    pub native_name: String,
    pub english_name: String,
    pub keywords: String,
    pub roots: Vec<String>,
    pub onsets: Vec<String>,
    pub nuclei: Vec<String>,
    pub codas: Vec<String>,
}

const LANGUAGES_JSON: &str = include_str!("../data/languages.json");

static WORLD_LANGUAGES: OnceLock<Vec<LanguageProfile>> = OnceLock::new();
static LANGUAGE_INDEX: OnceLock<HashMap<String, usize>> = OnceLock::new();

#[must_use]
pub fn world_languages() -> &'static [LanguageProfile] {
    WORLD_LANGUAGES.get_or_init(|| serde_json::from_str(LANGUAGES_JSON).unwrap_or_default())
}

#[must_use]
pub fn get_language_profile(code: &str) -> Option<&'static LanguageProfile> {
    let idx_map = LANGUAGE_INDEX.get_or_init(|| {
        world_languages()
            .iter()
            .enumerate()
            .map(|(i, lang)| (lang.code.to_ascii_lowercase(), i))
            .collect()
    });
    let clean = code.trim().to_ascii_lowercase();
    idx_map.get(&clean).map(|&i| &world_languages()[i])
}

#[must_use]
pub fn is_valid_language_code(code: &str) -> bool {
    get_language_profile(code).is_some()
}
