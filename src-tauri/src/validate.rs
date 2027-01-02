//! Does this key actually work?
//!
//! A settings screen that only shows "key set" is close to useless: the two
//! failure modes people hit are a typo and a key that has been revoked or has
//! run out of credit, and both look identical to a stored-successfully tick.
//!
//! So "Test" makes a real authenticated request. Every endpoint here is chosen
//! to be a *read* — listing models, fetching an account — so testing a key
//! never costs the user money and never queues a generation.

use hickeyfield_core::ProviderId;
use serde::Serialize;
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct Validation {
    pub ok: bool,
    /// Shown verbatim to the user, so it has to be worth reading.
    pub detail: String,
}

impl Validation {
    fn ok(detail: impl Into<String>) -> Self {
        Validation {
            ok: true,
            detail: detail.into(),
        }
    }
    fn bad(detail: impl Into<String>) -> Self {
        Validation {
            ok: false,
            detail: detail.into(),
        }
    }

    /// May the tested key take the place of a stored one? Not when the provider
    /// refused it, and not when nobody could ask: the stored one may work, and
    /// most providers show a key only once. The same rule is `mayStore` in
    /// ui/src/lib/providers.ts.
    pub fn may_replace(&self) -> bool {
        self.ok
            || ![
                "rejected this key",
                "could not reach",
                "having problems",
                "did not respond",
            ]
            .iter()
            .any(|p| self.detail.contains(p))
    }
}

/// Phrases providers use when they mean "this key is wrong". Needed because
/// the status code alone is not enough: Google and xAI both answer a bad key
/// with **400**, not 401, and a 400 could otherwise be a malformed probe.
const REJECTION_PHRASES: [&str; 6] = [
    "api key not valid",
    "incorrect api key",
    "invalid api key",
    "invalid_api_key",
    "unauthorized",
    "authentication",
];

/// fal locks an account with no money and answers 403. That is not a bad key: a
/// new key would change nothing.
const NO_CREDIT_PHRASE: &str = "exhausted balance";

/// The catalogue, which a fal `API` key may read (fal.ai/docs, "Key permissions").
/// A wrong key gets a 401 here. The status of a made-up request is not a usable
/// probe: fal answers 404 when it does not refuse the key, and a 404 is "could
/// not verify", so a good key never passed.
const FAL_PROBE: &str = "https://api.fal.ai/v1/models?limit=1";

/// Turn a response into something a person can act on. "401" is not an
/// instruction; "the key was rejected" is.
///
/// Ambiguity resolves to *not verified* rather than to success. A test that
/// green-lights a dead key is worse than no test — the user goes on to blame
/// the app when a generation fails.
fn explain(status: u16, body: &str, provider: &str) -> Validation {
    let lower = body.to_ascii_lowercase();
    let looks_rejected = REJECTION_PHRASES.iter().any(|p| lower.contains(p));

    match status {
        200..=299 => Validation::ok("key works"),
        403 if lower.contains(NO_CREDIT_PHRASE) => explain(402, "", provider),
        401 | 403 => Validation::bad(format!(
            "{provider} rejected this key — check it was copied whole, and that it has not been revoked"
        )),
        402 => Validation::bad(format!("{provider} accepted the key but the account has no credit")),
        // Rate limited means it authenticated first.
        429 => Validation::ok("key works (rate limited right now, which still means it authenticated)"),
        400 | 422 if looks_rejected => Validation::bad(format!(
            "{provider} rejected this key — check it was copied whole, and that it has not been revoked"
        )),
        // Authenticated, then complained about the throwaway id in the probe.
        400 | 422 => Validation::ok("key works"),
        500..=599 => Validation::bad(format!("{provider} is having problems — try again shortly")),
        other => Validation::bad(format!(
            "could not verify against {provider} (HTTP {other}) — the key may still be fine"
        )),
    }
}

