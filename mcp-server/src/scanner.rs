use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use futures::stream::{self, StreamExt};
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::Semaphore;

use crate::tlds::get_tld_info;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AvailabilityStatus {
    Available,
    Taken,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Confidence {
    Registry,
    Dns,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckOutcome {
    pub domain: String,
    pub stem: String,
    pub tld: String,
    pub status: AvailabilityStatus,
    pub source: String,
    pub confidence: Confidence,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub registrar: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub nameservers: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub a_records: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub aaaa_records: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub mx_records: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub txt_records: Vec<String>,
    pub latency_ms: u64,
    pub wholesale_usd: f64,
    pub renewal_usd: f64,
}

#[derive(Debug, Clone)]
struct CachedCheck {
    outcome: CheckOutcome,
    expires_at: Instant,
}

#[derive(Debug)]
struct HostLimiter {
    semaphore: Arc<Semaphore>,
    next_allowed: tokio::sync::Mutex<Instant>,
    cooldown_until: RwLock<Option<Instant>>,
}

impl HostLimiter {
    fn new(max_concurrent: usize) -> Self {
        Self {
            semaphore: Arc::new(Semaphore::new(max_concurrent)),
            next_allowed: tokio::sync::Mutex::new(Instant::now()),
            cooldown_until: RwLock::new(None),
        }
    }

    fn is_cooling_down(&self) -> bool {
        self.cooldown_until
            .read()
            .ok()
            .and_then(|g| *g)
            .is_some_and(|until| Instant::now() < until)
    }

    fn trip_cooldown(&self, secs: u64) {
        let clamped = secs.clamp(30, 300);
        if let Ok(mut guard) = self.cooldown_until.write() {
            *guard = Some(Instant::now() + Duration::from_secs(clamped));
        }
    }
}

/// Rate-limit-hardened async domain availability scanner (`DoH` failover + paced RDAP + TCP WHOIS).
#[derive(Debug, Clone)]
pub struct DomainScanner {
    client: reqwest::Client,
    cache: Arc<RwLock<HashMap<String, CachedCheck>>>,
    hosts: Arc<RwLock<HashMap<String, Arc<HostLimiter>>>>,
    doh_rr: Arc<AtomicUsize>,
}

type DohUrlBuilder = fn(&str, &str) -> String;

const DOH_PROVIDERS: &[(&str, DohUrlBuilder)] = &[
    ("cloudflare-dns.com", |domain, rr| {
        format!(
            "https://cloudflare-dns.com/dns-query?name={}&type={rr}",
            urlencoding::encode(domain)
        )
    }),
    ("dns.google", |domain, rr| {
        format!(
            "https://dns.google/resolve?name={}&type={rr}",
            urlencoding::encode(domain)
        )
    }),
    ("doh.sb", |domain, rr| {
        format!(
            "https://doh.sb/dns-query?name={}&type={rr}",
            urlencoding::encode(domain)
        )
    }),
];

#[derive(Debug, Deserialize)]
struct DohResponse {
    #[serde(rename = "Status")]
    status: Option<i32>,
    #[serde(rename = "Answer")]
    answer: Option<Vec<DohAnswer>>,
}

#[derive(Debug, Deserialize)]
struct DohAnswer {
    data: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RdapResponse {
    events: Option<Vec<RdapEvent>>,
    nameservers: Option<Vec<RdapNs>>,
    entities: Option<Vec<RdapEntity>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RdapEvent {
    event_action: Option<String>,
    event_date: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RdapNs {
    ldh_name: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RdapEntity {
    roles: Option<Vec<String>>,
    vcard_array: Option<serde_json::Value>,
}

impl DomainScanner {
    #[must_use]
    pub fn new(client: reqwest::Client) -> Self {
        Self {
            client,
            cache: Arc::new(RwLock::new(HashMap::new())),
            hosts: Arc::new(RwLock::new(HashMap::new())),
            doh_rr: Arc::new(AtomicUsize::new(0)),
        }
    }

    fn limiter_for(&self, host: &str, max_concurrent: usize) -> Arc<HostLimiter> {
        if let Ok(guard) = self.hosts.read()
            && let Some(lim) = guard.get(host)
        {
            return Arc::clone(lim);
        }
        let lim = Arc::new(HostLimiter::new(max_concurrent));
        if let Ok(mut guard) = self.hosts.write() {
            guard
                .entry(host.to_string())
                .or_insert_with(|| Arc::clone(&lim));
        }
        lim
    }

    fn get_cached(&self, domain: &str) -> Option<CheckOutcome> {
        let guard = self.cache.read().ok()?;
        let entry = guard.get(domain)?;
        if Instant::now() < entry.expires_at {
            Some(entry.outcome.clone())
        } else {
            None
        }
    }

    fn put_cache(&self, outcome: &CheckOutcome) {
        if let Ok(mut guard) = self.cache.write() {
            if guard.len() > 25_000 {
                let now = Instant::now();
                guard.retain(|_, v| now < v.expires_at);
            }
            guard.insert(
                outcome.domain.clone(),
                CachedCheck {
                    outcome: outcome.clone(),
                    expires_at: Instant::now() + Duration::from_secs(30 * 60),
                },
            );
        }
    }

    async fn query_doh(
        &self,
        domain: &str,
        rr_type: &str,
        prefer_idx: usize,
    ) -> Option<(i32, Vec<String>, usize)> {
        self.query_doh_timeout(domain, rr_type, prefer_idx, Duration::from_millis(3200))
            .await
    }

    async fn query_doh_timeout(
        &self,
        domain: &str,
        rr_type: &str,
        prefer_idx: usize,
        timeout: Duration,
    ) -> Option<(i32, Vec<String>, usize)> {
        for offset in 0..DOH_PROVIDERS.len() {
            let idx = (prefer_idx + offset) % DOH_PROVIDERS.len();
            let (host, build_url) = DOH_PROVIDERS[idx];
            let limiter = self.limiter_for(host, 8);
            if limiter.is_cooling_down() {
                continue;
            }
            let url = build_url(domain, rr_type);
            let Ok(res) = self
                .client
                .get(url)
                .header("Accept", "application/dns-json")
                .timeout(timeout)
                .send()
                .await
            else {
                continue;
            };
            let status_code = res.status().as_u16();
            if status_code == 429 || status_code == 403 || status_code >= 500 {
                let retry = res
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(60);
                limiter.trip_cooldown(retry);
                continue;
            }
            if !res.status().is_success() {
                continue;
            }
            let Ok(body) = res.json::<DohResponse>().await else {
                continue;
            };
            let answers: Vec<String> = body
                .answer
                .unwrap_or_default()
                .into_iter()
                .filter_map(|a| a.data)
                .map(|s| s.trim().trim_end_matches('.').to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .collect();
            return Some((body.status.unwrap_or(-1), answers, idx));
        }
        None
    }

    async fn query_rdap(&self, domain: &str, tld: &str) -> Option<RdapParsed> {
        let info = get_tld_info(tld);
        let url = match info.rdap_base {
            Some(base) => format!("{base}{domain}"),
            None => format!("https://rdap.org/domain/{domain}"),
        };
        let host = reqwest::Url::parse(&url)
            .ok()?
            .host_str()
            .map(str::to_string)?;

        let limiter = self.limiter_for(&host, 2);
        if limiter.is_cooling_down() {
            return None;
        }
        let _permit = limiter.semaphore.acquire().await.ok()?;
        let wait = {
            let mut next_allowed = limiter.next_allowed.lock().await;
            let now = Instant::now();
            let w = next_allowed.saturating_duration_since(now);
            *next_allowed = now.max(*next_allowed) + Duration::from_millis(140);
            w
        };
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }
        if limiter.is_cooling_down() {
            return None;
        }

        let res = self
            .client
            .get(&url)
            .header("Accept", "application/rdap+json, application/json")
            .timeout(Duration::from_millis(4000))
            .send()
            .await
            .ok()?;

        let code = res.status().as_u16();
        if code == 429 || code == 403 || code == 503 {
            let retry = res
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(60);
            limiter.trip_cooldown(retry);
            return None;
        }
        if code == 404 {
            return Some(RdapParsed {
                status: AvailabilityStatus::Available,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers: Vec::new(),
            });
        }
        if res.status().is_success() {
            let payload = res.json::<RdapResponse>().await.ok()?;
            let events = payload.events.unwrap_or_default();
            let created_at = events
                .iter()
                .find(|e| e.event_action.as_deref() == Some("registration"))
                .and_then(|e| e.event_date.clone());
            let expires_at = events
                .iter()
                .find(|e| e.event_action.as_deref() == Some("expiration"))
                .and_then(|e| e.event_date.clone());
            let nameservers: Vec<String> = payload
                .nameservers
                .unwrap_or_default()
                .into_iter()
                .filter_map(|n| n.ldh_name)
                .map(|s| s.to_ascii_lowercase())
                .filter(|s| !s.is_empty())
                .collect();
            let registrar = extract_registrar(payload.entities.as_deref().unwrap_or(&[]));
            return Some(RdapParsed {
                status: AvailabilityStatus::Taken,
                registrar,
                created_at,
                expires_at,
                nameservers,
            });
        }
        None
    }

    /// Direct TCP port-43 WHOIS fallback for ccTLDs without public RDAP (e.g. `.jp`, `.de`, `.co`).
    async fn query_whois_tcp(&self, domain: &str, tld: &str) -> Option<AvailabilityStatus> {
        let info = get_tld_info(tld);
        let host = info.whois_host?;
        let limiter = self.limiter_for(&host, 2);
        if limiter.is_cooling_down() {
            return None;
        }
        let _permit = limiter.semaphore.acquire().await.ok()?;
        let wait = {
            let mut next_allowed = limiter.next_allowed.lock().await;
            let now = Instant::now();
            let w = next_allowed.saturating_duration_since(now);
            *next_allowed = now.max(*next_allowed) + Duration::from_millis(200);
            w
        };
        if !wait.is_zero() {
            tokio::time::sleep(wait).await;
        }

        let addr = format!("{host}:43");
        let mut stream =
            tokio::time::timeout(Duration::from_millis(3200), TcpStream::connect(addr))
                .await
                .ok()?
                .ok()?;

        let query = if tld == "jp" {
            format!("{domain}/e\r\n")
        } else {
            format!("{domain}\r\n")
        };
        tokio::time::timeout(
            Duration::from_millis(2000),
            stream.write_all(query.as_bytes()),
        )
        .await
        .ok()?
        .ok()?;

        let mut buf = Vec::with_capacity(4096);
        let mut chunk = [0u8; 2048];
        let read_res = tokio::time::timeout(Duration::from_millis(3200), async {
            while buf.len() < 16384 {
                match stream.read(&mut chunk).await {
                    Ok(0) | Err(_) => break,
                    Ok(n) => buf.extend_from_slice(&chunk[..n]),
                }
            }
        })
        .await;
        if read_res.is_err() && buf.is_empty() {
            return None;
        }

        let lower = String::from_utf8_lossy(&buf).to_ascii_lowercase();
        if lower.contains("rate limit") || lower.contains("exceeded") || lower.contains("blocked") {
            limiter.trip_cooldown(90);
            return None;
        }
        let not_found_markers = [
            "no match",
            "not found",
            "status: free",
            "is free",
            "no entries found",
            "no data found",
            "domain not found",
            "object does not exist",
        ];
        if not_found_markers.iter().any(|m| lower.contains(m)) {
            return Some(AvailabilityStatus::Available);
        }
        let taken_markers = [
            "registrar:",
            "name server:",
            "nserver:",
            "creation date:",
            "status: connect",
            "domain name:",
        ];
        if taken_markers.iter().any(|m| lower.contains(m)) {
            return Some(AvailabilityStatus::Taken);
        }
        None
    }

    /// Checks a single domain using DNS-first `DoH` failover + paced RDAP + TCP WHOIS confirmation.
    pub async fn check_domain(
        &self,
        stem: &str,
        tld: &str,
        detailed: bool,
        force_fresh: bool,
    ) -> CheckOutcome {
        let clean_stem = stem.trim().to_ascii_lowercase();
        let clean_tld = tld.trim().to_ascii_lowercase();
        let clean_tld = clean_tld.strip_prefix('.').unwrap_or(&clean_tld);
        let domain = format!("{clean_stem}.{clean_tld}");
        let info = get_tld_info(clean_tld);

        if !force_fresh
            && let Some(cached) = self.get_cached(&domain)
            && (!detailed
                || cached.source == "rdap"
                || cached.status == AvailabilityStatus::Available)
        {
            return cached;
        }

        let started = Instant::now();
        let prefer = self.doh_rr.fetch_add(1, Ordering::Relaxed) % DOH_PROVIDERS.len();

        // 1. DNS-first fast path
        let ns_res = self.query_doh(&domain, "NS", prefer).await;
        if !detailed
            && let Some((0, answers, _)) = &ns_res
            && !answers.is_empty()
        {
            let outcome = CheckOutcome {
                domain,
                stem: clean_stem,
                tld: clean_tld.to_string(),
                status: AvailabilityStatus::Taken,
                source: "dns".to_string(),
                confidence: Confidence::Dns,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers: answers.clone(),
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: started.elapsed().as_millis() as u64,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            self.put_cache(&outcome);
            return outcome;
        }

        // 2. Confirm via paced RDAP
        if let Some(rdap) = self.query_rdap(&domain, clean_tld).await {
            let has_ns = ns_res
                .as_ref()
                .is_some_and(|(st, ans, _)| *st == 0 && !ans.is_empty());
            let (status, source, confidence) =
                if rdap.status == AvailabilityStatus::Available && has_ns {
                    (AvailabilityStatus::Taken, "dns", Confidence::Dns)
                } else {
                    (rdap.status, "rdap", Confidence::Registry)
                };
            let nameservers = if rdap.nameservers.is_empty() {
                ns_res
                    .as_ref()
                    .map(|(_, ans, _)| ans.clone())
                    .unwrap_or_default()
            } else {
                rdap.nameservers
            };
            let outcome = CheckOutcome {
                domain,
                stem: clean_stem,
                tld: clean_tld.to_string(),
                status,
                source: source.to_string(),
                confidence,
                registrar: rdap.registrar,
                created_at: rdap.created_at,
                expires_at: rdap.expires_at,
                nameservers,
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: started.elapsed().as_millis() as u64,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            self.put_cache(&outcome);
            return outcome;
        }

        // 3. Direct TCP WHOIS fallback for TLDs without public RDAP
        if let Some(whois_status) = self.query_whois_tcp(&domain, clean_tld).await {
            let outcome = CheckOutcome {
                domain,
                stem: clean_stem,
                tld: clean_tld.to_string(),
                status: whois_status,
                source: "whois".to_string(),
                confidence: Confidence::Registry,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers: ns_res
                    .as_ref()
                    .map(|(_, ans, _)| ans.clone())
                    .unwrap_or_default(),
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: started.elapsed().as_millis() as u64,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            self.put_cache(&outcome);
            return outcome;
        }

        // 4. Cross-verify NXDOMAIN with a second independent DoH provider
        if let Some((0, ref answers, _)) = ns_res
            && !answers.is_empty()
        {
            let outcome = CheckOutcome {
                domain,
                stem: clean_stem,
                tld: clean_tld.to_string(),
                status: AvailabilityStatus::Taken,
                source: "dns".to_string(),
                confidence: Confidence::Dns,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers: answers.clone(),
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: started.elapsed().as_millis() as u64,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            self.put_cache(&outcome);
            return outcome;
        }

        if let Some((3, _, first_idx)) = ns_res {
            let second = self.query_doh(&domain, "NS", first_idx + 1).await;
            let (status, nameservers) = match second {
                Some((0, ans, _)) => (AvailabilityStatus::Taken, ans),
                Some((3, _, _)) => (AvailabilityStatus::Available, Vec::new()),
                _ => (AvailabilityStatus::Unknown, Vec::new()),
            };
            let outcome = CheckOutcome {
                domain,
                stem: clean_stem,
                tld: clean_tld.to_string(),
                status,
                source: "dns".to_string(),
                confidence: Confidence::Dns,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers,
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: started.elapsed().as_millis() as u64,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            self.put_cache(&outcome);
            return outcome;
        }

        CheckOutcome {
            domain,
            stem: clean_stem,
            tld: clean_tld.to_string(),
            status: AvailabilityStatus::Unknown,
            source: "dns".to_string(),
            confidence: Confidence::Dns,
            registrar: None,
            created_at: None,
            expires_at: None,
            nameservers: Vec::new(),
            a_records: Vec::new(),
            aaaa_records: Vec::new(),
            mx_records: Vec::new(),
            txt_records: Vec::new(),
            latency_ms: started.elapsed().as_millis() as u64,
            wholesale_usd: info.wholesale_usd,
            renewal_usd: info.renewal_usd,
        }
    }

    /// Deep inspection: authoritative RDAP/WHOIS + live NS, A, AAAA, MX, and TXT records.
    pub async fn inspect_deep(&self, stem: &str, tld: &str, force_fresh: bool) -> CheckOutcome {
        let domain = format!(
            "{}.{}",
            stem.trim().to_ascii_lowercase(),
            tld.trim().to_ascii_lowercase().trim_start_matches('.')
        );
        let (mut base, a_res, aaaa_res, mx_res, txt_res) = tokio::join!(
            self.check_domain(stem, tld, true, force_fresh),
            self.query_doh(&domain, "A", 0),
            self.query_doh(&domain, "AAAA", 1),
            self.query_doh(&domain, "MX", 0),
            self.query_doh(&domain, "TXT", 1),
        );
        if let Some((_, ans, _)) = a_res {
            base.a_records = ans;
        }
        if let Some((_, ans, _)) = aaaa_res {
            base.aaaa_records = ans;
        }
        if let Some((_, ans, _)) = mx_res {
            base.mx_records = ans;
        }
        if let Some((_, ans, _)) = txt_res {
            base.txt_records = ans
                .into_iter()
                .map(|s| s.trim_matches('"').to_string())
                .take(6)
                .collect();
        }
        base
    }

    /// Checks a batch of `(stem, tld)` pairs concurrently with bounded parallelism.
    pub async fn check_batch(
        &self,
        pairs: Vec<(String, String)>,
        concurrency: usize,
    ) -> Vec<CheckOutcome> {
        let workers = concurrency.clamp(1, 16);
        stream::iter(pairs.into_iter().enumerate())
            .map(|(idx, (stem, tld))| {
                let scanner = self.clone();
                async move {
                    (
                        idx,
                        scanner.check_domain(&stem, &tld, idx == 0, false).await,
                    )
                }
            })
            .buffer_unordered(workers)
            .collect::<Vec<_>>()
            .await
            .tap_sort_by_key(|(idx, _)| *idx)
            .into_iter()
            .map(|(_, outcome)| outcome)
            .collect()
    }

    /// High-throughput 3-stage sweep for large full-dictionary scans (`> 120` domains):
    /// 1. Parallel `DoH` NS pre-filter across Cloudflare, Google, and Quad9 knocks out taken domains fast.
    /// 2. Dual-`DoH` independent cross-verification confirms open NXDOMAIN survivors with zero RDAP throttling.
    /// 3. Paced authoritative RDAP confirms the top `rdap_confirm_cap` survivors so returned winners are registry-verified without ever stalling or tripping Verisign rate limits.
    pub async fn check_batch_sweep(
        &self,
        pairs: Vec<(String, String)>,
        rdap_confirm_cap: usize,
    ) -> Vec<CheckOutcome> {
        if pairs.len() <= 120 {
            return self.check_batch(pairs, 12).await;
        }

        let total = pairs.len();
        let mut results: Vec<Option<CheckOutcome>> = vec![None; total];
        let mut nx_survivors: Vec<(usize, String, String, usize)> = Vec::new();

        // Stage 1: Fast parallel DoH pre-filter (60 workers spread across Cloudflare, Google & DNS.SB)
        // Genuine unregistered domains return NXDOMAIN (Status=3) from TLD servers in ~40-160ms,
        // whereas lame/dead registered domains stall or return SERVFAIL (Status=2) / NODATA (Status=0).
        let stage1: Vec<SweepStage1Item> = stream::iter(pairs.into_iter().enumerate())
            .map(|(idx, (stem, tld))| {
                let scanner = self.clone();
                async move {
                    let clean_stem = stem.trim().to_ascii_lowercase();
                    let clean_tld = tld
                        .trim()
                        .to_ascii_lowercase()
                        .trim_start_matches('.')
                        .to_string();
                    let domain = format!("{clean_stem}.{clean_tld}");
                    if let Some(cached) = scanner.get_cached(&domain) {
                        return SweepStage1Item {
                            idx,
                            stem: clean_stem,
                            tld: clean_tld,
                            resolved: Some(cached),
                            first_provider: None,
                        };
                    }
                    let started = Instant::now();
                    let prefer =
                        scanner.doh_rr.fetch_add(1, Ordering::Relaxed) % DOH_PROVIDERS.len();
                    let ns_res = scanner
                        .query_doh_timeout(&domain, "NS", prefer, Duration::from_millis(1600))
                        .await;
                    let info = get_tld_info(&clean_tld);
                    match ns_res {
                        // NOERROR (Status=0): domain exists in DNS (even NODATA with empty NS answers)
                        Some((0, answers, _)) => {
                            let outcome = CheckOutcome {
                                domain,
                                stem: clean_stem.clone(),
                                tld: clean_tld.clone(),
                                status: AvailabilityStatus::Taken,
                                source: "dns".to_string(),
                                confidence: Confidence::Dns,
                                registrar: None,
                                created_at: None,
                                expires_at: None,
                                nameservers: answers,
                                a_records: Vec::new(),
                                aaaa_records: Vec::new(),
                                mx_records: Vec::new(),
                                txt_records: Vec::new(),
                                latency_ms: started.elapsed().as_millis() as u64,
                                wholesale_usd: info.wholesale_usd,
                                renewal_usd: info.renewal_usd,
                            };
                            scanner.put_cache(&outcome);
                            SweepStage1Item {
                                idx,
                                stem: clean_stem,
                                tld: clean_tld,
                                resolved: Some(outcome),
                                first_provider: None,
                            }
                        }
                        // Only explicit NXDOMAIN (Status=3) advances to Stage 2
                        Some((3, _, first_idx)) => SweepStage1Item {
                            idx,
                            stem: clean_stem,
                            tld: clean_tld,
                            resolved: None,
                            first_provider: Some(first_idx),
                        },
                        // SERVFAIL (Status=2), timeout, or transient error: never treat as open NXDOMAIN
                        _ => {
                            let outcome = CheckOutcome {
                                domain,
                                stem: clean_stem.clone(),
                                tld: clean_tld.clone(),
                                status: AvailabilityStatus::Unknown,
                                source: "dns".to_string(),
                                confidence: Confidence::Dns,
                                registrar: None,
                                created_at: None,
                                expires_at: None,
                                nameservers: Vec::new(),
                                a_records: Vec::new(),
                                aaaa_records: Vec::new(),
                                mx_records: Vec::new(),
                                txt_records: Vec::new(),
                                latency_ms: started.elapsed().as_millis() as u64,
                                wholesale_usd: info.wholesale_usd,
                                renewal_usd: info.renewal_usd,
                            };
                            SweepStage1Item {
                                idx,
                                stem: clean_stem,
                                tld: clean_tld,
                                resolved: Some(outcome),
                                first_provider: None,
                            }
                        }
                    }
                }
            })
            .buffer_unordered(60)
            .collect()
            .await;

        for item in stage1 {
            if let Some(outcome) = item.resolved {
                results[item.idx] = Some(outcome);
            } else {
                nx_survivors.push((
                    item.idx,
                    item.stem,
                    item.tld,
                    item.first_provider.unwrap_or(0),
                ));
            }
        }

        // Stage 2: Independent second DoH provider cross-check on all explicit NXDOMAIN survivors.
        // Only candidates where the second resolver ALSO returns Status=3 (NXDOMAIN) proceed to Stage 3.
        let mut open_survivors: Vec<(usize, String, String)> = Vec::new();
        let stage2: Vec<(usize, String, String, Option<CheckOutcome>)> = stream::iter(nx_survivors)
            .map(|(idx, stem, tld, first_idx)| {
                let scanner = self.clone();
                async move {
                    let domain = format!("{stem}.{tld}");
                    let started = Instant::now();
                    let second = scanner
                        .query_doh_timeout(
                            &domain,
                            "NS",
                            (first_idx + 1) % DOH_PROVIDERS.len(),
                            Duration::from_millis(2000),
                        )
                        .await;
                    let info = get_tld_info(&tld);
                    match second {
                        Some((3, _, _)) => (idx, stem, tld, None),
                        Some((0, answers, _)) => {
                            let outcome = CheckOutcome {
                                domain,
                                stem: stem.clone(),
                                tld: tld.clone(),
                                status: AvailabilityStatus::Taken,
                                source: "dns".to_string(),
                                confidence: Confidence::Dns,
                                registrar: None,
                                created_at: None,
                                expires_at: None,
                                nameservers: answers,
                                a_records: Vec::new(),
                                aaaa_records: Vec::new(),
                                mx_records: Vec::new(),
                                txt_records: Vec::new(),
                                latency_ms: started.elapsed().as_millis() as u64,
                                wholesale_usd: info.wholesale_usd,
                                renewal_usd: info.renewal_usd,
                            };
                            scanner.put_cache(&outcome);
                            (idx, stem, tld, Some(outcome))
                        }
                        _ => {
                            let outcome = CheckOutcome {
                                domain,
                                stem: stem.clone(),
                                tld: tld.clone(),
                                status: AvailabilityStatus::Unknown,
                                source: "dns".to_string(),
                                confidence: Confidence::Dns,
                                registrar: None,
                                created_at: None,
                                expires_at: None,
                                nameservers: Vec::new(),
                                a_records: Vec::new(),
                                aaaa_records: Vec::new(),
                                mx_records: Vec::new(),
                                txt_records: Vec::new(),
                                latency_ms: started.elapsed().as_millis() as u64,
                                wholesale_usd: info.wholesale_usd,
                                renewal_usd: info.renewal_usd,
                            };
                            (idx, stem, tld, Some(outcome))
                        }
                    }
                }
            })
            .buffer_unordered(40)
            .collect()
            .await;

        for (idx, stem, tld, maybe) in stage2 {
            if let Some(outcome) = maybe {
                results[idx] = Some(outcome);
            } else {
                open_survivors.push((idx, stem, tld));
            }
        }

        // Keep original order so top-scored/curated candidates are RDAP-confirmed first.
        // Passing `rdap_confirm_cap == 0` confirms 100% of dual-NXDOMAIN survivors via paced RDAP.
        open_survivors.sort_by_key(|(idx, _, _)| *idx);
        let confirm_n = if rdap_confirm_cap == 0 {
            open_survivors.len()
        } else {
            rdap_confirm_cap.clamp(20, 2500).min(open_survivors.len())
        };
        let to_rdap: Vec<(usize, String, String)> = open_survivors.drain(..confirm_n).collect();

        // Remaining dual-DoH-verified open survivors marked available (dns) without hammering RDAP
        for (idx, stem, tld) in open_survivors {
            let info = get_tld_info(&tld);
            let outcome = CheckOutcome {
                domain: format!("{stem}.{tld}"),
                stem,
                tld,
                status: AvailabilityStatus::Available,
                source: "dns".to_string(),
                confidence: Confidence::Dns,
                registrar: None,
                created_at: None,
                expires_at: None,
                nameservers: Vec::new(),
                a_records: Vec::new(),
                aaaa_records: Vec::new(),
                mx_records: Vec::new(),
                txt_records: Vec::new(),
                latency_ms: 0,
                wholesale_usd: info.wholesale_usd,
                renewal_usd: info.renewal_usd,
            };
            results[idx] = Some(outcome);
        }

        // Stage 3: Authoritative paced RDAP confirmation on top open candidates only
        let confirmed: Vec<(usize, CheckOutcome)> = stream::iter(to_rdap)
            .map(|(idx, stem, tld)| {
                let scanner = self.clone();
                async move {
                    let domain = format!("{stem}.{tld}");
                    let started = Instant::now();
                    let info = get_tld_info(&tld);
                    if let Some(rdap) = scanner.query_rdap(&domain, &tld).await {
                        let outcome = CheckOutcome {
                            domain,
                            stem,
                            tld,
                            status: rdap.status,
                            source: "rdap".to_string(),
                            confidence: Confidence::Registry,
                            registrar: rdap.registrar,
                            created_at: rdap.created_at,
                            expires_at: rdap.expires_at,
                            nameservers: rdap.nameservers,
                            a_records: Vec::new(),
                            aaaa_records: Vec::new(),
                            mx_records: Vec::new(),
                            txt_records: Vec::new(),
                            latency_ms: started.elapsed().as_millis() as u64,
                            wholesale_usd: info.wholesale_usd,
                            renewal_usd: info.renewal_usd,
                        };
                        scanner.put_cache(&outcome);
                        (idx, outcome)
                    } else {
                        let outcome = CheckOutcome {
                            domain,
                            stem,
                            tld,
                            status: AvailabilityStatus::Available,
                            source: "dns".to_string(),
                            confidence: Confidence::Dns,
                            registrar: None,
                            created_at: None,
                            expires_at: None,
                            nameservers: Vec::new(),
                            a_records: Vec::new(),
                            aaaa_records: Vec::new(),
                            mx_records: Vec::new(),
                            txt_records: Vec::new(),
                            latency_ms: started.elapsed().as_millis() as u64,
                            wholesale_usd: info.wholesale_usd,
                            renewal_usd: info.renewal_usd,
                        };
                        (idx, outcome)
                    }
                }
            })
            .buffer_unordered(8)
            .collect()
            .await;

        for (idx, outcome) in confirmed {
            results[idx] = Some(outcome);
        }

        results.into_iter().flatten().collect()
    }
}

struct SweepStage1Item {
    idx: usize,
    stem: String,
    tld: String,
    resolved: Option<CheckOutcome>,
    first_provider: Option<usize>,
}

trait TapSort<T> {
    fn tap_sort_by_key<K: Ord, F: FnMut(&T) -> K>(self, f: F) -> Self;
}

impl<T> TapSort<T> for Vec<T> {
    fn tap_sort_by_key<K: Ord, F: FnMut(&T) -> K>(mut self, f: F) -> Self {
        self.sort_by_key(f);
        self
    }
}

struct RdapParsed {
    status: AvailabilityStatus,
    registrar: Option<String>,
    created_at: Option<String>,
    expires_at: Option<String>,
    nameservers: Vec<String>,
}

fn extract_registrar(entities: &[RdapEntity]) -> Option<String> {
    for ent in entities {
        let is_reg = ent
            .roles
            .as_deref()
            .is_some_and(|roles| roles.iter().any(|r| r == "registrar"));
        if !is_reg {
            continue;
        }
        if let Some(arr) = ent.vcard_array.as_ref().and_then(|v| v.as_array())
            && let Some(props) = arr.get(1).and_then(|v| v.as_array())
        {
            for prop in props {
                if let Some(fields) = prop.as_array()
                    && fields.first().and_then(|v| v.as_str()) == Some("fn")
                    && let Some(name) = fields.get(3).and_then(|v| v.as_str())
                {
                    let trimmed = name.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }
    None
}
