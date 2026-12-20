use std::collections::HashSet;
use std::fmt::Write as _;
use std::path::PathBuf;

use futures::future::join_all;
use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::currency::CurrencyConverter;
use crate::definitions::{
    DefinitionCache, WordDefinition, batch_lookup_definitions, is_inflection_definition,
    lookup_word_definition,
};
use crate::dictionaries::DictionaryStore;
use crate::error::{Result, SolarisError};
use crate::handles::check_handles;
use crate::languages::world_languages;
use crate::patterns::{
    DefinitionFilter, PatternRules, SoundFeel, extract_explicit_tld, matches_sound_feel,
    sanitize_stem,
};
use crate::scanner::{AvailabilityStatus, CheckOutcome, DomainScanner};
use crate::similarity::{
    SimilarityAxis, SimilarityCloudCache, SimilarityLangScope, fetch_multi_seed_similarity_cloud,
    rank_similar_words_multi,
};
use crate::suggest::{
    GenerateParams, ReasonCode, StyleTone, find_domain_hacks, generate_candidates, score_candidate,
};
use crate::tlds::{DEFAULT_TLDS, supported_tlds};

pub const SERVER_NAME: &str = "solaris-mcp";
pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const PROTOCOL_VERSION: &str = "2024-11-05";

const DEFAULT_MAX_RESULTS: usize = 20;
const HARD_MAX_RESULTS: usize = 50;

/// Shared application state for the Solaris MCP server.
#[derive(Debug, Clone)]
pub struct SolarisServer {
    pub client: reqwest::Client,
    pub scanner: DomainScanner,
    pub dicts: DictionaryStore,
    pub sim_cache: SimilarityCloudCache,
    pub def_cache: DefinitionCache,
    pub currency: CurrencyConverter,
}

impl SolarisServer {
    pub fn new(dicts_dir: Option<PathBuf>) -> Result<Self> {
        let client = reqwest::Client::builder()
            .user_agent(format!(
                "{SERVER_NAME}/{SERVER_VERSION} (+https://github.com/oushima/solaris-domain-name-search)"
            ))
            .pool_max_idle_per_host(32)
            .build()?;
        let scanner = DomainScanner::new(client.clone());
        let dicts = DictionaryStore::discover(dicts_dir);
        Ok(Self {
            client,
            scanner,
            dicts,
            sim_cache: SimilarityCloudCache::new(),
            def_cache: DefinitionCache::new(),
            currency: CurrencyConverter::new(),
        })
    }

    /// Runs the newline-delimited JSON-RPC 2.0 MCP loop over stdin/stdout.
    pub async fn run_stdio(&self) -> Result<()> {
        let stdin = tokio::io::stdin();
        let mut stdout = tokio::io::stdout();
        let mut reader = BufReader::new(stdin).lines();

        while let Some(line) = reader.next_line().await? {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(reply) = self.handle_raw_message(trimmed).await {
                let mut payload = serde_json::to_string(&reply)?;
                payload.push('\n');
                stdout.write_all(payload.as_bytes()).await?;
                stdout.flush().await?;
            }
        }
        Ok(())
    }

