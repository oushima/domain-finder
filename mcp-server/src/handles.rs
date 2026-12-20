use std::time::Duration;

use futures::future::join_all;
use serde::Serialize;

use crate::patterns::sanitize_stem;

#[derive(Debug, Clone, Serialize)]
pub struct HandleCheck {
    pub platform: String,
    pub handle: String,
    pub url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
}

struct PlatformSpec {
    name: &'static str,
    url_template: &'static str,
    probe_url: Option<&'static str>,
}

const PLATFORMS: &[PlatformSpec] = &[
    PlatformSpec {
        name: "GitHub",
        url_template: "https://github.com/{h}",
        probe_url: Some("https://api.github.com/users/{h}"),
    },
    PlatformSpec {
        name: "npm",
        url_template: "https://www.npmjs.com/package/{h}",
        probe_url: Some("https://registry.npmjs.org/{h}"),
    },
    PlatformSpec {
        name: "crates.io",
        url_template: "https://crates.io/crates/{h}",
        probe_url: Some("https://crates.io/api/v1/crates/{h}"),
    },
    PlatformSpec {
        name: "PyPI",
        url_template: "https://pypi.org/project/{h}/",
        probe_url: Some("https://pypi.org/pypi/{h}/json"),
    },
    PlatformSpec {
        name: "X",
        url_template: "https://x.com/{h}",
        probe_url: None,
    },
    PlatformSpec {
        name: "Instagram",
        url_template: "https://instagram.com/{h}",
        probe_url: None,
    },
    PlatformSpec {
        name: "YouTube",
        url_template: "https://www.youtube.com/@{h}",
        probe_url: None,
    },
    PlatformSpec {
        name: "Reddit",
        url_template: "https://www.reddit.com/user/{h}",
        probe_url: None,
    },
];

pub async fn check_handles(client: &reqwest::Client, stem: &str, probe: bool) -> Vec<HandleCheck> {
    let clean = sanitize_stem(stem);
    if clean.is_empty() {
        return Vec::new();
    }

    let futs = PLATFORMS.iter().map(|spec| {
        let handle = clean.clone();
        let url = spec.url_template.replace("{h}", &handle);
        let probe_url = spec.probe_url.map(|t| t.replace("{h}", &handle));
        let platform = spec.name.to_string();
        let client = client.clone();

        async move {
            let status = if probe {
                match probe_url {
                    Some(pu) => match client
                        .get(&pu)
                        .timeout(Duration::from_millis(2800))
                        .send()
                        .await
                    {
                        Ok(res) if res.status().as_u16() == 404 => Some("available".to_string()),
                        Ok(res) if res.status().is_success() => Some("taken".to_string()),
                        _ => Some("unknown".to_string()),
                    },
                    None => Some("manual_check".to_string()),
                }
            } else {
                None
            };
            HandleCheck {
                platform,
                handle: format!("@{handle}"),
                url,
                status,
            }
        }
    });

    join_all(futs).await
}
