use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::dictionaries::DictionaryStore;
use crate::languages::{LanguageProfile, get_language_profile, world_languages};
use crate::patterns::{
    PatternRules, WordOrigin, is_pronounceable, is_vowel, matches_rules, sanitize_stem,
};
use crate::similarity::{SimilarWordMatch, SimilarityAxis};
use crate::tlds::get_tld_info;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StyleTone {
    Solar,
    Minimal,
    Tech,
    Nature,
    Craft,
    Playful,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReasonCode {
    UltraShort,
    Short,
    SingleWord,
    Pronounceable,
    PremiumTld,
    ExactMatch,
    SimilarTone,
    SimilarLook,
    SimilarSound,
    SimilarMeaning,
    VisualTwin,
    SameDna,
    DomainHack,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RelationKind {
    Exact,
    Tone,
    Visual,
    Hack,
    Pattern,
    Dna,
}

#[derive(Debug, Clone)]
pub struct Candidate {
    pub stem: String,
    pub is_single_word: bool,
    pub is_real_word: bool,
    pub is_exact: bool,
    pub relation: RelationKind,
    pub vibe: StyleTone,
    pub dna_score: Option<u32>,
    pub match_hint: Option<String>,
    pub language: Option<String>,
    pub similarity_axes: Vec<SimilarityAxis>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainHack {
    pub stem: String,
    pub tld: String,
    pub domain: String,
    pub full_word: String,
}

struct LexiconEntry {
    word: &'static str,
    vibe: StyleTone,
    is_real_word: bool,
}

const LEXICON: &[LexiconEntry] = &[
    // Solar
    LexiconEntry {
        word: "amber",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "ember",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "radiant",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "zenith",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "halcyon",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "solstice",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "sunlit",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "beacon",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "saffron",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "aurora",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "lumen",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "apricity",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "solarium",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "alpenglow",
        vibe: StyleTone::Solar,
        is_real_word: true,
    },
    LexiconEntry {
        word: "aurelia",
        vibe: StyleTone::Solar,
        is_real_word: false,
    },
    LexiconEntry {
        word: "heliora",
        vibe: StyleTone::Solar,
        is_real_word: false,
    },
    // Minimal
    LexiconEntry {
        word: "forma",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "claro",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "linea",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "verso",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "folio",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "slate",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "lucid",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "poise",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "serif",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "quietude",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "limpid",
        vibe: StyleTone::Minimal,
        is_real_word: true,
    },
    LexiconEntry {
        word: "clarevo",
        vibe: StyleTone::Minimal,
        is_real_word: false,
    },
    LexiconEntry {
        word: "monetra",
        vibe: StyleTone::Minimal,
        is_real_word: false,
    },
    // Tech
    LexiconEntry {
        word: "kinetic",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "pulse",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "kestrel",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "vector",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "cipher",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "orbit",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "stratum",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "kernel",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "meridian",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "cobalt",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "photon",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "lattice",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "zephyr",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "velox",
        vibe: StyleTone::Tech,
        is_real_word: true,
    },
    LexiconEntry {
        word: "kinetix",
        vibe: StyleTone::Tech,
        is_real_word: false,
    },
    LexiconEntry {
        word: "veloria",
        vibe: StyleTone::Tech,
        is_real_word: false,
    },
    // Nature
    LexiconEntry {
        word: "breeze",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "grove",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "fjord",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "cedar",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "willow",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "harbor",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "meadow",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "canopy",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "rivulet",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "estuary",
        vibe: StyleTone::Nature,
        is_real_word: true,
    },
    LexiconEntry {
        word: "sylvara",
        vibe: StyleTone::Nature,
        is_real_word: false,
    },
    // Craft
    LexiconEntry {
        word: "atelier",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "foundry",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "chisel",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "vellum",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "patina",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "plinth",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "motif",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "emblem",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "chamfer",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "dovetail",
        vibe: StyleTone::Craft,
        is_real_word: true,
    },
    LexiconEntry {
        word: "velluma",
        vibe: StyleTone::Craft,
        is_real_word: false,
    },
    // Playful
    LexiconEntry {
        word: "mirth",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "whimsy",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "brio",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "tempo",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "ripple",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "bloom",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "jubilant",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "frolic",
        vibe: StyleTone::Playful,
        is_real_word: true,
    },
    LexiconEntry {
        word: "zestora",
        vibe: StyleTone::Playful,
        is_real_word: false,
    },
];

const BRANDABLE_ENDINGS: &[&str] = &[
    "aris", "etra", "oria", "elio", "ova", "ara", "ino", "ura", "ixo", "evo", "alo", "umi", "eko",
    "lyn", "iva", "ano", "ora", "exa", "osa", "ena", "ira", "ulo", "axi", "oni",
];

const SOFT_SUFFIXES: &[&str] = &[
    "a", "o", "i", "is", "ia", "en", "ly", "fy", "io", "er", "on", "ix",
];
const COMPOUND_PREFIXES: &[&str] = &[
    "get", "use", "try", "go", "hey", "my", "with", "open", "pure",
];
const COMPOUND_SUFFIXES: &[&str] = &[
    "hq", "lab", "labs", "app", "hub", "kit", "base", "flow", "works", "grid", "craft", "forge",
    "loom", "pulse", "dock", "mint", "field", "path",
];

const HACK_TLDS: &[&str] = &[
    "studio", "design", "cloud", "page", "tech", "app", "dev", "com", "net", "org", "io", "ai",
    "co", "so", "sh", "me", "to", "nl", "jp", "uk", "de", "eu", "gg",
];

#[must_use]
pub fn find_domain_hacks(query: &str) -> Vec<DomainHack> {
    let stem = sanitize_stem(query);
    if stem.len() < 4 || stem.contains('-') {
        return Vec::new();
    }
    let mut hacks = Vec::new();
    let mut seen = HashSet::new();
    for &tld in HACK_TLDS {
        if let Some(left) = stem.strip_suffix(tld)
            && left.len() >= 2
        {
            let domain = format!("{left}.{tld}");
            if seen.insert(domain.clone()) {
                hacks.push(DomainHack {
                    stem: left.to_string(),
                    tld: tld.to_string(),
                    domain,
                    full_word: stem.clone(),
                });
                if hacks.len() >= 5 {
                    break;
                }
            }
        }
    }
    hacks
}

fn trim_trailing_vowel(stem: &str) -> &str {
    if stem.len() <= 3 {
        return stem;
    }
    if let Some(&last) = stem.as_bytes().last()
        && is_vowel(last)
    {
        return &stem[..stem.len() - 1];
    }
    stem
}

fn visual_twins(base: &str) -> Vec<String> {
    if base.len() < 3 {
        return Vec::new();
    }
    let bytes = base.as_bytes();
    let mut out = Vec::new();
    for i in (1..bytes.len()).rev() {
        let alts: &[u8] = match bytes[i] {
            b'a' => b"oei",
            b'e' => b"ai",
            b'i' => b"aoy",
            b'o' => b"au",
            b'u' => b"oa",
            b'c' => b"k",
            b'k' => b"c",
            b's' => b"z",
            _ => continue,
        };
        for &alt in alts {
            let mut buf = bytes.to_vec();
            buf[i] = alt;
            if let Ok(cand) = String::from_utf8(buf)
                && cand != base
                && is_pronounceable(&cand)
            {
                out.push(cand);
                if out.len() >= 6 {
                    return out;
                }
            }
        }
    }
    out
}

fn has_triple_repeat(s: &str) -> bool {
    s.as_bytes()
        .windows(3)
        .any(|w| w[0] == w[1] && w[1] == w[2])
}

fn try_push_brandable(
    raw: &str,
    rules: &PatternRules,
    needed: usize,
    max_per_prefix: usize,
    seen: &mut HashSet<String>,
    prefix_counts: &mut HashMap<String, usize>,
    found: &mut Vec<String>,
) {
    if found.len() >= needed {
        return;
    }
    let w = sanitize_stem(raw);
    if w.len() < 5 || w.len() > 12 || seen.contains(&w) || has_triple_repeat(&w) {
        return;
    }
    let p3 = w[..3.min(w.len())].to_string();
    if prefix_counts.get(&p3).copied().unwrap_or(0) >= max_per_prefix {
        return;
    }
    if matches_rules(&w, rules, true) && is_pronounceable(&w) {
        seen.insert(w.clone());
        *prefix_counts.entry(p3).or_insert(0) += 1;
        found.push(w);
    }
}

fn synthesize_brandables(
    rules: &PatternRules,
    needed: usize,
    profiles: &[&LanguageProfile],
    seed_roots: &[String],
    seen: &mut HashSet<String>,
) -> Vec<String> {
    if needed == 0 {
        return Vec::new();
    }
    let prefix = rules.starts_with.trim().to_ascii_lowercase();
    let suffix = rules.ends_with.trim().to_ascii_lowercase();
    let contains = rules
        .contains
        .iter()
        .find(|c| !c.trim().is_empty())
        .map(|c| c.trim().to_ascii_lowercase())
        .unwrap_or_default();

    let mut found = Vec::with_capacity(needed);
    let mut prefix_counts: HashMap<String, usize> = HashMap::new();
    let max_per_prefix = if prefix.len() >= 2 {
        (needed / 6).max(6)
    } else {
        (needed / 70).clamp(1, 2)
    };

    let root_target = needed.div_ceil(2);
    for (j, &end) in BRANDABLE_ENDINGS.iter().enumerate() {
        if found.len() >= root_target {
            break;
        }
        for i in 0..seed_roots.len() {
            if found.len() >= root_target {
                break;
            }
            let root = sanitize_stem(&seed_roots[(i + j * 3) % seed_roots.len()]);
            if root.len() < 3 {
                continue;
            }
            let base = trim_trailing_vowel(&root[..root.len().min(5)]);
            if !prefix.is_empty() && !base.starts_with(&prefix) {
                try_push_brandable(
                    &format!("{prefix}{}{end}", &base[..base.len().min(3)]),
                    rules,
                    needed,
                    max_per_prefix,
                    seen,
                    &mut prefix_counts,
                    &mut found,
                );
            } else if !suffix.is_empty() && !end.ends_with(&suffix) {
                try_push_brandable(
                    &format!("{base}{}{suffix}", &end[..end.len().min(2)]),
                    rules,
                    needed,
                    max_per_prefix,
                    seen,
                    &mut prefix_counts,
                    &mut found,
                );
            } else {
                try_push_brandable(
                    &format!("{base}{end}"),
                    rules,
                    needed,
                    max_per_prefix,
                    seen,
                    &mut prefix_counts,
                    &mut found,
                );
            }
            if !contains.is_empty() {
                try_push_brandable(
                    &format!(
                        "{}{contains}{}",
                        &base[..base.len().min(3)],
                        &end[..end.len().min(3)]
                    ),
                    rules,
                    needed,
                    max_per_prefix,
                    seen,
                    &mut prefix_counts,
                    &mut found,
                );
            }
        }
    }

    // Phonotactic syllable synthesis across selected language profiles
    let onsets: Vec<&str> = if prefix.is_empty() {
        profiles
            .iter()
            .flat_map(|p| p.onsets.iter().map(String::as_str))
            .collect()
    } else {
        vec![prefix.as_str()]
    };
    let nuclei: Vec<&str> = profiles
        .iter()
        .flat_map(|p| p.nuclei.iter().map(String::as_str))
        .collect();
    let codas: Vec<&str> = if suffix.is_empty() {
        profiles
            .iter()
            .flat_map(|p| p.codas.iter().map(String::as_str))
            .collect()
    } else {
        vec![suffix.as_str()]
    };

    if !onsets.is_empty() && !nuclei.is_empty() && !codas.is_empty() {
        for round in 0..6usize {
            if found.len() >= needed {
                break;
            }
            for a_idx in 0..onsets.len() {
                if found.len() >= needed {
                    break;
                }
                let a = onsets[(a_idx + round * 3) % onsets.len()];
                let b = nuclei[(a_idx + round * 5) % nuclei.len()];
                let mid = onsets[(a_idx * 3 + round * 2 + 2) % onsets.len()];
                let c = codas[(a_idx * 2 + round * 3) % codas.len()];
                if !contains.is_empty() {
                    try_push_brandable(
                        &format!("{a}{contains}{c}"),
                        rules,
                        needed,
                        max_per_prefix,
                        seen,
                        &mut prefix_counts,
                        &mut found,
                    );
                    try_push_brandable(
                        &format!("{a}{b}{contains}{c}"),
                        rules,
                        needed,
                        max_per_prefix,
                        seen,
                        &mut prefix_counts,
                        &mut found,
                    );
                    try_push_brandable(
                        &format!("{contains}{b}{c}"),
                        rules,
                        needed,
                        max_per_prefix,
                        seen,
                        &mut prefix_counts,
                        &mut found,
                    );
                }
                if round % 2 == 0 {
                    try_push_brandable(
                        &format!("{a}{b}{mid}{c}"),
                        rules,
                        needed,
                        max_per_prefix,
                        seen,
                        &mut prefix_counts,
                        &mut found,
                    );
                }
                try_push_brandable(
                    &format!("{a}{b}{c}"),
                    rules,
                    needed,
                    max_per_prefix,
                    seen,
                    &mut prefix_counts,
                    &mut found,
                );
            }
        }
    }

    found
}

pub struct GenerateParams<'a> {
    pub query: &'a str,
    pub tones: &'a [StyleTone],
    pub languages: &'a [String],
    pub rules: &'a PatternRules,
    pub limit: usize,
    pub prefer_com_available: bool,
    pub dictionaries: &'a HashMap<String, Vec<String>>,
    pub dict_store: &'a DictionaryStore,
    pub similar_matches: &'a [SimilarWordMatch],
}

struct CandidateCollector<'a> {
    limit: usize,
    dict_only: bool,
    invented_only: bool,
    rules: &'a PatternRules,
    seen: HashSet<String>,
    out: Vec<Candidate>,
}

impl<'a> CandidateCollector<'a> {
    fn new(limit: usize, dict_only: bool, invented_only: bool, rules: &'a PatternRules) -> Self {
        Self {
            limit,
            dict_only,
            invented_only,
            rules,
            seen: HashSet::with_capacity(limit * 2),
            out: Vec::with_capacity(limit),
        }
    }

    fn len(&self) -> usize {
        self.out.len()
    }

    fn push(&mut self, cand: Candidate) {
        if self.out.len() >= self.limit {
            return;
        }
        let stem = sanitize_stem(&cand.stem);
        if stem.is_empty() || self.seen.contains(&stem) {
            return;
        }
        if self.dict_only && !cand.is_real_word && !cand.is_exact {
            return;
        }
        if self.invented_only && cand.is_real_word && !cand.is_exact {
            return;
        }
        if !matches_rules(&stem, self.rules, cand.is_single_word) {
            return;
        }
        self.seen.insert(stem.clone());
        self.out.push(Candidate { stem, ..cand });
    }
}

#[must_use]
pub fn generate_candidates(params: &GenerateParams<'_>) -> Vec<Candidate> {
    let word_origin = params.rules.resolved_word_origin();
    let dict_only = word_origin == WordOrigin::Dictionary;
    let invented_only = word_origin == WordOrigin::Invented;

    let active_profiles: Vec<&LanguageProfile> = if params.languages.is_empty() {
        world_languages().iter().take(8).collect()
    } else {
        params
            .languages
            .iter()
            .filter_map(|c| get_language_profile(c))
            .collect()
    };

    let resolved_vibe = params.tones.first().copied().unwrap_or(StyleTone::Solar);
    let mut collector =
        CandidateCollector::new(params.limit, dict_only, invented_only, params.rules);

    let raw_tokens: Vec<&str> = params
        .query
        .split([',', ';', '\n'])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    let primary_seed = if raw_tokens.len() == 1 {
        sanitize_stem(raw_tokens[0])
    } else {
        String::new()
    };

    // 1. Exact query tokens
    for tok in &raw_tokens {
        let stem = sanitize_stem(tok);
        if stem.is_empty() {
            continue;
        }
        let is_single = !stem.contains('-') && !tok.contains(' ');
        collector.push(Candidate {
            stem: stem.clone(),
            is_single_word: is_single,
            is_real_word: is_single || params.dict_store.is_loaded_word(&stem),
            is_exact: true,
            relation: RelationKind::Exact,
            vibe: resolved_vibe,
            dna_score: None,
            match_hint: None,
            language: None,
            similarity_axes: Vec::new(),
        });
    }

    // 2. Dedicated Look / Sound / Meaning similarity matches (single or multi-seed)
    if !raw_tokens.is_empty() && !params.similar_matches.is_empty() && !invented_only {
        let hint_seed = if primary_seed.is_empty() {
            sanitize_stem(raw_tokens[0])
        } else {
            primary_seed.clone()
        };
        for m in params.similar_matches {
            if collector.len() >= params.limit {
                break;
            }
            let rel = if m.matched_axes.contains(&SimilarityAxis::Meaning) {
                RelationKind::Tone
            } else if m.matched_axes.contains(&SimilarityAxis::Sound) {
                RelationKind::Dna
            } else {
                RelationKind::Visual
            };
            collector.push(Candidate {
                stem: m.stem.clone(),
                is_single_word: true,
                is_real_word: m.is_real_word,
                is_exact: false,
                relation: rel,
                vibe: resolved_vibe,
                dna_score: Some(m.composite_score),
                match_hint: Some(hint_seed.clone()),
                language: m.language.clone(),
                similarity_axes: m.matched_axes.clone(),
            });
        }
    }

    // 3. Visual/phonetic morphs around single query
    if !primary_seed.is_empty() && !dict_only {
        let root = trim_trailing_vowel(&primary_seed);
        for &suf in SOFT_SUFFIXES {
            let cand = format!("{root}{suf}");
            if cand != primary_seed && cand.len() >= 3 && cand.len() <= 14 {
                let real = params.dict_store.is_loaded_word(&cand);
                collector.push(Candidate {
                    stem: cand,
                    is_single_word: true,
                    is_real_word: real,
                    is_exact: false,
                    relation: RelationKind::Visual,
                    vibe: resolved_vibe,
                    dna_score: None,
                    match_hint: Some(primary_seed.clone()),
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
        }
        for twin in visual_twins(&primary_seed) {
            let real = params.dict_store.is_loaded_word(&twin);
            collector.push(Candidate {
                stem: twin,
                is_single_word: true,
                is_real_word: real,
                is_exact: false,
                relation: RelationKind::Visual,
                vibe: resolved_vibe,
                dna_score: None,
                match_hint: Some(primary_seed.clone()),
                language: None,
                similarity_axes: Vec::new(),
            });
        }
        for &end in BRANDABLE_ENDINGS.iter().take(8) {
            let cand = format!("{root}{end}");
            if cand != primary_seed && cand.len() >= 5 && cand.len() <= 14 {
                collector.push(Candidate {
                    stem: cand,
                    is_single_word: true,
                    is_real_word: false,
                    is_exact: false,
                    relation: RelationKind::Visual,
                    vibe: resolved_vibe,
                    dna_score: None,
                    match_hint: Some(primary_seed.clone()),
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
        }
        if !params.rules.single_word_only {
            for &suf in COMPOUND_SUFFIXES.iter().take(6) {
                collector.push(Candidate {
                    stem: format!("{primary_seed}{suf}"),
                    is_single_word: false,
                    is_real_word: false,
                    is_exact: false,
                    relation: RelationKind::Hack,
                    vibe: resolved_vibe,
                    dna_score: None,
                    match_hint: Some(primary_seed.clone()),
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
            for &pre in COMPOUND_PREFIXES.iter().take(4) {
                collector.push(Candidate {
                    stem: format!("{pre}{primary_seed}"),
                    is_single_word: false,
                    is_real_word: false,
                    is_exact: false,
                    relation: RelationKind::Hack,
                    vibe: resolved_vibe,
                    dna_score: None,
                    match_hint: Some(primary_seed.clone()),
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
        }
    }

    // 4. Full dictionaries from selected languages (or English base)
    let real_quota = if dict_only {
        params.limit
    } else if invented_only {
        0
    } else if params.rules.single_word_only {
        (params.limit * 72) / 100
    } else if params.prefer_com_available {
        (params.limit * 55) / 100
    } else {
        (params.limit * 68) / 100
    };

    let mut seed_pool: Vec<String> = Vec::new();
    if !primary_seed.is_empty() {
        seed_pool.push(primary_seed.clone());
    }
    for m in params.similar_matches.iter().take(40) {
        seed_pool.push(m.stem.clone());
    }

    if !invented_only && !params.languages.is_empty() {
        let dicts: Vec<(&str, &Vec<String>)> = params
            .languages
            .iter()
            .filter_map(|c| {
                let lc = c.trim().to_ascii_lowercase();
                params
                    .dictionaries
                    .get(&lc)
                    .map(|words| (c.as_str(), words))
            })
            .collect();
        let max_len = dicts.iter().map(|(_, d)| d.len()).max().unwrap_or(0);
        for i in 0..max_len {
            if collector.len() >= real_quota {
                break;
            }
            for &(lang_code, words) in &dicts {
                if let Some(w) = words.get(i) {
                    if seed_pool.len() < 160 {
                        seed_pool.push(w.clone());
                    }
                    collector.push(Candidate {
                        stem: w.clone(),
                        is_single_word: true,
                        is_real_word: true,
                        is_exact: false,
                        relation: RelationKind::Pattern,
                        vibe: resolved_vibe,
                        dna_score: None,
                        match_hint: None,
                        language: Some(lang_code.to_string()),
                        similarity_axes: Vec::new(),
                    });
                }
            }
        }
    }

    // Style lexicon entries
    let tone_entries: Vec<&LexiconEntry> = if params.tones.is_empty() {
        LEXICON.iter().collect()
    } else {
        LEXICON
            .iter()
            .filter(|e| params.tones.contains(&e.vibe))
            .collect()
    };

    if !invented_only {
        for entry in tone_entries.iter().filter(|e| e.is_real_word) {
            if collector.len() >= real_quota {
                break;
            }
            seed_pool.push(entry.word.to_string());
            collector.push(Candidate {
                stem: entry.word.to_string(),
                is_single_word: true,
                is_real_word: true,
                is_exact: false,
                relation: if raw_tokens.is_empty() {
                    RelationKind::Pattern
                } else {
                    RelationKind::Tone
                },
                vibe: entry.vibe,
                dna_score: None,
                match_hint: None,
                language: None,
                similarity_axes: Vec::new(),
            });
        }

        // Fill remaining real_quota from English base dictionary
        if collector.len() < real_quota
            && let Some(en_dict) = params.dictionaries.get("en")
        {
            for w in en_dict {
                if collector.len() >= real_quota {
                    break;
                }
                collector.push(Candidate {
                    stem: w.clone(),
                    is_single_word: true,
                    is_real_word: true,
                    is_exact: false,
                    relation: if raw_tokens.is_empty() {
                        RelationKind::Pattern
                    } else {
                        RelationKind::Tone
                    },
                    vibe: resolved_vibe,
                    dna_score: None,
                    match_hint: None,
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
        }
    }

    // 5. Coined brandable synthesis (skipped when Dictionary-only)
    if !dict_only && collector.len() < params.limit {
        if invented_only {
            for entry in tone_entries.iter().filter(|e| !e.is_real_word) {
                if collector.len() >= params.limit / 4 {
                    break;
                }
                collector.push(Candidate {
                    stem: entry.word.to_string(),
                    is_single_word: true,
                    is_real_word: false,
                    is_exact: false,
                    relation: RelationKind::Pattern,
                    vibe: entry.vibe,
                    dna_score: None,
                    match_hint: None,
                    language: None,
                    similarity_axes: Vec::new(),
                });
            }
        }
        if seed_pool.is_empty() {
            seed_pool.extend(LEXICON.iter().take(40).map(|e| e.word.to_string()));
        }
        let needed = params.limit.saturating_sub(collector.len());
        let coined = synthesize_brandables(
            params.rules,
            needed,
            &active_profiles,
            &seed_pool,
            &mut collector.seen,
        );
        for stem in coined {
            let real = params.dict_store.is_loaded_word(&stem);
            if invented_only && real {
                continue;
            }
            collector.out.push(Candidate {
                stem,
                is_single_word: true,
                is_real_word: real,
                is_exact: false,
                relation: if raw_tokens.is_empty() {
                    RelationKind::Pattern
                } else {
                    RelationKind::Tone
                },
                vibe: resolved_vibe,
                dna_score: None,
                match_hint: None,
                language: None,
                similarity_axes: Vec::new(),
            });
            if collector.len() >= params.limit {
                break;
            }
        }
    }

    collector.out
}

#[must_use]
pub fn score_candidate(cand: &Candidate, tld: &str, query: &str) -> (u32, Vec<ReasonCode>) {
    let mut score: i32 = 30;
    let mut reasons: Vec<ReasonCode> = Vec::with_capacity(6);
    let len = cand.stem.len();

    if (3..=5).contains(&len) {
        score += 22;
        reasons.push(ReasonCode::UltraShort);
    } else if (6..=8).contains(&len) {
        score += 16;
        reasons.push(ReasonCode::Short);
    } else if (9..=11).contains(&len) {
        score += 8;
    } else if len > 11 {
        score -= ((len - 11) * 2).min(18) as i32;
    }

    if cand.is_single_word {
        score += 10;
        reasons.push(ReasonCode::SingleWord);
    }

    if cand.is_real_word {
        score += 10;
    }

    if is_pronounceable(&cand.stem) && !cand.stem.contains('-') {
        score += 10;
        reasons.push(ReasonCode::Pronounceable);
    }

    if cand.is_exact {
        score += 16;
        reasons.insert(0, ReasonCode::ExactMatch);
    } else if !cand.similarity_axes.is_empty() {
        let base_sim = cand.dna_score.unwrap_or(70) / 5;
        let multi = (cand.similarity_axes.len().saturating_sub(1) as u32) * 4;
        score += (base_sim + multi).min(20) as i32;
        let mut sim_reasons = Vec::with_capacity(3);
        if cand.similarity_axes.contains(&SimilarityAxis::Meaning) {
            sim_reasons.push(ReasonCode::SimilarMeaning);
        }
        if cand.similarity_axes.contains(&SimilarityAxis::Sound) {
            sim_reasons.push(ReasonCode::SimilarSound);
        }
        if cand.similarity_axes.contains(&SimilarityAxis::Look) {
            sim_reasons.push(ReasonCode::SimilarLook);
        }
        for r in sim_reasons.into_iter().rev() {
            reasons.insert(0, r);
        }
    } else {
        match cand.relation {
            RelationKind::Dna => {
                score += 13;
                reasons.push(ReasonCode::SameDna);
            }
            RelationKind::Tone => {
                score += 8;
                reasons.push(ReasonCode::SimilarTone);
            }
            RelationKind::Visual => {
                score += 7;
                reasons.push(ReasonCode::VisualTwin);
            }
            RelationKind::Hack => {
                score += 10;
                reasons.push(ReasonCode::DomainHack);
            }
            RelationKind::Exact | RelationKind::Pattern => {}
        }
    }

    let info = get_tld_info(tld);
    score += (info.prestige_weight / 2) as i32;
    if info.prestige_weight >= 20 {
        reasons.push(ReasonCode::PremiumTld);
    }

    let q = sanitize_stem(query);
    if !q.is_empty() && !cand.is_exact && cand.stem.starts_with(&q[..q.len().min(3)]) {
        score += 4;
    }

    reasons.truncate(3);
    (score.clamp(15, 99) as u32, reasons)
}