    /// Processes a single JSON-RPC 2.0 message string and returns an optional response
    /// (`None` for notifications).
    pub async fn handle_raw_message(&self, raw: &str) -> Option<Value> {
        let req: JsonRpcRequest = match serde_json::from_str(raw) {
            Ok(r) => r,
            Err(err) => {
                return Some(json_rpc_error(
                    &Value::Null,
                    -32700,
                    &format!("Parse error: {err}"),
                ));
            }
        };

        let is_notification = req.id.is_none();
        let id = req.id.unwrap_or(Value::Null);

        match req.method.as_str() {
            "initialize" => {
                let client_proto = req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("protocolVersion"))
                    .and_then(Value::as_str)
                    .unwrap_or(PROTOCOL_VERSION);
                let negotiated = match client_proto {
                    "2025-03-26" | "2024-11-05" => client_proto,
                    _ => PROTOCOL_VERSION,
                };
                Some(json_rpc_result(
                    &id,
                    &json!({
                        "protocolVersion": negotiated,
                        "capabilities": {
                            "tools": { "listChanged": false },
                            "resources": { "subscribe": false, "listChanged": false }
                        },
                        "serverInfo": {
                            "name": SERVER_NAME,
                            "version": SERVER_VERSION
                        },
                        "instructions": "Solaris MCP: compact-JSON domain availability scanner (DoH+RDAP+WHOIS), pattern/letter-position rules, sound_feel (grounded/crisp/flowing), multi-seed Look/Sound/Meaning similarity across 78 languages, deep DNS/RDAP inspection, dictionary definitions, domain hacks, handles, and currency conversion."
                    }),
                ))
            }
            "notifications/initialized" | "notifications/cancelled" => None,
            "ping" => Some(json_rpc_result(&id, &json!({}))),
            "tools/list" => Some(json_rpc_result(
                &id,
                &json!({ "tools": tool_definitions() }),
            )),
            "tools/call" => {
                let params = req.params.unwrap_or_else(|| json!({}));
                let name = params
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                match self.call_tool(name, args).await {
                    Ok(value) => {
                        // Compact single-line JSON with zero duplicate structuredContent payload
                        // for maximum token efficiency without losing any fields or accuracy.
                        let text =
                            serde_json::to_string(&value).unwrap_or_else(|_| value.to_string());
                        Some(json_rpc_result(
                            &id,
                            &json!({
                                "content": [{ "type": "text", "text": text }],
                                "isError": false
                            }),
                        ))
                    }
                    Err(SolarisError::UnknownTool(t)) => {
                        Some(json_rpc_error(&id, -32601, &format!("Unknown tool: {t}")))
                    }
                    Err(err) => Some(json_rpc_result(
                        &id,
                        &json!({
                            "content": [{ "type": "text", "text": err.to_string() }],
                            "isError": true
                        }),
                    )),
                }
            }
            "resources/list" => Some(json_rpc_result(
                &id,
                &json!({
                    "resources": [
                        {
                            "uri": "solaris://tlds",
                            "name": "Supported TLDs & Wholesale Pricing",
                            "description": "Compact catalog of supported TLDs with estimated wholesale USD prices and weights.",
                            "mimeType": "application/json"
                        },
                        {
                            "uri": "solaris://languages",
                            "name": "78 World Languages & Dictionary Index",
                            "description": "Compact list of all 78 supported languages with dictionary word counts.",
                            "mimeType": "application/json"
                        }
                    ]
                }),
            )),
            "resources/read" => {
                let uri = req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("uri"))
                    .and_then(Value::as_str)
                    .unwrap_or_default();
                match self.read_resource(uri) {
                    Ok(contents) => Some(json_rpc_result(&id, &json!({ "contents": [contents] }))),
                    Err(err) => Some(json_rpc_error(&id, -32602, &err.to_string())),
                }
            }
            other => {
                if is_notification {
                    None
                } else {
                    Some(json_rpc_error(
                        &id,
                        -32601,
                        &format!("Method not found: {other}"),
                    ))
                }
            }
        }
    }

    pub fn read_resource(&self, uri: &str) -> Result<Value> {
        match uri {
            "solaris://tlds" => {
                let compact: Vec<Value> = supported_tlds()
                    .into_iter()
                    .map(|t| {
                        json!({
                            "ext": t.ext,
                            "cat": t.category,
                            "usd": t.wholesale_usd,
                            "w": t.prestige_weight
                        })
                    })
                    .collect();
                let text = serde_json::to_string(&compact)?;
                Ok(json!({
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }))
            }
            "solaris://languages" => {
                let counts = self.dicts.word_counts();
                let list: Vec<String> = world_languages()
                    .iter()
                    .map(|l| {
                        let n = counts.get(&l.code).copied().unwrap_or(l.roots.len());
                        if l.native_name.eq_ignore_ascii_case(&l.english_name) {
                            format!("{}:{} [{}]", l.code, l.english_name, n)
                        } else {
                            format!("{}:{}/{} [{}]", l.code, l.english_name, l.native_name, n)
                        }
                    })
                    .collect();
                let text = serde_json::to_string(&list)?;
                Ok(json!({
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }))
            }
            other => Err(SolarisError::UnknownResource(other.to_string())),
        }
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Result<Value> {
        match name {
            "check_domains" => self.tool_check_domains(args).await,
            "search_domains" => self.tool_search_domains(args).await,
            "find_similar_words" => self.tool_find_similar_words(args).await,
            "inspect_domain" => self.tool_inspect_domain(args).await,
            "define_word" => self.tool_define_word(args).await,
            "find_domain_hacks" => self.tool_find_domain_hacks(args).await,
            "check_handles" => self.tool_check_handles(args).await,
            "list_tlds" => self.tool_list_tlds(args).await,
            "list_languages" => Ok(self.tool_list_languages(&args)),
            "convert_currency" => self.tool_convert_currency(args).await,
            other => Err(SolarisError::UnknownTool(other.to_string())),
        }
    }

    async fn tool_check_domains(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            domains: Vec<String>,
            #[serde(default)]
            tlds: Vec<String>,
            #[serde(default)]
            currency: Option<String>,
            #[serde(default)]
            available_only: bool,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        if input.domains.is_empty() {
            return Err(SolarisError::InvalidArgument(
                "domains must contain at least one domain or stem".to_string(),
            ));
        }

        let default_tlds: Vec<String> = if input.tlds.is_empty() {
            DEFAULT_TLDS.iter().map(|s| (*s).to_string()).collect()
        } else {
            normalize_tlds(&input.tlds)
        };

        let mut pairs: Vec<(String, String)> = Vec::new();
        let mut seen = HashSet::new();
        for raw in input.domains.iter().take(60) {
            if let Some(tld) = extract_explicit_tld(raw) {
                let stem = sanitize_stem(raw);
                if !stem.is_empty() && seen.insert(format!("{stem}.{tld}")) {
                    pairs.push((stem, tld));
                }
            } else {
                let stem = sanitize_stem(raw);
                if stem.is_empty() {
                    continue;
                }
                for tld in &default_tlds {
                    if seen.insert(format!("{stem}.{tld}")) {
                        pairs.push((stem.clone(), tld.clone()));
                    }
                }
            }
        }
        pairs.truncate(120);

        let outcomes = self.scanner.check_batch(pairs, 10).await;
        let currency = input.currency.as_deref().unwrap_or("USD");
        let checked = outcomes.len();
        let available = outcomes
            .iter()
            .filter(|o| o.status == AvailabilityStatus::Available)
            .count();
        let taken = outcomes
            .iter()
            .filter(|o| o.status == AvailabilityStatus::Taken)
            .count();

        let filtered: Vec<CheckOutcome> = if input.available_only {
            outcomes
                .into_iter()
                .filter(|o| o.status == AvailabilityStatus::Available)
                .take(HARD_MAX_RESULTS)
                .collect()
        } else {
            outcomes.into_iter().take(HARD_MAX_RESULTS).collect()
        };

        let mut rows = Vec::with_capacity(filtered.len());
        for o in filtered {
            let conv = self
                .currency
                .convert(&self.client, o.wholesale_usd, currency)
                .await;
            rows.push(CompactCheckRow {
                domain: o.domain,
                status: o.status,
                source: o.source,
                price: if o.status == AvailabilityStatus::Taken {
                    None
                } else {
                    Some(conv.formatted)
                },
                registrar: o.registrar,
            });
        }

        Ok(json!({
            "checked": checked,
            "available": available,
            "taken": taken,
            "results": rows
        }))
    }

    async fn tool_search_domains(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize, Default)]
        #[serde(default)]
        struct Input {
            query: String,
            tlds: Vec<String>,
            tones: Vec<StyleTone>,
            languages: Vec<String>,
            similarity_axes: Vec<SimilarityAxis>,
            similarity_scope: SimilarityLangScope,
            sound_feel: Option<SoundFeel>,
            definition_filter: Option<DefinitionFilter>,
            rules: PatternRules,
            availability: Option<String>,
            include_taken: bool,
            include_definitions: bool,
            sort_by: Option<String>,
            /// Internal scan pool depth (5-300, or up to 25,000 with `sweep_all: true`).
            limit: Option<usize>,
            /// Sweep 100% of matching dictionary candidates (up to 25,000) via 3-stage `DoH` + RDAP.
            sweep_all: bool,
            /// Confirm 100% of dual-NXDOMAIN survivors via paced RDAP locally (zero extra tokens).
            rdap_confirm_all: bool,
            /// Keep only standalone defined dictionary headwords (filters out grammatical inflections locally).
            headwords_only: bool,
            /// Write 100% of matching results directly to a local `.json`, `.tsv`, or `.csv` file (zero-token full dump).
            export_path: Option<String>,
            /// Include a compact comma-separated string of all available domains in the response.
            compact_list: bool,
            /// Optional candidate cursor offset for paging past 25,000 candidates.
            offset: usize,
            /// Max result rows returned inline in the MCP response (1-50, default 20) to guarantee tight token usage.
            max_results: Option<usize>,
            currency: Option<String>,
        }
        let mut input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;

        if let Some(feel) = input.sound_feel
            && input.rules.sound_feel == SoundFeel::Any
        {
            input.rules.sound_feel = feel;
        }
        if let Some(df) = input.definition_filter
            && input.rules.definition_filter == DefinitionFilter::Any
        {
            input.rules.definition_filter = df;
        }
        let def_filter = input.rules.definition_filter;

        let mut tlds = if input.tlds.is_empty() {
            DEFAULT_TLDS.iter().map(|s| (*s).to_string()).collect()
        } else {
            normalize_tlds(&input.tlds)
        };
        if let Some(explicit) = extract_explicit_tld(&input.query)
            && !tlds.contains(&explicit)
        {
            tlds.insert(0, explicit);
        }

        let prefer_com = tlds
            .iter()
            .any(|t| matches!(t.as_str(), "com" | "net" | "org" | "co"));
        let default_scan = if input.sweep_all {
            25_000
        } else if tlds.len() == 1 && prefer_com {
            160
        } else {
            100
        };
        let max_scan_cap = if input.sweep_all { 25_000 } else { 300 };
        let scan_limit = input.limit.unwrap_or(default_scan).clamp(5, max_scan_cap);
        let max_results = input
            .max_results
            .unwrap_or(DEFAULT_MAX_RESULTS)
            .clamp(1, HARD_MAX_RESULTS);

        let seed_tokens: Vec<String> = input
            .query
            .split([',', ';', '\n'])
            .map(sanitize_stem)
            .filter(|s| s.len() >= 2)
            .take(4)
            .collect();
        let use_similarity = !input.similarity_axes.is_empty() && !seed_tokens.is_empty();
        let use_all_langs = use_similarity && input.similarity_scope == SimilarityLangScope::All;

        let sim_target_langs: Vec<String> = if use_similarity && !use_all_langs {
            if input.languages.is_empty() {
                vec!["en".to_string()]
            } else {
                input.languages.clone()
            }
        } else {
            input.languages.clone()
        };
        let need_multi =
            use_similarity && (use_all_langs || sim_target_langs.iter().any(|c| c != "en"));

        let dicts_for_scan = self.dicts.load_for_scan(&input.languages);
        let similar_matches = if use_similarity {
            let cloud = fetch_multi_seed_similarity_cloud(
                &self.client,
                &self.sim_cache,
                &seed_tokens,
                &input.similarity_axes,
                need_multi,
            )
            .await;
            let raw_matches = if use_all_langs {
                let all_dicts = self.dicts.load_all_languages_core();
                rank_similar_words_multi(
                    &seed_tokens,
                    &input.similarity_axes,
                    &all_dicts,
                    None,
                    Some(&cloud),
                    scan_limit + 80,
                )
            } else {
                let sim_dicts = self.dicts.load_for_scan(&sim_target_langs);
                let allow: HashSet<String> = sim_target_langs.into_iter().collect();
                rank_similar_words_multi(
                    &seed_tokens,
                    &input.similarity_axes,
                    &sim_dicts,
                    Some(&allow),
                    Some(&cloud),
                    scan_limit + 80,
                )
            };
            if input.rules.sound_feel == SoundFeel::Any {
                raw_matches
            } else {
                raw_matches
                    .into_iter()
                    .filter(|m| matches_sound_feel(&m.stem, input.rules.sound_feel))
                    .collect()
            }
        } else {
            Vec::new()
        };

        let all_candidates = generate_candidates(&GenerateParams {
            query: &input.query,
            tones: &input.tones,
            languages: &input.languages,
            rules: &input.rules,
            limit: scan_limit.saturating_add(input.offset),
            prefer_com_available: prefer_com,
            dictionaries: &dicts_for_scan,
            dict_store: &self.dicts,
            similar_matches: &similar_matches,
        });
        let total_pool = all_candidates.len();
        let candidates: Vec<_> = all_candidates
            .into_iter()
            .skip(input.offset)
            .take(scan_limit)
            .collect();
        let exhausted = input.offset + candidates.len() >= total_pool;

        let mut jobs: Vec<SearchJobMeta> = Vec::new();
        let mut job_seen = HashSet::new();

        if !input.rules.single_word_only && !input.query.contains(',') {
            for hack in find_domain_hacks(&input.query) {
                if job_seen.insert(hack.domain.clone()) {
                    jobs.push(SearchJobMeta {
                        stem: hack.stem,
                        tld: hack.tld,
                        score: 88,
                        reasons: vec![ReasonCode::DomainHack, ReasonCode::SingleWord],
                        is_exact: false,
                        language: None,
                    });
                }
            }
        }

        for (idx, cand) in candidates.iter().enumerate() {
            let cand_tlds: Vec<&String> = if cand.is_exact {
                tlds.iter().collect()
            } else if tlds.len() <= 6 && tlds.len() > 1 {
                vec![&tlds[idx % tlds.len()], &tlds[(idx + 1) % tlds.len()]]
            } else {
                vec![&tlds[idx % tlds.len()]]
            };
            for tld in cand_tlds {
                let domain = format!("{}.{tld}", cand.stem);
                if job_seen.insert(domain) {
                    let (score, reasons) = score_candidate(cand, tld, &input.query);
                    jobs.push(SearchJobMeta {
                        stem: cand.stem.clone(),
                        tld: tld.clone(),
                        score,
                        reasons,
                        is_exact: cand.is_exact,
                        language: cand.language.clone(),
                    });
                }
            }
        }

        let pairs: Vec<(String, String)> = jobs
            .iter()
            .map(|j| (j.stem.clone(), j.tld.clone()))
            .collect();
        let confirm_all = input.rdap_confirm_all || input.export_path.is_some();
        let outcomes = if input.sweep_all || pairs.len() > 120 {
            let cap = if confirm_all {
                0
            } else {
                (max_results * 2).max(40)
            };
            self.scanner.check_batch_sweep(pairs, cap).await
        } else {
            self.scanner.check_batch(pairs, 10).await
        };
        let currency = input.currency.as_deref().unwrap_or("USD");

        let mut combined: Vec<RankedRowInternal> = Vec::with_capacity(outcomes.len());
        for (meta, outcome) in jobs.into_iter().zip(outcomes) {
            combined.push(RankedRowInternal {
                domain: outcome.domain,
                stem: meta.stem,
                status: outcome.status,
                source: outcome.source,
                score: meta.score,
                reasons: meta.reasons,
                is_exact: meta.is_exact,
                language: meta.language,
                registrar: outcome.registrar,
                wholesale_usd: outcome.wholesale_usd,
            });
        }

        let total_checked = combined.len();
        let total_available = combined
            .iter()
            .filter(|r| r.status == AvailabilityStatus::Available)
            .count();
        let total_taken = combined
            .iter()
            .filter(|r| r.status == AvailabilityStatus::Taken)
            .count();

        let sort_mode = input.sort_by.as_deref().unwrap_or("best");
        combined.sort_by(|a, b| match sort_mode {
            "shortest" => a
                .stem
                .len()
                .cmp(&b.stem.len())
                .then_with(|| b.score.cmp(&a.score)),
            "price" => a
                .wholesale_usd
                .total_cmp(&b.wholesale_usd)
                .then_with(|| b.score.cmp(&a.score)),
            _ => {
                let sw = |s: AvailabilityStatus| match s {
                    AvailabilityStatus::Available => 3,
                    AvailabilityStatus::Taken => 1,
                    AvailabilityStatus::Unknown => 0,
                };
                sw(b.status)
                    .cmp(&sw(a.status))
                    .then_with(|| b.is_exact.cmp(&a.is_exact))
                    .then_with(|| b.score.cmp(&a.score))
            }
        });

        // Token-efficient projection: by default return exact matches + available hits;
        // only include taken rows when explicitly requested (`availability: "taken"` or `include_taken: true`).
        let avail_filter = input.availability.as_deref().unwrap_or("all");
        let all_matching: Vec<RankedRowInternal> = combined
            .into_iter()
            .filter(|r| match avail_filter {
                "available" => r.status == AvailabilityStatus::Available,
                "taken" => r.status == AvailabilityStatus::Taken,
                _ => input.include_taken || r.status == AvailabilityStatus::Available || r.is_exact,
            })
            .collect();

        let rdap_confirmed_avail = all_matching
            .iter()
            .filter(|r| r.status == AvailabilityStatus::Available && r.source == "rdap")
            .count();

        let all_avail_compact: Option<String> = if input.compact_list {
            let list: Vec<&str> = all_matching
                .iter()
                .filter(|r| r.status == AvailabilityStatus::Available)
                .map(|r| r.domain.as_str())
                .collect();
            Some(list.join(","))
        } else {
            None
        };

        // Determine which rows need local definition lookup:
        // - If `definition_filter != Any`, `headwords_only`, or `export_path` is set, enrich ALL
        //   matching rows locally in Rust via the 50-title MediaWiki batch API (zero rate limits,
        //   zero LLM tokens spent during enrichment!).
        // - Otherwise only enrich the top `max_results` rows returned inline.
        let enrich_all = def_filter != DefinitionFilter::Any
            || input.headwords_only
            || input.export_path.is_some();
        let need_defs = input.include_definitions
            || input.headwords_only
            || def_filter != DefinitionFilter::Any;
        let working_rows: Vec<RankedRowInternal> = if enrich_all {
            all_matching
        } else {
            all_matching.into_iter().take(max_results).collect()
        };

        let defs: Vec<Option<String>> = if need_defs && !working_rows.is_empty() {
            if working_rows.len() > 25 {
                let stems: Vec<String> = working_rows.iter().map(|r| r.stem.clone()).collect();
                let batch_map =
                    batch_lookup_definitions(&self.client, &stems, &input.languages).await;
                working_rows
                    .iter()
                    .map(|r| batch_map.get(&r.stem).cloned().flatten())
                    .collect()
            } else {
                let langs_shared = input.languages.clone();
                let mut indexed: Vec<(usize, Option<String>)> =
                    stream::iter(working_rows.iter().enumerate())
                        .map(|(idx, row)| {
                            let mut pref = Vec::new();
                            if let Some(l) = &row.language {
                                pref.push(l.clone());
                            }
                            for l in &langs_shared {
                                if !pref.contains(l) {
                                    pref.push(l.clone());
                                }
                            }
                            let client = self.client.clone();
                            let cache = self.def_cache.clone();
                            let stem = row.stem.clone();
                            async move {
                                let d = lookup_word_definition(&client, &cache, &stem, &pref)
                                    .await
                                    .and_then(|w| summarize_def(&w));
                                (idx, d)
                            }
                        })
                        .buffer_unordered(12)
                        .collect()
                        .await;
                indexed.sort_by_key(|(idx, _)| *idx);
                indexed.into_iter().map(|(_, d)| d).collect()
            }
        } else {
            vec![None; working_rows.len()]
        };

        let mut full_rows: Vec<CompactDomainRow> = Vec::with_capacity(working_rows.len());
        for (row, def) in working_rows.into_iter().zip(defs) {
            match def_filter {
                DefinitionFilter::Defined if def.is_none() => continue,
                DefinitionFilter::Undefined if def.is_some() => continue,
                _ => {}
            }
            if input.headwords_only {
                let Some(ref d) = def else {
                    continue;
                };
                if is_inflection_definition(d) {
                    continue;
                }
            }
            let price = if row.status == AvailabilityStatus::Taken {
                None
            } else {
                Some(
                    self.currency
                        .convert(&self.client, row.wholesale_usd, currency)
                        .await
                        .formatted,
                )
            };
            full_rows.push(CompactDomainRow {
                domain: row.domain,
                status: row.status,
                score: row.score,
                price,
                lang: row.language,
                reasons: row.reasons,
                def,
                registrar: if row.status == AvailabilityStatus::Taken {
                    row.registrar
                } else {
                    None
                },
                exact: if row.is_exact { Some(true) } else { None },
                source: row.source,
            });
        }

        let mut exported_count: Option<usize> = None;
        let mut exported_file: Option<String> = None;
        if let Some(ref raw_path) = input.export_path
            && !raw_path.trim().is_empty()
        {
            let path = PathBuf::from(raw_path.trim());
            if let Some(parent) = path.parent()
                && !parent.as_os_str().is_empty()
            {
                let _ = tokio::fs::create_dir_all(parent).await;
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("json")
                .to_ascii_lowercase();
            let payload = match ext.as_str() {
                "tsv" => {
                    let mut out = String::from("domain\tstatus\tsource\tscore\tprice\tlang\tdef\n");
                    for r in &full_rows {
                        let clean_def = r
                            .def
                            .as_deref()
                            .unwrap_or("")
                            .replace(['\t', '\n', '\r'], " ");
                        let _ = writeln!(
                            out,
                            "{}\t{:?}\t{}\t{}\t{}\t{}\t{}",
                            r.domain,
                            r.status,
                            r.source,
                            r.score,
                            r.price.as_deref().unwrap_or(""),
                            r.lang.as_deref().unwrap_or(""),
                            clean_def
                        );
                    }
                    out
                }
                "csv" => {
                    let mut out = String::from("domain,status,source,score,price,lang,def\n");
                    for r in &full_rows {
                        let clean_def = r
                            .def
                            .as_deref()
                            .unwrap_or("")
                            .replace('"', "\"\"")
                            .replace(['\n', '\r'], " ");
                        let _ = writeln!(
                            out,
                            "{},{:?},{},{},{},{},\"{}\"",
                            r.domain,
                            r.status,
                            r.source,
                            r.score,
                            r.price.as_deref().unwrap_or(""),
                            r.lang.as_deref().unwrap_or(""),
                            clean_def
                        );
                    }
                    out
                }
                _ => serde_json::to_string_pretty(&full_rows).unwrap_or_else(|_| "[]".to_string()),
            };
            tokio::fs::write(&path, payload).await?;
            exported_count = Some(full_rows.len());
            exported_file = Some(path.display().to_string());
        }

        let headwords_total = if input.headwords_only {
            Some(full_rows.len())
        } else {
            None
        };
        let results: Vec<CompactDomainRow> = full_rows.into_iter().take(max_results).collect();

        let mut resp = serde_json::Map::new();
        resp.insert("checked".to_string(), json!(total_checked));
        resp.insert("available".to_string(), json!(total_available));
        resp.insert("rdap_confirmed".to_string(), json!(rdap_confirmed_avail));
        resp.insert("taken".to_string(), json!(total_taken));
        if let Some(hw) = headwords_total {
            resp.insert("headwords".to_string(), json!(hw));
        }
        resp.insert("returned".to_string(), json!(results.len()));
        resp.insert("exhausted".to_string(), json!(exhausted));
        if let Some(exp_n) = exported_count {
            resp.insert("exported".to_string(), json!(exp_n));
        }
        if let Some(exp_p) = exported_file {
            resp.insert("export_path".to_string(), json!(exp_p));
        }
        if let Some(list) = all_avail_compact {
            resp.insert("all_available".to_string(), json!(list));
        }
        resp.insert("results".to_string(), json!(results));
        Ok(Value::Object(resp))
    }

    async fn tool_find_similar_words(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize, Default)]
        #[serde(default)]
        struct Input {
            seed: String,
            seeds: Vec<String>,
            axes: Vec<SimilarityAxis>,
            scope: SimilarityLangScope,
            languages: Vec<String>,
            sound_feel: SoundFeel,
            definition_filter: DefinitionFilter,
            limit: Option<usize>,
            max_results: Option<usize>,
            check_availability: bool,
            available_only: bool,
            include_definitions: bool,
            tlds: Vec<String>,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;

        let mut seed_list: Vec<String> = Vec::new();
        for s in &input.seeds {
            let st = sanitize_stem(s);
            if st.len() >= 2 && !seed_list.contains(&st) {
                seed_list.push(st);
            }
        }
        for part in input.seed.split([',', ';', '\n']) {
            let st = sanitize_stem(part);
            if st.len() >= 2 && !seed_list.contains(&st) {
                seed_list.push(st);
            }
        }
        seed_list.truncate(4);
        if seed_list.is_empty() {
            return Err(SolarisError::InvalidArgument(
                "provide at least one seed word (2+ letters) in `seed` or `seeds`".to_string(),
            ));
        }

        let axes = if input.axes.is_empty() {
            vec![
                SimilarityAxis::Look,
                SimilarityAxis::Sound,
                SimilarityAxis::Meaning,
            ]
        } else {
            input.axes
        };
        let pool_limit = input.limit.unwrap_or(140).clamp(10, 260);
        let max_results = input
            .max_results
            .unwrap_or(DEFAULT_MAX_RESULTS)
            .clamp(1, HARD_MAX_RESULTS);
        let use_all = input.scope == SimilarityLangScope::All;
        let target_langs: Vec<String> = if use_all {
            Vec::new()
        } else if input.languages.is_empty() {
            vec!["en".to_string()]
        } else {
            input.languages.clone()
        };
        let need_multi = use_all || target_langs.iter().any(|c| c != "en");

        let cloud = fetch_multi_seed_similarity_cloud(
            &self.client,
            &self.sim_cache,
            &seed_list,
            &axes,
            need_multi,
        )
        .await;

        let mut matches = if use_all {
            let all_dicts = self.dicts.load_all_languages_core();
            rank_similar_words_multi(
                &seed_list,
                &axes,
                &all_dicts,
                None,
                Some(&cloud),
                pool_limit,
            )
        } else {
            let dicts = self.dicts.load_for_scan(&target_langs);
            let allow: HashSet<String> = target_langs.iter().cloned().collect();
            rank_similar_words_multi(
                &seed_list,
                &axes,
                &dicts,
                Some(&allow),
                Some(&cloud),
                pool_limit,
            )
        };

        if input.sound_feel != SoundFeel::Any {
            matches.retain(|m| matches_sound_feel(&m.stem, input.sound_feel));
        }

        let tlds = if input.tlds.is_empty() {
            vec!["com".to_string()]
        } else {
            normalize_tlds(&input.tlds)
        };

        // Optional live availability check across deep match pool
        let avail_map: std::collections::HashMap<String, CheckOutcome> = if input.check_availability
        {
            let pairs: Vec<(String, String)> = matches
                .iter()
                .take(pool_limit.min(140))
                .enumerate()
                .map(|(i, m)| (m.stem.clone(), tlds[i % tlds.len()].clone()))
                .collect();
            let outcomes = self.scanner.check_batch(pairs, 10).await;
            outcomes.into_iter().map(|o| (o.stem.clone(), o)).collect()
        } else {
            std::collections::HashMap::new()
        };

        let checked_count = avail_map.len();
        let available_count = avail_map
            .values()
            .filter(|o| o.status == AvailabilityStatus::Available)
            .count();

        let need_sim_defs =
            input.include_definitions || input.definition_filter != DefinitionFilter::Any;
        let candidates_for_defs: Vec<_> = matches
            .into_iter()
            .filter(|m| {
                if !input.check_availability || !input.available_only {
                    return true;
                }
                avail_map
                    .get(&m.stem)
                    .is_some_and(|o| o.status == AvailabilityStatus::Available)
            })
            .take(if input.definition_filter == DefinitionFilter::Any {
                max_results
            } else {
                pool_limit.min(120)
            })
            .collect();

        let defs: Vec<Option<String>> = if need_sim_defs && !candidates_for_defs.is_empty() {
            if candidates_for_defs.len() > 25 {
                let stems: Vec<String> =
                    candidates_for_defs.iter().map(|m| m.stem.clone()).collect();
                let batch_map =
                    batch_lookup_definitions(&self.client, &stems, &input.languages).await;
                candidates_for_defs
                    .iter()
                    .map(|m| batch_map.get(&m.stem).cloned().flatten())
                    .collect()
            } else {
                let futs = candidates_for_defs.iter().map(|m| {
                    let mut pref = Vec::new();
                    if let Some(l) = &m.language {
                        pref.push(l.clone());
                    }
                    let client = self.client.clone();
                    let cache = self.def_cache.clone();
                    let stem = m.stem.clone();
                    async move {
                        lookup_word_definition(&client, &cache, &stem, &pref)
                            .await
                            .and_then(|d| summarize_def(&d))
                    }
                });
                join_all(futs).await
            }
        } else {
            vec![None; candidates_for_defs.len()]
        };

        let rows: Vec<CompactSimilarRow> = candidates_for_defs
            .into_iter()
            .zip(defs)
            .filter(|(_, def)| match input.definition_filter {
                DefinitionFilter::Defined => def.is_some(),
                DefinitionFilter::Undefined => def.is_none(),
                DefinitionFilter::Any => true,
            })
            .take(max_results)
            .map(|(m, def)| {
                let chk = avail_map.get(&m.stem);
                CompactSimilarRow {
                    stem: m.stem,
                    score: m.composite_score,
                    axes: m.matched_axes,
                    lang: m.language,
                    domain: chk.map(|c| c.domain.clone()),
                    status: chk.map(|c| c.status),
                    def,
                }
            })
            .collect();

        Ok(json!({
            "seeds": seed_list,
            "checked": checked_count,
            "available": available_count,
            "returned": rows.len(),
            "matches": rows
        }))
    }

    async fn tool_inspect_domain(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            domain: String,
            #[serde(default)]
            preferred_languages: Vec<String>,
            #[serde(default)]
            currency: Option<String>,
            #[serde(default)]
            force_fresh: bool,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let tld = extract_explicit_tld(&input.domain).ok_or_else(|| {
            SolarisError::InvalidArgument(
                "domain must include an extension, e.g. euphoria.com".to_string(),
            )
        })?;
        let stem = sanitize_stem(&input.domain);
        let currency = input.currency.as_deref().unwrap_or("USD");

        let (outcome, definition) = tokio::join!(
            self.scanner.inspect_deep(&stem, &tld, input.force_fresh),
            lookup_word_definition(
                &self.client,
                &self.def_cache,
                &stem,
                &input.preferred_languages
            )
        );
        let price = self
            .currency
            .convert(&self.client, outcome.wholesale_usd, currency)
            .await;
        let hacks: Vec<String> = find_domain_hacks(&stem)
            .into_iter()
            .map(|h| h.domain)
            .collect();

        let compact_def = definition.map(|d| compact_definition(&d, 2));

        Ok(json!({
            "domain": outcome.domain,
            "status": outcome.status,
            "source": outcome.source,
            "price": price.formatted,
            "registrar": outcome.registrar,
            "created": outcome.created_at,
            "expires": outcome.expires_at,
            "ns": outcome.nameservers.into_iter().take(4).collect::<Vec<_>>(),
            "a": outcome.a_records.into_iter().take(4).collect::<Vec<_>>(),
            "mx": outcome.mx_records.into_iter().take(3).collect::<Vec<_>>(),
            "txt": outcome.txt_records.into_iter().take(2).map(|t| truncate_chars(&t, 120)).collect::<Vec<_>>(),
            "definition": compact_def,
            "hacks": hacks
        }))
    }

    async fn tool_define_word(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            word: String,
            #[serde(default)]
            preferred_languages: Vec<String>,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let stem = sanitize_stem(&input.word);
        if stem.len() < 2 {
            return Err(SolarisError::InvalidArgument(
                "word must be at least 2 letters".to_string(),
            ));
        }
        let def = lookup_word_definition(
            &self.client,
            &self.def_cache,
            &stem,
            &input.preferred_languages,
        )
        .await;
        Ok(json!({
            "word": stem,
            "found": def.is_some(),
            "definition": def.map(|d| compact_definition(&d, 3))
        }))
    }

    async fn tool_find_domain_hacks(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            word: String,
            #[serde(default)]
            check_availability: bool,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let hacks = find_domain_hacks(&input.word);
        let checks = if input.check_availability && !hacks.is_empty() {
            let pairs = hacks
                .iter()
                .map(|h| (h.stem.clone(), h.tld.clone()))
                .collect();
            let res = self.scanner.check_batch(pairs, 6).await;
            Some(
                res.into_iter()
                    .map(|o| json!({ "domain": o.domain, "status": o.status }))
                    .collect::<Vec<_>>(),
            )
        } else {
            None
        };
        Ok(json!({
            "word": sanitize_stem(&input.word),
            "hacks": hacks.into_iter().map(|h| h.domain).collect::<Vec<_>>(),
            "checks": checks
        }))
    }

    async fn tool_check_handles(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            stem: String,
            #[serde(default)]
            probe: bool,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let stem = sanitize_stem(&input.stem);
        if stem.is_empty() {
            return Err(SolarisError::InvalidArgument(
                "stem must not be empty".to_string(),
            ));
        }
        let handles = check_handles(&self.client, &stem, input.probe).await;
        Ok(json!({
            "stem": stem,
            "handles": handles
        }))
    }

    async fn tool_list_tlds(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize, Default)]
        #[serde(default)]
        struct Input {
            category: Option<String>,
            currency: Option<String>,
            verbose: bool,
        }
        let input: Input = serde_json::from_value(args).unwrap_or_default();
        let currency = input.currency.as_deref().unwrap_or("USD");
        let cat_filter = input.category.as_deref().map(str::to_ascii_lowercase);

        let mut list = Vec::new();
        for t in supported_tlds() {
            let cat_str = serde_json::to_value(t.category)
                .ok()
                .and_then(|v| v.as_str().map(str::to_string))
                .unwrap_or_default();
            if let Some(ref want) = cat_filter
                && &cat_str != want
            {
                continue;
            }
            let conv = self
                .currency
                .convert(&self.client, t.wholesale_usd, currency)
                .await;
            if input.verbose {
                list.push(json!({
                    "ext": t.ext,
                    "cat": cat_str,
                    "price": conv.formatted,
                    "weight": t.prestige_weight,
                    "rdap": t.rdap_base,
                    "whois": t.whois_host
                }));
            } else {
                list.push(json!({
                    "ext": t.ext,
                    "cat": cat_str,
                    "price": conv.formatted
                }));
            }
        }
        Ok(json!({
            "currency": currency.to_ascii_uppercase(),
            "count": list.len(),
            "tlds": list
        }))
    }

    fn tool_list_languages(&self, args: &Value) -> Value {
        let search = args
            .get("search")
            .and_then(Value::as_str)
            .map(|s| s.trim().to_ascii_lowercase())
            .unwrap_or_default();
        let counts = self.dicts.word_counts();
        let languages: Vec<String> = world_languages()
            .iter()
            .filter(|l| {
                search.is_empty()
                    || l.code.contains(&search)
                    || l.english_name.to_ascii_lowercase().contains(&search)
                    || l.native_name.to_ascii_lowercase().contains(&search)
                    || l.keywords.to_ascii_lowercase().contains(&search)
            })
            .map(|l| {
                let n = counts.get(&l.code).copied().unwrap_or(l.roots.len());
                if l.native_name.eq_ignore_ascii_case(&l.english_name) {
                    format!("{}:{} [{}]", l.code, l.english_name, n)
                } else {
                    format!("{}:{}/{} [{}]", l.code, l.english_name, l.native_name, n)
                }
            })
            .collect();
        json!({
            "count": languages.len(),
            "dicts_on_disk": self.dicts.dicts_dir().is_some(),
            "languages": languages
        })
    }

    async fn tool_convert_currency(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            usd_amount: f64,
            currency: String,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let converted = self
            .currency
            .convert(&self.client, input.usd_amount, &input.currency)
            .await;
        Ok(serde_json::to_value(converted)?)
    }
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max_chars.saturating_sub(1)).collect();
    out.push('…');
    out
}

