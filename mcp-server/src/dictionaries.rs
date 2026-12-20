use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};

use crate::languages::{get_language_profile, world_languages};

type DictMap = HashMap<String, Vec<String>>;
type AllCoreCache = Arc<RwLock<Option<Arc<DictMap>>>>;

/// Thread-safe lazy dictionary loader backed by Solaris's 78-language `public/dicts/` files.
#[derive(Debug, Clone)]
pub struct DictionaryStore {
    dicts_dir: Option<PathBuf>,
    cache: Arc<RwLock<HashMap<String, Arc<Vec<String>>>>>,
    all_core: AllCoreCache,
    word_set: Arc<RwLock<HashSet<String>>>,
}

impl DictionaryStore {
    /// Creates a store, resolving `public/dicts` from an explicit path, `SOLARIS_DICTS_DIR`,
    /// the current working directory ancestors, or the running binary's ancestors.
    #[must_use]
    pub fn discover(explicit_dir: Option<PathBuf>) -> Self {
        let dicts_dir = resolve_dicts_dir(explicit_dir);
        Self {
            dicts_dir,
            cache: Arc::new(RwLock::new(HashMap::new())),
            all_core: Arc::new(RwLock::new(None)),
            word_set: Arc::new(RwLock::new(HashSet::new())),
        }
    }

    #[must_use]
    pub fn dicts_dir(&self) -> Option<&Path> {
        self.dicts_dir.as_deref()
    }

    /// Reads `index.json` word counts if present on disk.
    #[must_use]
    pub fn word_counts(&self) -> HashMap<String, usize> {
        if let Some(dir) = &self.dicts_dir {
            let idx_path = dir.join("index.json");
            if let Ok(raw) = std::fs::read_to_string(idx_path)
                && let Ok(map) = serde_json::from_str::<HashMap<String, usize>>(&raw)
            {
                return map;
            }
        }
        world_languages()
            .iter()
            .map(|l| (l.code.clone(), l.roots.len()))
            .collect()
    }

    /// Lazy-loads a single language dictionary (`4,000`–`10,000` real words) with in-memory caching.
    #[must_use]
    pub fn load_language(&self, code: &str) -> Arc<Vec<String>> {
        let clean = code.trim().to_ascii_lowercase();
        if let Ok(guard) = self.cache.read()
            && let Some(words) = guard.get(&clean)
        {
            return Arc::clone(words);
        }

        let loaded = self.read_language_from_disk(&clean).unwrap_or_else(|| {
            get_language_profile(&clean)
                .map(|p| p.roots.clone())
                .unwrap_or_default()
        });
        let arc = Arc::new(loaded);

        if let Ok(mut ws) = self.word_set.write() {
            for w in arc.iter() {
                ws.insert(w.clone());
            }
        }
        if let Ok(mut guard) = self.cache.write() {
            guard.insert(clean, Arc::clone(&arc));
        }
        arc
    }

    /// Loads dictionaries for selected languages (or English when none selected).
    #[must_use]
    pub fn load_for_scan(&self, languages: &[String]) -> HashMap<String, Vec<String>> {
        let targets: Vec<String> = if languages.is_empty() {
            vec!["en".to_string()]
        } else {
            let mut uniq = Vec::with_capacity(languages.len());
            for l in languages {
                let c = l.trim().to_ascii_lowercase();
                if !c.is_empty() && !uniq.contains(&c) {
                    uniq.push(c);
                }
            }
            uniq
        };
        targets
            .into_iter()
            .map(|code| {
                let words = self.load_language(&code);
                (code, (*words).clone())
            })
            .collect()
    }

    /// Loads the compact 78-language core index (`all-core.txt`, ~189k real words) for
    /// cross-language Look / Sound / Meaning similarity search.
    #[must_use]
    pub fn load_all_languages_core(&self) -> Arc<HashMap<String, Vec<String>>> {
        if let Ok(guard) = self.all_core.read()
            && let Some(cached) = guard.as_ref()
        {
            return Arc::clone(cached);
        }

        let mut map = HashMap::new();
        if let Some(dir) = &self.dicts_dir {
            let core_path = dir.join("all-core.txt");
            if let Ok(raw) = std::fs::read_to_string(core_path) {
                for line in raw.lines() {
                    let trimmed = line.trim();
                    if let Some((code, rest)) = trimmed.split_once(':') {
                        let c = code.trim().to_ascii_lowercase();
                        let words: Vec<String> = rest
                            .split(',')
                            .map(str::trim)
                            .filter(|w| !w.is_empty())
                            .map(str::to_string)
                            .collect();
                        if !c.is_empty() && !words.is_empty() {
                            map.insert(c, words);
                        }
                    }
                }
            }
        }

        if map.is_empty() {
            for lang in world_languages() {
                let words = self.load_language(&lang.code);
                map.insert(lang.code.clone(), (*words).clone());
            }
        } else if let Ok(mut ws) = self.word_set.write() {
            for words in map.values() {
                for w in words {
                    ws.insert(w.clone());
                }
            }
        }

        let arc = Arc::new(map);
        if let Ok(mut guard) = self.all_core.write() {
            *guard = Some(Arc::clone(&arc));
        }
        arc
    }

    #[must_use]
    pub fn is_loaded_word(&self, word: &str) -> bool {
        self.word_set.read().is_ok_and(|set| set.contains(word))
    }

    fn read_language_from_disk(&self, code: &str) -> Option<Vec<String>> {
        let dir = self.dicts_dir.as_ref()?;
        if !code.bytes().all(|b| b.is_ascii_lowercase()) {
            return None;
        }
        let path = dir.join(format!("{code}.txt"));
        let raw = std::fs::read_to_string(path).ok()?;
        let words: Vec<String> = raw
            .lines()
            .map(str::trim)
            .filter(|w| !w.is_empty())
            .map(str::to_string)
            .collect();
        if words.is_empty() { None } else { Some(words) }
    }
}

fn is_valid_dicts_dir(p: &Path) -> bool {
    p.is_dir() && (p.join("en.txt").is_file() || p.join("index.json").is_file())
}

fn resolve_dicts_dir(explicit: Option<PathBuf>) -> Option<PathBuf> {
    if let Some(dir) = explicit
        && is_valid_dicts_dir(&dir)
    {
        return Some(dir);
    }
    if let Ok(env_dir) = std::env::var("SOLARIS_DICTS_DIR") {
        let p = PathBuf::from(env_dir);
        if is_valid_dicts_dir(&p) {
            return Some(p);
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        for anc in cwd.ancestors().take(5) {
            let candidate = anc.join("public").join("dicts");
            if is_valid_dicts_dir(&candidate) {
                return Some(candidate);
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            let candidate = anc.join("public").join("dicts");
            if is_valid_dicts_dir(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}
