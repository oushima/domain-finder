use std::collections::HashSet;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::currency::CurrencyConverter;
use crate::definitions::{DefinitionCache, lookup_word_definition};
use crate::dictionaries::DictionaryStore;
use crate::error::{Result, SolarisError};
use crate::handles::check_handles;
use crate::languages::world_languages;
use crate::patterns::{PatternRules, extract_explicit_tld, sanitize_stem};
use crate::scanner::{AvailabilityStatus, CheckOutcome, DomainScanner};
use crate::similarity::{
    SimilarityAxis, SimilarityCloudCache, SimilarityLangScope, fetch_remote_similarity_cloud,
    rank_similar_words,
};
use crate::suggest::{
    GenerateParams, ReasonCode, RelationKind, StyleTone, find_domain_hacks, generate_candidates,
    score_candidate,
};
use crate::tlds::{DEFAULT_TLDS, supported_tlds};

pub const SERVER_NAME: &str = "solaris-mcp";
pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const PROTOCOL_VERSION: &str = "2024-11-05";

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
                "{SERVER_NAME}/{SERVER_VERSION} (+https://github.com/oushima/domain-finder)"
            ))
            .pool_max_idle_per_host(6)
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
                        "instructions": "Solaris Domain Finder MCP server. Check live domain availability (RDAP + TCP WHOIS + DoH), filter with letter/position/wildcard rules, discover similar looking/sounding/meaning words across 78 languages, inspect DNS/RDAP records, look up dictionary definitions, find domain hacks, check social/developer handles, and convert wholesale pricing to 160+ currencies."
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
                        let text = serde_json::to_string_pretty(&value)
                            .unwrap_or_else(|_| value.to_string());
                        Some(json_rpc_result(
                            &id,
                            &json!({
                                "content": [{ "type": "text", "text": text }],
                                "structuredContent": value,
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
                            "description": "Catalog of supported domain extensions with estimated wholesale/renewal USD prices, prestige weights, RDAP endpoints, and WHOIS hosts.",
                            "mimeType": "application/json"
                        },
                        {
                            "uri": "solaris://languages",
                            "name": "78 World Languages & Dictionary Index",
                            "description": "Catalog of all 78 supported world languages with ISO codes, English/native names, and local dictionary word counts.",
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
                let text = serde_json::to_string_pretty(&supported_tlds())?;
                Ok(json!({
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }))
            }
            "solaris://languages" => {
                let counts = self.dicts.word_counts();
                let list: Vec<Value> = world_languages()
                    .iter()
                    .map(|l| {
                        json!({
                            "code": l.code,
                            "english_name": l.english_name,
                            "native_name": l.native_name,
                            "flag": l.flag,
                            "dictionary_words": counts.get(&l.code).copied().unwrap_or(l.roots.len())
                        })
                    })
                    .collect();
                let text = serde_json::to_string_pretty(&list)?;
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
        let results = self.attach_prices(outcomes, currency).await;
        let available = results
            .iter()
            .filter(|r| r.get("status").and_then(Value::as_str) == Some("available"))
            .count();
        let taken = results
            .iter()
            .filter(|r| r.get("status").and_then(Value::as_str) == Some("taken"))
            .count();

        Ok(json!({
            "checked": results.len(),
            "available": available,
            "taken": taken,
            "currency": currency.to_ascii_uppercase(),
            "results": results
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
            rules: PatternRules,
            availability: Option<String>,
            sort_by: Option<String>,
            limit: Option<usize>,
            currency: Option<String>,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;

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

        let limit = input.limit.unwrap_or(60).clamp(5, 160);
        let prefer_com = tlds
            .iter()
            .any(|t| matches!(t.as_str(), "com" | "net" | "org" | "co"));
        let primary_seed = if !input.query.contains(',') && !input.query.contains('\n') {
            sanitize_stem(&input.query)
        } else {
            String::new()
        };
        let use_similarity = !input.similarity_axes.is_empty() && primary_seed.len() >= 2;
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
            let cloud = fetch_remote_similarity_cloud(
                &self.client,
                &self.sim_cache,
                &primary_seed,
                &input.similarity_axes,
                need_multi,
            )
            .await;
            if use_all_langs {
                let all_dicts = self.dicts.load_all_languages_core();
                rank_similar_words(
                    &primary_seed,
                    &input.similarity_axes,
                    &all_dicts,
                    None,
                    Some(&cloud),
                    limit + 40,
                )
            } else {
                let sim_dicts = self.dicts.load_for_scan(&sim_target_langs);
                let allow: HashSet<String> = sim_target_langs.into_iter().collect();
                rank_similar_words(
                    &primary_seed,
                    &input.similarity_axes,
                    &sim_dicts,
                    Some(&allow),
                    Some(&cloud),
                    limit + 40,
                )
            }
        } else {
            Vec::new()
        };

        let candidates = generate_candidates(&GenerateParams {
            query: &input.query,
            tones: &input.tones,
            languages: &input.languages,
            rules: &input.rules,
            limit,
            prefer_com_available: prefer_com,
            dictionaries: &dicts_for_scan,
            dict_store: &self.dicts,
            similar_matches: &similar_matches,
        });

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
                        is_single_word: true,
                        relation: RelationKind::Hack,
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
                        is_single_word: cand.is_single_word,
                        relation: cand.relation,
                        language: cand.language.clone(),
                    });
                }
            }
        }

        let pairs: Vec<(String, String)> = jobs
            .iter()
            .map(|j| (j.stem.clone(), j.tld.clone()))
            .collect();
        let outcomes = self.scanner.check_batch(pairs, 10).await;
        let currency = input.currency.as_deref().unwrap_or("USD");

        let mut combined: Vec<RankedDomain> = Vec::with_capacity(outcomes.len());
        for (meta, outcome) in jobs.into_iter().zip(outcomes) {
            let converted = self
                .currency
                .convert(&self.client, outcome.wholesale_usd, currency)
                .await;
            combined.push(RankedDomain {
                domain: outcome.domain,
                stem: meta.stem,
                tld: meta.tld,
                status: outcome.status,
                source: outcome.source,
                score: meta.score,
                reasons: meta.reasons,
                is_exact: meta.is_exact,
                is_single_word: meta.is_single_word,
                relation: meta.relation,
                language: meta.language,
                registrar: outcome.registrar,
                wholesale_usd: outcome.wholesale_usd,
                price_formatted: converted.formatted,
                latency_ms: outcome.latency_ms,
            });
        }

        let avail_filter = input.availability.as_deref().unwrap_or("all");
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

        let top_picks: Vec<&RankedDomain> = combined
            .iter()
            .filter(|r| r.status == AvailabilityStatus::Available)
            .take(12)
            .collect();

        let filtered: Vec<&RankedDomain> = combined
            .iter()
            .filter(|r| match avail_filter {
                "available" => r.status == AvailabilityStatus::Available,
                "taken" => r.status == AvailabilityStatus::Taken,
                _ => true,
            })
            .collect();

        Ok(json!({
            "query": input.query,
            "checked": total_checked,
            "available": total_available,
            "taken": total_taken,
            "currency": currency.to_ascii_uppercase(),
            "top_picks": top_picks,
            "results": filtered
        }))
    }

    async fn tool_find_similar_words(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize)]
        struct Input {
            seed: String,
            #[serde(default)]
            axes: Vec<SimilarityAxis>,
            #[serde(default)]
            scope: SimilarityLangScope,
            #[serde(default)]
            languages: Vec<String>,
            #[serde(default)]
            limit: Option<usize>,
            #[serde(default)]
            check_availability: bool,
            #[serde(default)]
            tlds: Vec<String>,
        }
        let input: Input = serde_json::from_value(args)
            .map_err(|e| SolarisError::InvalidArgument(e.to_string()))?;
        let seed = sanitize_stem(&input.seed);
        if seed.len() < 2 {
            return Err(SolarisError::InvalidArgument(
                "seed must be at least 2 alphanumeric characters".to_string(),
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
        let limit = input.limit.unwrap_or(40).clamp(5, 150);
        let use_all = input.scope == SimilarityLangScope::All;
        let target_langs: Vec<String> = if use_all {
            Vec::new()
        } else if input.languages.is_empty() {
            vec!["en".to_string()]
        } else {
            input.languages.clone()
        };
        let need_multi = use_all || target_langs.iter().any(|c| c != "en");

        let cloud =
            fetch_remote_similarity_cloud(&self.client, &self.sim_cache, &seed, &axes, need_multi)
                .await;

        let matches = if use_all {
            let all_dicts = self.dicts.load_all_languages_core();
            rank_similar_words(&seed, &axes, &all_dicts, None, Some(&cloud), limit)
        } else {
            let dicts = self.dicts.load_for_scan(&target_langs);
            let allow: HashSet<String> = target_langs.into_iter().collect();
            rank_similar_words(&seed, &axes, &dicts, Some(&allow), Some(&cloud), limit)
        };

        let availability = if input.check_availability {
            let tlds = if input.tlds.is_empty() {
                vec!["com".to_string(), "dev".to_string(), "ai".to_string()]
            } else {
                normalize_tlds(&input.tlds)
            };
            let pairs: Vec<(String, String)> = matches
                .iter()
                .take(30)
                .enumerate()
                .map(|(i, m)| (m.stem.clone(), tlds[i % tlds.len()].clone()))
                .collect();
            Some(self.scanner.check_batch(pairs, 10).await)
        } else {
            None
        };

        Ok(json!({
            "seed": seed,
            "axes": axes,
            "scope": input.scope,
            "count": matches.len(),
            "matches": matches,
            "availability_checks": availability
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
        let hacks = find_domain_hacks(&stem);
        let handles = check_handles(&self.client, &stem, false).await;

        Ok(json!({
            "inspection": outcome,
            "price": price,
            "definition": definition,
            "domain_hacks": hacks,
            "handles": handles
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
            "definition": def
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
            Some(self.scanner.check_batch(pairs, 6).await)
        } else {
            None
        };
        Ok(json!({
            "word": sanitize_stem(&input.word),
            "hacks": hacks,
            "availability_checks": checks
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
            "probed": input.probe,
            "handles": handles
        }))
    }

    async fn tool_list_tlds(&self, args: Value) -> Result<Value> {
        #[derive(Deserialize, Default)]
        #[serde(default)]
        struct Input {
            category: Option<String>,
            currency: Option<String>,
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
            list.push(json!({
                "ext": t.ext,
                "category": cat_str,
                "wholesale_usd": t.wholesale_usd,
                "price_formatted": conv.formatted,
                "prestige_weight": t.prestige_weight,
                "rdap_base": t.rdap_base,
                "whois_host": t.whois_host
            }));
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
        let languages: Vec<Value> = world_languages()
            .iter()
            .filter(|l| {
                search.is_empty()
                    || l.code.contains(&search)
                    || l.english_name.to_ascii_lowercase().contains(&search)
                    || l.native_name.to_ascii_lowercase().contains(&search)
                    || l.keywords.to_ascii_lowercase().contains(&search)
            })
            .map(|l| {
                json!({
                    "code": l.code,
                    "english_name": l.english_name,
                    "native_name": l.native_name,
                    "flag": l.flag,
                    "dictionary_words": counts.get(&l.code).copied().unwrap_or(l.roots.len())
                })
            })
            .collect();
        json!({
            "count": languages.len(),
            "dicts_loaded_from_disk": self.dicts.dicts_dir().is_some(),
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

    async fn attach_prices(&self, outcomes: Vec<CheckOutcome>, currency: &str) -> Vec<Value> {
        let mut out = Vec::with_capacity(outcomes.len());
        for item in outcomes {
            let conv = self
                .currency
                .convert(&self.client, item.wholesale_usd, currency)
                .await;
            let mut val = serde_json::to_value(&item).unwrap_or_else(|_| json!({}));
            if let Some(obj) = val.as_object_mut() {
                obj.insert("price_formatted".to_string(), json!(conv.formatted));
                obj.insert("price_currency".to_string(), json!(conv.currency));
                obj.insert("price_amount".to_string(), json!(conv.amount));
            }
            out.push(val);
        }
        out
    }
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
    is_single_word: bool,
    relation: RelationKind,
    language: Option<String>,
}

#[derive(Serialize)]
struct RankedDomain {
    domain: String,
    stem: String,
    tld: String,
    status: AvailabilityStatus,
    source: String,
    score: u32,
    reasons: Vec<ReasonCode>,
    is_exact: bool,
    is_single_word: bool,
    relation: RelationKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    registrar: Option<String>,
    wholesale_usd: f64,
    price_formatted: String,
    latency_ms: u64,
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

/// Complete JSON Schema catalog for all 10 Solaris MCP tools.
#[must_use]
pub fn tool_definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "check_domains",
            "description": "Check live domain availability for one or more exact domains (e.g. 'euphoria.com') or stems across specified TLDs using DNS-first DoH failover, paced RDAP, and direct TCP WHOIS.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "domains": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "List of domains (e.g. 'solaris.dev') or stems (e.g. 'solaris') to check."
                    },
                    "tlds": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "TLDs to check when stems without extensions are given. Defaults to com, dev, io, ai, app, co."
                    },
                    "currency": {
                        "type": "string",
                        "description": "Optional ISO 4217 currency code for estimated wholesale pricing (e.g. USD, EUR, JPY)."
                    }
                },
                "required": ["domains"]
            }
        }),
        json!({
            "name": "search_domains",
            "description": "Full Solaris domain discovery and live availability scan. Supports empty-query pattern searches, letter position constraints, wildcards/CVCV masks, word origin (dictionary/invented), 78 world languages, style tones, and multi-axis Look/Sound/Meaning similarity.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Optional seed word, domain, or comma-separated stems. Leave empty to discover purely from filters." },
                    "tlds": { "type": "array", "items": { "type": "string" }, "description": "Extensions to scan (e.g. ['com', 'dev', 'nl'])." },
                    "tones": {
                        "type": "array",
                        "items": { "type": "string", "enum": ["solar", "minimal", "tech", "nature", "craft", "playful"] }
                    },
                    "languages": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "ISO language codes from the 78 supported languages (e.g. ['en', 'nl', 'ja'])."
                    },
                    "similarity_axes": {
                        "type": "array",
                        "items": { "type": "string", "enum": ["look", "sound", "meaning"] },
                        "description": "Match candidates similar to query by look, sound, meaning, or any combination."
                    },
                    "similarity_scope": {
                        "type": "string",
                        "enum": ["all", "selected"],
                        "description": "Search similarity across all 78 languages ('all') or only selected languages ('selected')."
                    },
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
                                        "index": { "type": "integer", "description": "1-based from start (1=1st letter) or negative from end (-1=last letter)." },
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
                            "letters_only": { "type": "boolean" },
                            "pronounceable_only": { "type": "boolean" },
                            "wildcard": { "type": "string", "description": "Mask using ?, *, C (consonant), V (vowel)." }
                        }
                    },
                    "availability": { "type": "string", "enum": ["all", "available", "taken"] },
                    "sort_by": { "type": "string", "enum": ["best", "shortest", "price"] },
                    "limit": { "type": "integer", "description": "Max candidate stems to scan (5-160, default 60)." },
                    "currency": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "find_similar_words",
            "description": "Find words similar to a seed word (e.g. 'euphoria') by visual look, phonetic sound, semantic meaning, or any combination across all 78 languages or specific selected languages, with optional live availability checking.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "seed": { "type": "string", "description": "Seed word to match (e.g. 'euphoria')." },
                    "axes": {
                        "type": "array",
                        "items": { "type": "string", "enum": ["look", "sound", "meaning"] },
                        "description": "One or more similarity dimensions. Defaults to all three."
                    },
                    "scope": { "type": "string", "enum": ["all", "selected"], "description": "'all' searches all 78 languages; 'selected' restricts to `languages`." },
                    "languages": { "type": "array", "items": { "type": "string" }, "description": "Language codes when scope is 'selected' (e.g. ['nl', 'ja', 'it'])." },
                    "limit": { "type": "integer", "description": "Max matches to return (5-150, default 40)." },
                    "check_availability": { "type": "boolean", "description": "If true, also checks live domain availability for top matches." },
                    "tlds": { "type": "array", "items": { "type": "string" }, "description": "TLDs to check when check_availability is true." }
                },
                "required": ["seed"]
            }
        }),
        json!({
            "name": "inspect_domain",
            "description": "Deep registrar-grade domain inspection: live RDAP/WHOIS registration metadata, DNS records (NS, A, AAAA, MX, TXT), wholesale pricing, domain hacks, handle URLs, and dictionary definition.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "domain": { "type": "string", "description": "Full domain name including TLD (e.g. 'euphoria.com')." },
                    "preferred_languages": { "type": "array", "items": { "type": "string" } },
                    "currency": { "type": "string" },
                    "force_fresh": { "type": "boolean", "description": "Bypass the 30-minute availability cache." }
                },
                "required": ["domain"]
            }
        }),
        json!({
            "name": "define_word",
            "description": "Look up the live dictionary definition, phonetic pronunciation, part of speech, and synonyms for a word across English and multilingual Wiktionary entries.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "word": { "type": "string", "description": "Word or domain stem to define." },
                    "preferred_languages": { "type": "array", "items": { "type": "string" }, "description": "Preferred ISO language codes (e.g. ['nl', 'ja'])." }
                },
                "required": ["word"]
            }
        }),
        json!({
            "name": "find_domain_hacks",
            "description": "Detect clever domain hacks where a word naturally ends with a real TLD (e.g. 'studio' -> 'stud.io', 'kanso' -> 'kan.so'), optionally checking live availability.",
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
            "description": "Generate matching social and developer handle URLs (@stem on GitHub, npm, crates.io, PyPI, X, Instagram, YouTube, Reddit) and optionally probe public availability.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "stem": { "type": "string", "description": "Domain stem or handle name." },
                    "probe": { "type": "boolean", "description": "If true, probes GitHub, npm, crates.io, and PyPI APIs for availability." }
                },
                "required": ["stem"]
            }
        }),
        json!({
            "name": "list_tlds",
            "description": "List all supported domain extensions with category, estimated wholesale/renewal prices, prestige weight, and RDAP/WHOIS endpoints.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "category": { "type": "string", "enum": ["popular", "tech", "creative", "country", "short"] },
                    "currency": { "type": "string" }
                }
            }
        }),
        json!({
            "name": "list_languages",
            "description": "List all 78 supported world languages with ISO codes, English and native names, and local dictionary word counts.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "search": { "type": "string", "description": "Optional search filter by language name, code, or country." }
                }
            }
        }),
        json!({
            "name": "convert_currency",
            "description": "Convert a USD domain price into any of 160+ ISO 4217 world currencies using live exchange rates.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "usd_amount": { "type": "number", "description": "Amount in USD." },
                    "currency": { "type": "string", "description": "Target ISO 4217 currency code (e.g. EUR, JPY, GBP)." }
                },
                "required": ["usd_amount", "currency"]
            }
        }),
    ]
}