fn summarize_def(def: &WordDefinition) -> Option<String> {
    let first = def.senses.first()?;
    let pos = if first.part_of_speech.is_empty() {
        String::new()
    } else {
        format!("({}) ", first.part_of_speech)
    };
    Some(truncate_chars(&format!("{pos}{}", first.definition), 115))
}

fn compact_definition(def: &WordDefinition, max_senses: usize) -> Value {
    let senses: Vec<String> = def
        .senses
        .iter()
        .take(max_senses)
        .map(|s| {
            let pos = if s.part_of_speech.is_empty() {
                String::new()
            } else {
                format!("({}) ", s.part_of_speech)
            };
            truncate_chars(&format!("{pos}{}", s.definition), 140)
        })
        .collect();
    let mut obj = serde_json::Map::new();
    obj.insert("lang".to_string(), json!(def.language));
    if let Some(ph) = &def.phonetic {
        obj.insert("phonetic".to_string(), json!(ph));
    }
    obj.insert("senses".to_string(), json!(senses));
    if !def.synonyms.is_empty() {
        obj.insert(
            "synonyms".to_string(),
            json!(def.synonyms.iter().take(5).collect::<Vec<_>>()),
        );
    }
    Value::Object(obj)
}

fn normalize_tlds(raw: &[String]) -> Vec<String> {
    let mut out = Vec::with_capacity(raw.len());
    for t in raw {
        let clean = t.trim().to_ascii_lowercase();
        let clean = clean.strip_prefix('.').unwrap_or(&clean);
        if !clean.is_empty()
            && clean.bytes().all(|b| b.is_ascii_lowercase())
            && !out.iter().any(|x| x == clean)
        {
            out.push(clean.to_string());
        }
    }
    out
}