/// fal's catalogue counts the requests of an address before it looks at the key:
/// a wrong key, and even no key at all, gets a 429 there (seen live on
/// 2027-01-02). So at fal a 429 proves nothing, and "It works" would be a guess.
/// The same is true for each answer that is not about the key, such as a 404
/// after fal moves the address: a wrong key would take the place of a good one.
fn explain_fal(status: u16, body: &str) -> Validation {
    let name = ProviderId::Fal.display_name();
    let v = explain(status, body, name);
    if matches!(status, 200..=299 | 401..=403) || v.detail.contains("rejected this key") {
        v
    } else {
        explain(503, "", name)
    }
}

fn client() -> Option<reqwest::blocking::Client> {
    reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .ok()
}

/// Probe a provider with a cheap authenticated read.
pub fn validate(provider: ProviderId, key: &str, secret: Option<&str>) -> Validation {
    if provider == ProviderId::Local {
        let found = hickeyfield_core::clients::detect_local();
        return match (found.comfyui, found.ollama) {
            (false, false) => {
                Validation::bad("nothing detected on 127.0.0.1:8188 (ComfyUI) or :11434 (Ollama)")
            }
            (a, b) => Validation::ok(format!(
                "found {}",
                [(a, "ComfyUI"), (b, "Ollama")]
                    .iter()
                    .filter(|(on, _)| *on)
                    .map(|(_, n)| *n)
                    .collect::<Vec<_>>()
                    .join(" and ")
            )),
        };
    }

    if key.trim().is_empty() {
        return Validation::bad("no key set");
    }
    let Some(http) = client() else {
        return Validation::bad("could not create an HTTP client");
    };

    let name = provider.display_name();
    let req = match provider {
        ProviderId::Fal => http
            .get(FAL_PROBE)
            .header("Authorization", format!("Key {key}")),
        ProviderId::Vaig => http
            .get("https://ai-gateway.vercel.sh/v1/models")
            .header("Authorization", format!("Bearer {key}")),
        ProviderId::Google => http.get(format!(
            "https://generativelanguage.googleapis.com/v1beta/models?key={key}"
        )),
        ProviderId::OpenAi => http
            .get("https://api.openai.com/v1/models")
            .header("Authorization", format!("Bearer {key}")),
        ProviderId::XAi => http
            .get("https://api.x.ai/v1/models")
            .header("Authorization", format!("Bearer {key}")),
        // /v1/get_result answers 404 whatever the key is, so it can never
        // distinguish a good key from a bad one. /v1/credits does.
        ProviderId::Bfl => http
            .get("https://api.bfl.ai/v1/credits")
            .header("x-key", key),
        ProviderId::Recraft => http
            .get("https://external.api.recraft.ai/v1/users/me")
            .header("Authorization", format!("Bearer {key}")),
        ProviderId::Higgsfield => {
            let Some(secret) = secret.filter(|s| !s.trim().is_empty()) else {
                return Validation::bad("Higgsfield needs both a key and a secret");
            };
            http.get(
                "https://api.higgsfield.ai/requests/00000000-0000-0000-0000-000000000000/status",
            )
            // Note the shape: `Key k:s`, not Bearer. Getting this wrong
            // produces a 401 indistinguishable from a bad key.
            .header("Authorization", format!("Key {key}:{secret}"))
        }
        ProviderId::Local => unreachable!("handled above"),
    };

    match req.send() {
        Ok(r) => {
            let status = r.status().as_u16();
            let body = r.text().unwrap_or_default();
            match provider {
                ProviderId::Fal => explain_fal(status, &body),
                _ => explain(status, &body, name),
            }
        }
        Err(e) => explain_failure(e, name),
    }
}

