use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TldCategory {
    Popular,
    Tech,
    Creative,
    Country,
    Short,
}

#[derive(Debug, Clone, Serialize)]
pub struct TldInfo {
    pub ext: String,
    pub category: TldCategory,
    pub wholesale_usd: f64,
    pub renewal_usd: f64,
    pub prestige_weight: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rdap_base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub whois_host: Option<String>,
}

pub const DEFAULT_TLDS: &[&str] = &["com", "dev", "io", "ai", "app", "co"];

#[must_use]
pub fn supported_tlds() -> Vec<TldInfo> {
    vec![
        tld(
            "com",
            TldCategory::Popular,
            10.44,
            26,
            Some("https://rdap.verisign.com/com/v1/domain/"),
            Some("whois.verisign-grs.com"),
        ),
        tld(
            "ai",
            TldCategory::Tech,
            70.0,
            22,
            Some("https://rdap.identitydigital.services/rdap/domain/"),
            Some("whois.nic.ai"),
        ),
        tld(
            "io",
            TldCategory::Tech,
            45.0,
            21,
            Some("https://rdap.identitydigital.services/rdap/domain/"),
            Some("whois.nic.io"),
        ),
        tld(
            "dev",
            TldCategory::Tech,
            14.0,
            20,
            Some("https://pubapi.registry.google/rdap/domain/"),
            Some("whois.nic.google"),
        ),
        tld(
            "app",
            TldCategory::Tech,
            14.0,
            20,
            Some("https://pubapi.registry.google/rdap/domain/"),
            Some("whois.nic.google"),
        ),
        tld(
            "co",
            TldCategory::Short,
            24.0,
            19,
            None,
            Some("whois.registry.co"),
        ),
        tld(
            "net",
            TldCategory::Popular,
            11.86,
            17,
            Some("https://rdap.verisign.com/net/v1/domain/"),
            Some("whois.verisign-grs.com"),
        ),
        tld(
            "org",
            TldCategory::Popular,
            10.11,
            18,
            Some("https://rdap.publicinterestregistry.org/rdap/domain/"),
            Some("whois.publicinterestregistry.org"),
        ),
        tld(
            "nl",
            TldCategory::Country,
            6.5,
            18,
            Some("https://rdap.sidn.nl/domain/"),
            Some("whois.domain-registry.nl"),
        ),
        tld(
            "jp",
            TldCategory::Country,
            28.0,
            18,
            None,
            Some("whois.jprs.jp"),
        ),
        tld(
            "so",
            TldCategory::Short,
            45.0,
            16,
            None,
            Some("whois.nic.so"),
        ),
        tld(
            "sh",
            TldCategory::Tech,
            35.0,
            15,
            Some("https://rdap.identitydigital.services/rdap/domain/"),
            Some("whois.nic.sh"),
        ),
        tld("gg", TldCategory::Short, 52.0, 15, None, Some("whois.gg")),
        tld(
            "me",
            TldCategory::Short,
            15.0,
            15,
            Some("https://rdap.identitydigital.services/rdap/domain/"),
            Some("whois.nic.me"),
        ),
        tld(
            "to",
            TldCategory::Short,
            38.0,
            14,
            None,
            Some("whois.tonic.to"),
        ),
        tld(
            "studio",
            TldCategory::Creative,
            24.0,
            15,
            Some("https://rdap.identitydigital.services/rdap/domain/"),
            Some("whois.nic.studio"),
        ),
        tld(
            "design",
            TldCategory::Creative,
            42.0,
            15,
            None,
            Some("whois.nic.design"),
        ),
        tld(
            "cloud",
            TldCategory::Tech,
            19.0,
            14,
            None,
            Some("whois.nic.cloud"),
        ),
        tld(
            "page",
            TldCategory::Creative,
            10.0,
            14,
            Some("https://pubapi.registry.google/rdap/domain/"),
            Some("whois.nic.google"),
        ),
        tld(
            "xyz",
            TldCategory::Popular,
            10.44,
            12,
            Some("https://rdap.centralnic.com/xyz/domain/"),
            Some("whois.nic.xyz"),
        ),
        tld(
            "tech",
            TldCategory::Tech,
            44.0,
            13,
            Some("https://rdap.centralnic.com/tech/domain/"),
            Some("whois.nic.tech"),
        ),
        tld(
            "uk",
            TldCategory::Country,
            6.8,
            16,
            Some("https://rdap.nominet.uk/uk/domain/"),
            Some("whois.nic.uk"),
        ),
        tld(
            "de",
            TldCategory::Country,
            6.2,
            16,
            None,
            Some("whois.denic.de"),
        ),
        tld("eu", TldCategory::Country, 6.0, 14, None, Some("whois.eu")),
    ]
}

fn tld(
    ext: &str,
    category: TldCategory,
    wholesale_usd: f64,
    prestige_weight: u32,
    rdap_base: Option<&str>,
    whois_host: Option<&str>,
) -> TldInfo {
    TldInfo {
        ext: ext.to_string(),
        category,
        wholesale_usd,
        renewal_usd: wholesale_usd,
        prestige_weight,
        rdap_base: rdap_base.map(str::to_string),
        whois_host: whois_host.map(str::to_string),
    }
}

#[must_use]
pub fn get_tld_info(ext: &str) -> TldInfo {
    let clean = ext.trim().to_ascii_lowercase();
    let clean = clean.strip_prefix('.').unwrap_or(&clean);
    supported_tlds()
        .into_iter()
        .find(|t| t.ext == clean)
        .unwrap_or_else(|| TldInfo {
            ext: clean.to_string(),
            category: TldCategory::Popular,
            wholesale_usd: 14.0,
            renewal_usd: 14.0,
            prestige_weight: 12,
            rdap_base: None,
            whois_host: None,
        })
}