struct SearchJobMeta {
    stem: String,
    tld: String,
    score: u32,
    reasons: Vec<ReasonCode>,
    is_exact: bool,
    language: Option<String>,
}

struct RankedRowInternal {
    domain: String,
    stem: String,
    status: AvailabilityStatus,
    source: String,
    score: u32,
    reasons: Vec<ReasonCode>,
    is_exact: bool,
    language: Option<String>,
    registrar: Option<String>,
    wholesale_usd: f64,
}

#[derive(Serialize)]
struct CompactCheckRow {
    domain: String,
    status: AvailabilityStatus,
    source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    price: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    registrar: Option<String>,
}

#[derive(Serialize)]
struct CompactDomainRow {
    domain: String,
    status: AvailabilityStatus,
    score: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    price: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lang: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    reasons: Vec<ReasonCode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    def: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    registrar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    exact: Option<bool>,
    source: String,
}

#[derive(Serialize)]
struct CompactSimilarRow {
    stem: String,
    score: u32,
    axes: Vec<SimilarityAxis>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lang: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    domain: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    status: Option<AvailabilityStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    def: Option<String>,
}

#[derive(Debug, Deserialize)]
struct JsonRpcRequest {
    #[allow(dead_code)]
    jsonrpc: Option<String>,
    id: Option<Value>,
    method: String,
    params: Option<Value>,
}