/// No answer at all. `without_url`, because this text is on the screen and the
/// address of the Google probe has the key in it.
fn explain_failure(e: reqwest::Error, name: &str) -> Validation {
    if e.is_timeout() {
        Validation::bad(format!("{name} did not respond in time"))
    } else if e.is_connect() {
        Validation::bad(format!("could not reach {name} — check your connection"))
    } else {
        Validation::bad(format!("could not reach {name}: {}", e.without_url()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_key_fails_without_a_network_call() {
        let v = validate(ProviderId::Fal, "   ", None);
        assert!(!v.ok);
        assert_eq!(v.detail, "no key set");
    }

    #[test]
    fn higgsfield_requires_both_halves() {
        let v = validate(ProviderId::Higgsfield, "k", None);
        assert!(!v.ok);
        assert!(v.detail.contains("secret"), "got: {}", v.detail);
    }

    #[test]
    fn rate_limiting_counts_as_a_working_key() {
        // A 429 means the request authenticated and then hit a quota. Telling
        // the user their key is broken would send them to regenerate a key
        // that was fine.
        assert!(explain(429, "", "OpenAI").ok);
    }

    #[test]
    fn a_fal_rate_limit_proves_nothing_about_the_key() {
        // Captured live with a made-up key, and the same answer with no key.
        let v = explain_fal(
            429,
            r#"{"error":"Too Many Requests","message":"Rate limit exceeded"}"#,
        );
        assert!(!v.ok, "got: {}", v.detail);
        assert!(v.detail.contains("try again"), "got: {}", v.detail);
        assert!(!v.detail.contains("rejected"));
    }

    #[test]
    fn a_fal_answer_that_is_not_about_the_key_never_costs_a_stored_key() {
        for status in [404, 422, 451] {
            let v = explain_fal(status, r#"{"detail":"Not Found"}"#);
            assert!(!v.ok && !v.may_replace(), "{status}: {}", v.detail);
        }
        // What fal does say about a key still counts.
        assert!(explain_fal(200, "").ok);
        assert!(explain_fal(401, "").detail.contains("rejected this key"));
        assert!(explain_fal(403, "Exhausted balance").may_replace());
    }

    #[test]
    fn a_typed_key_is_tested_without_being_stored_and_off_the_main_thread() {
        let run = |provider: &str, key: Option<&str>| {
            tauri::async_runtime::block_on(crate::commands::validate_key(
                provider.into(),
                key.map(String::from),
                None,
            ))
        };
        // The typed value is the one under test, so a blank one asks nobody.
        assert_eq!(run("fal", Some("  ")).unwrap().detail, "no key set");
        // The blocking HTTP client panics on the async runtime itself. This goes
        // through it, so it fails if the blocking thread is ever taken away.
        assert!(run("local", None).is_ok());
        assert!(run("nobody", None).is_err());
    }

    #[test]
    fn only_a_key_that_was_not_refused_may_replace_a_stored_one() {
        for status in [401, 403, 500] {
            assert!(!explain(status, "", "fal.ai").may_replace(), "{status}");
        }
        assert!(!explain_fal(429, "").may_replace());
        // No money, and a provider whose test cannot say yes: the key is not wrong.
        for status in [200, 402, 404] {
            assert!(explain(status, "", "fal.ai").may_replace(), "{status}");
        }
    }

    #[test]
    fn a_rejected_key_says_what_to_check() {
        let v = explain(401, "", "OpenAI");
        assert!(!v.ok);
        assert!(v.detail.contains("revoked"), "got: {}", v.detail);
        assert!(v.detail.contains("OpenAI"));
    }

    #[test]
    fn no_credit_is_distinguished_from_a_bad_key() {
        // These need completely different fixes, so conflating them wastes the
        // user's time.
        let broke = explain(402, "", "Recraft");
        let rejected = explain(401, "", "Recraft");
        assert!(!broke.ok && !rejected.ok);
        assert_ne!(broke.detail, rejected.detail);
        assert!(broke.detail.contains("credit"));
    }

    #[test]
    fn a_fal_account_without_money_is_not_a_bad_key() {
        let v = explain(
            403,
            r#"{"detail":"User is locked. Reason: Exhausted balance."}"#,
            "fal.ai",
        );
        assert!(!v.ok && v.detail.contains("no credit"), "got: {}", v.detail);
        assert!(!explain(403, "", "fal.ai").detail.contains("no credit"));
    }

    #[test]
    fn the_fal_probe_is_one_that_a_good_key_can_pass() {
        // Answers captured live on 2027-01-02. The status of a request that does
        // not exist is a 404, and a 404 never counts as a working key.
        assert!(!explain(404, r#"{"status":"NOT_FOUND"}"#, "fal.ai").ok);
        assert!(!FAL_PROBE.contains("/requests/"));
        let wrong = r#"{"error":{"type":"authorization_error","message":"Invalid API key"}}"#;
        assert!(explain(401, wrong, "fal.ai").detail.contains("rejected"));
    }

    #[test]
    fn a_broken_connection_never_shows_the_key() {
        // A server that hangs up: not a timeout, not a refused connection.
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/?key=SECRET", server.local_addr().unwrap());
        std::thread::spawn(move || drop(server.accept()));
        let e = client().unwrap().get(url).send().unwrap_err();
        assert!(e.to_string().contains("SECRET"), "got: {e}");
        let v = explain_failure(e, "Google");
        assert!(v.detail.contains("could not reach Google"));
        assert!(!v.detail.contains("SECRET"), "got: {}", v.detail);
    }

    #[test]
    fn a_provider_outage_is_not_blamed_on_the_key() {
        let v = explain(503, "", "fal.ai");
        assert!(!v.ok);
        assert!(v.detail.contains("try again"), "got: {}", v.detail);
        assert!(!v.detail.contains("revoked"));
    }

    /// Bodies captured live on 2026-08-02 by probing each endpoint with a
    /// bogus key. Pinned because the whole detection scheme rests on these
    /// exact phrases — if a provider rewords its error, this fails loudly
    /// instead of quietly green-lighting dead keys.
    #[test]
    fn real_provider_rejections_are_all_detected() {
        let captured = [
            (
                "Google",
                400,
                r#"{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}"#,
            ),
            (
                "xAI",
                400,
                r#"{"code":"invalid-argument","error":"Incorrect API key provided. You can obtain an API key from https://console.x.ai."}"#,
            ),
            (
                "Black Forest Labs",
                422,
                r#"{"detail":"Invalid API key format"}"#,
            ),
        ];
        for (name, status, body) in captured {
            let v = explain(status, body, name);
            assert!(
                !v.ok,
                "{name} answers a bad key with {status} and must be caught, got: {}",
                v.detail
            );
        }
    }

    #[test]
    fn google_and_xai_reject_with_400_and_are_still_caught() {
        // Verified live: both answer a bad key with 400, not 401. Trusting the
        // status alone would report a dead key as working.
        let g = explain(
            400,
            r#"{"error":{"message":"API key not valid."}}"#,
            "Google",
        );
        assert!(!g.ok, "Google 400 must be treated as a rejection");
        let x = explain(400, r#"{"error":"Incorrect API key provided."}"#, "xAI");
        assert!(!x.ok, "xAI 400 must be treated as a rejection");
    }

    #[test]
    fn a_400_about_the_throwaway_probe_id_still_proves_the_key() {
        // Several probes deliberately reference an id that cannot exist. The
        // request had to authenticate to get as far as being told so.
        assert!(explain(400, "unknown request id", "fal.ai").ok);
    }

    #[test]
    fn an_ambiguous_status_never_claims_the_key_works() {
        // The bug this guards: 404 used to map to success, so a bogus Black
        // Forest Labs key reported as valid.
        let v = explain(404, "", "Black Forest Labs");
        assert!(!v.ok);
        assert!(v.detail.contains("could not verify"), "got: {}", v.detail);
        assert!(v.detail.contains("may still be fine"));
    }

    #[test]
    fn local_needs_no_key_and_reports_what_it_found() {
        let v = validate(ProviderId::Local, "", None);
        // Whichever way detection goes, the message must name the ports so the
        // user knows what to start.
        if v.ok {
            assert!(v.detail.contains("ComfyUI") || v.detail.contains("Ollama"));
        } else {
            assert!(v.detail.contains("8188") && v.detail.contains("11434"));
        }
    }
}
