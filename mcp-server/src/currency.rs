use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

const FALLBACK_RATES: &[(&str, f64)] = &[
    ("USD", 1.0),
    ("EUR", 0.92),
    ("GBP", 0.79),
    ("JPY", 154.0),
    ("CAD", 1.38),
    ("AUD", 1.53),
    ("CHF", 0.88),
    ("CNY", 7.24),
    ("KRW", 1390.0),
    ("INR", 84.0),
    ("BRL", 5.75),
    ("MXN", 19.8),
    ("SEK", 10.6),
    ("NOK", 10.9),
    ("DKK", 6.86),
    ("PLN", 4.01),
    ("SGD", 1.34),
    ("HKD", 7.78),
    ("NZD", 1.68),
];

const ZERO_DECIMAL: &[&str] = &["JPY", "KRW", "VND", "IDR", "CLP", "ISK", "HUF"];

#[derive(Debug, Clone)]
struct RateSnapshot {
    rates: HashMap<String, f64>,
    fetched_at: Instant,
}

#[derive(Debug, Clone)]
pub struct CurrencyConverter {
    snapshot: Arc<RwLock<Option<RateSnapshot>>>,
}

#[derive(Debug, Deserialize)]
struct FxApiResponse {
    rates: Option<HashMap<String, f64>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConvertedPrice {
    pub currency: String,
    pub amount: f64,
    pub formatted: String,
    pub rate_from_usd: f64,
}

impl Default for CurrencyConverter {
    fn default() -> Self {
        Self::new()
    }
}

impl CurrencyConverter {
    #[must_use]
    pub fn new() -> Self {
        Self {
            snapshot: Arc::new(RwLock::new(None)),
        }
    }

    pub async fn get_rates(&self, client: &reqwest::Client) -> HashMap<String, f64> {
        if let Ok(guard) = self.snapshot.read()
            && let Some(snap) = guard.as_ref()
            && snap.fetched_at.elapsed() < Duration::from_secs(6 * 3600)
        {
            return snap.rates.clone();
        }

        if let Ok(res) = client
            .get("https://open.er-api.com/v6/latest/USD")
            .timeout(Duration::from_millis(3200))
            .send()
            .await
            && res.status().is_success()
            && let Ok(body) = res.json::<FxApiResponse>().await
            && let Some(rates) = body.rates
            && !rates.is_empty()
        {
            if let Ok(mut guard) = self.snapshot.write() {
                *guard = Some(RateSnapshot {
                    rates: rates.clone(),
                    fetched_at: Instant::now(),
                });
            }
            return rates;
        }

        FALLBACK_RATES
            .iter()
            .map(|&(k, v)| (k.to_string(), v))
            .collect()
    }

    pub async fn convert(
        &self,
        client: &reqwest::Client,
        usd_amount: f64,
        target_currency: &str,
    ) -> ConvertedPrice {
        let code = target_currency.trim().to_ascii_uppercase();
        let code = if code.is_empty() {
            "USD".to_string()
        } else {
            code
        };
        if code == "USD" {
            return ConvertedPrice {
                currency: "USD".to_string(),
                amount: (usd_amount * 100.0).round() / 100.0,
                formatted: format!("${usd_amount:.2}"),
                rate_from_usd: 1.0,
            };
        }

        let rates = self.get_rates(client).await;
        let rate = rates.get(&code).copied().unwrap_or(1.0);
        let raw = usd_amount * rate;
        let (amount, formatted) = if ZERO_DECIMAL.contains(&code.as_str()) {
            let rounded = raw.round();
            (rounded, format!("{code} {rounded:.0}"))
        } else {
            let rounded = (raw * 100.0).round() / 100.0;
            let sym = match code.as_str() {
                "EUR" => "€",
                "GBP" => "£",
                _ => "",
            };
            let fmt = if sym.is_empty() {
                format!("{code} {rounded:.2}")
            } else {
                format!("{sym}{rounded:.2}")
            };
            (rounded, fmt)
        };

        ConvertedPrice {
            currency: code,
            amount,
            formatted,
            rate_from_usd: rate,
        }
    }
}