fn json_rpc_result(id: &Value, result: &Value) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result
    })
}

fn json_rpc_error(id: &Value, code: i32, message: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {
            "code": code,
            "message": message
        }
    })
}

/// Complete, token-lean JSON Schema catalog for all 10 Solaris MCP tools.
#[must_use]
pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "check_domains",
            "description": "Check live availability (DoH+RDAP+WHOIS) for exact domains or stems across TLDs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "domains": { "type": "array", "items": { "type": "string" } },
                    "tlds": { "type": "array", "items": { "type": "string" } },
                    "currency": { "type": "string" },
                    "available_only": { "type": "boolean" }
                },
                "required": ["domains"]
            }
        }),
        json!({
            "name": "search_domains",
            "description": "Full domain discovery & live availability scan. Supports empty queries, pattern/position/CVCV rules, word_origin, sound_feel (grounded/crisp/flowing), 78 languages, multi-seed Look/Sound/Meaning similarity, and optional inline definitions. Returns compact top max_results (default 20, max 50) while scanning up to 300 candidates internally.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Optional seed(s), comma-separated for multi-seed similarity, or empty." },
                    "tlds": { "type": "array", "items": { "type": "string" } },
                    "tones": { "type": "array", "items": { "type": "string", "enum": ["solar", "minimal", "tech", "nature", "craft", "playful"] } },
                    "languages": { "type": "array", "items": { "type": "string" } },
                    "similarity_axes": { "type": "array", "items": { "type": "string", "enum": ["look", "sound", "meaning"] } },
                    "similarity_scope": { "type": "string", "enum": ["all", "selected"] },
                    "sound_feel": { "type": "string", "enum": ["any", "grounded", "crisp", "flowing"], "description": "'grounded' avoids airy/fairy endings and keeps weighty classic sounds." },
                    "definition_filter": { "type": "string", "enum": ["any", "defined", "undefined"], "description": "'defined' keeps only words with a live dictionary definition; 'undefined' keeps only words without one." },
                    "rules": {
                        "type": "object",
                        "properties": {
                            "contains": { "type": "array", "items": { "type": "string" } },
                            "excludes": { "type": "array", "items": { "type": "string" } },
                            "starts_with": { "type": "string" },
                            "ends_with": { "type": "string" },
                            "positions": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {
                                        "index": { "type": "integer" },
                                        "value": { "type": "string" }
                                    },
                                    "required": ["index", "value"]
                                }
                            },
                            "min_length": { "type": "integer" },
                            "max_length": { "type": "integer" },
                            "single_word_only": { "type": "boolean" },
                            "real_words_only": { "type": "boolean" },
                            "word_origin": { "type": "string", "enum": ["any", "dictionary", "invented"] },
                            "sound_feel": { "type": "string", "enum": ["any", "grounded", "crisp", "flowing"] },
                            "definition_filter": { "type": "string", "enum": ["any", "defined", "undefined"] },
                            "letters_only": { "type": "boolean" },
                            "pronounceable_only": { "type": "boolean" },
                            "wildcard": { "type": "string" }
                        }
                    },
                    "availability": { "type": "string", "enum": ["all", "available", "taken"] },
                    "include_taken": { "type": "boolean" },
                    "include_definitions": { "type": "boolean" },
                    "sort_by": { "type": "string", "enum": ["best", "shortest", "price"] },
                    "limit": { "type": "integer", "description": "Internal scan depth (5-300, or up to 25000 with sweep_all)." },
                    "sweep_all": { "type": "boolean", "description": "Sweep 100% of matching dictionary candidates via 3-stage DoH + RDAP." },
                    "rdap_confirm_all": { "type": "boolean", "description": "Confirm 100% of dual-NXDOMAIN survivors via paced RDAP locally (zero extra tokens)." },
                    "headwords_only": { "type": "boolean", "description": "Enrich and filter locally to keep only standalone defined dictionary headwords (skips inflections)." },
                    "export_path": { "type": "string", "description": "Write 100% of matching results directly to a local .json, .tsv, or .csv file while returning only a tiny summary." },
                    "compact_list": { "type": "boolean", "description": "Return a bare comma-separated all_available string of every open domain found." },
                    "offset": { "type": "integer", "description": "Optional cursor offset into candidate pool." },
                    "max_results": { "type": "integer", "description": "Max returned inline rows (1-50, default 20)." },
                    "currency": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "find_similar_words",
            "description": "Find words similar to one or more seeds by look, sound, meaning, or any mix across all 78 languages or selected languages, with optional sound_feel, live availability check, and inline definitions.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "seed": { "type": "string", "description": "Single seed or comma-separated seeds (e.g. 'claude, euphoria, ecstasy')." },
                    "seeds": { "type": "array", "items": { "type": "string" } },
                    "axes": { "type": "array", "items": { "type": "string", "enum": ["look", "sound", "meaning"] } },
                    "scope": { "type": "string", "enum": ["all", "selected"] },
                    "languages": { "type": "array", "items": { "type": "string" } },
                    "sound_feel": { "type": "string", "enum": ["any", "grounded", "crisp", "flowing"] },
                    "definition_filter": { "type": "string", "enum": ["any", "defined", "undefined"] },
                    "limit": { "type": "integer", "description": "Internal search depth (10-260)." },
                    "max_results": { "type": "integer", "description": "Max returned rows (1-50, default 20)." },
                    "check_availability": { "type": "boolean" },
                    "available_only": { "type": "boolean" },
                    "include_definitions": { "type": "boolean" },
                    "tlds": { "type": "array", "items": { "type": "string" } }
                }
            }
        }),
        json!({
            "name": "inspect_domain",
            "description": "Deep inspection: live RDAP/WHOIS metadata, NS/A/MX/TXT records, pricing, domain hacks, and dictionary definition.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "domain": { "type": "string" },
                    "preferred_languages": { "type": "array", "items": { "type": "string" } },
                    "currency": { "type": "string" },
                    "force_fresh": { "type": "boolean" }
                },
                "required": ["domain"]
            }
        }),
        json!({
            "name": "define_word",
            "description": "Live dictionary definition, phonetic pronunciation, and synonyms from Free Dictionary + multilingual Wiktionary.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "word": { "type": "string" },
                    "preferred_languages": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["word"]
            }
        }),
        json!({
            "name": "find_domain_hacks",
            "description": "Detect domain hacks (e.g. 'studio' -> 'stud.io'), optionally checking live availability.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "word": { "type": "string" },
                    "check_availability": { "type": "boolean" }
                },
                "required": ["word"]
            }
        }),
        json!({
            "name": "check_handles",
            "description": "Return matching @stem URLs across GitHub, npm, crates.io, PyPI, X, Instagram, YouTube, Reddit, optionally probing availability.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "stem": { "type": "string" },
                    "probe": { "type": "boolean" }
                },
                "required": ["stem"]
            }
        }),
        json!({
            "name": "list_tlds",
            "description": "List supported TLDs with category and estimated wholesale price.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "category": { "type": "string", "enum": ["popular", "tech", "creative", "country", "short"] },
                    "currency": { "type": "string" },
                    "verbose": { "type": "boolean" }
                }
            }
        }),
        json!({
            "name": "list_languages",
            "description": "List all 78 supported world languages in compact format with local dictionary word counts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "search": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "convert_currency",
            "description": "Convert a USD price to any of 160+ ISO 4217 currencies via live exchange rates.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "usd_amount": { "type": "number" },
                    "currency": { "type": "string" }
                },
                "required": ["usd_amount", "currency"]
            }
        }),
    ]
}
