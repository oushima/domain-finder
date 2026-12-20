use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};

use serde_json::{Value, json};
use solaris_mcp::dictionaries::DictionaryStore;
use solaris_mcp::languages::world_languages;
use solaris_mcp::mcp::SolarisServer;
use solaris_mcp::patterns::{
    PatternRules, PositionRule, SoundFeel, WordOrigin, extract_explicit_tld, matches_rules,
    matches_sound_feel, sanitize_stem,
};
use solaris_mcp::similarity::{
    RemoteCloud, RemoteEntry, SimilarityAxis, compute_look_similarity, compute_sound_similarity,
    rank_similar_words, romanize_to_stem,
};
use solaris_mcp::suggest::{
    GenerateParams, find_domain_hacks, generate_candidates, score_candidate,
};

fn repo_dicts_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("public")
        .join("dicts")
}

#[test]
fn pattern_rules_enforce_all_combinations() {
    let rules = PatternRules {
        contains: vec!["r".to_string(), "la".to_string()],
        excludes: vec!["z".to_string()],
        starts_with: "so".to_string(),
        ends_with: "s".to_string(),
        positions: vec![
            PositionRule {
                index: 1,
                value: "s".to_string(),
            },
            PositionRule {
                index: 3,
                value: "la".to_string(),
            },
            PositionRule {
                index: -1,
                value: "s".to_string(),
            },
        ],
        min_length: 5,
        max_length: 8,
        single_word_only: true,
        letters_only: true,
        pronounceable_only: true,
        wildcard: "s?lar*".to_string(),
        ..PatternRules::default()
    };

    assert!(matches_rules("solaris", &rules, true));
    assert!(!matches_rules("solaris", &rules, false));
    assert!(!matches_rules("solarz", &rules, true));
    assert!(!matches_rules("polaris", &rules, true));
    assert_eq!(sanitize_stem("  Euphoria.COM "), "euphoria");
    assert_eq!(extract_explicit_tld("euphoria.nl").as_deref(), Some("nl"));

    // Grounded sound_feel keeps weighty classical words and rejects fairy/diminutive words
    assert!(matches_sound_feel("claude", SoundFeel::Grounded));
    assert!(matches_sound_feel("ecstasy", SoundFeel::Grounded));
    assert!(matches_sound_feel("invictus", SoundFeel::Grounded));
    assert!(!matches_sound_feel("sparkle", SoundFeel::Grounded));
    assert!(!matches_sound_feel("fluffie", SoundFeel::Grounded));
    assert!(!matches_sound_feel("lumielle", SoundFeel::Grounded));
}

#[test]
fn similarity_engine_ranks_look_sound_meaning_and_respects_language_scope() {
    assert!(
        compute_look_similarity("euphoria", "euforia")
            > compute_look_similarity("euphoria", "tractor")
    );
    assert_eq!(compute_sound_similarity("euphoria", "euforia"), 99);
    assert!(compute_sound_similarity("euphoria", "astoria") >= 60);

    assert_eq!(romanize_to_stem("たこうかん, takōkan"), "takokan");
    assert_eq!(romanize_to_stem("ευφορία"), "euforia");
    assert_eq!(romanize_to_stem("félicité"), "felicite");

    let mut dicts = HashMap::new();
    dicts.insert(
        "en".to_string(),
        vec![
            "gloria".to_string(),
            "astoria".to_string(),
            "euphonia".to_string(),
            "tractor".to_string(),
            "bliss".to_string(),
        ],
    );
    dicts.insert(
        "nl".to_string(),
        vec![
            "euforie".to_string(),
            "verrukking".to_string(),
            "fiets".to_string(),
        ],
    );
    dicts.insert(
        "it".to_string(),
        vec!["euforia".to_string(), "gioia".to_string()],
    );
    dicts.insert(
        "ja".to_string(),
        vec!["yuforia".to_string(), "kofuku".to_string()],
    );

    let cloud = RemoteCloud {
        meaning: vec![
            RemoteEntry {
                stem: "bliss".to_string(),
                score: 96,
                language: "en".to_string(),
            },
            RemoteEntry {
                stem: "verrukking".to_string(),
                score: 90,
                language: "nl".to_string(),
            },
            RemoteEntry {
                stem: "euforie".to_string(),
                score: 94,
                language: "nl".to_string(),
            },
            RemoteEntry {
                stem: "euforia".to_string(),
                score: 94,
                language: "it".to_string(),
            },
            RemoteEntry {
                stem: "kofuku".to_string(),
                score: 88,
                language: "ja".to_string(),
            },
        ],
        sound: vec![RemoteEntry {
            stem: "euphonia".to_string(),
            score: 89,
            language: "en".to_string(),
        }],
        look: vec![RemoteEntry {
            stem: "euphora".to_string(),
            score: 91,
            language: "en".to_string(),
        }],
    };

    let all_axes = [
        SimilarityAxis::Look,
        SimilarityAxis::Sound,
        SimilarityAxis::Meaning,
    ];
    let all = rank_similar_words("euphoria", &all_axes, &dicts, None, Some(&cloud), 20);
    assert!(
        all.iter()
            .any(|m| m.stem == "euforia" && m.matched_axes.len() == 3)
    );
    assert!(
        all.iter()
            .any(|m| m.stem == "bliss" && m.matched_axes.contains(&SimilarityAxis::Meaning))
    );
    assert!(!all.iter().any(|m| m.stem == "tractor"));

    let nl_ja: HashSet<String> = ["nl".to_string(), "ja".to_string()].into_iter().collect();
    let scoped = rank_similar_words(
        "euphoria",
        &all_axes,
        &dicts,
        Some(&nl_ja),
        Some(&cloud),
        20,
    );
    assert!(scoped.len() >= 3);
    assert!(
        scoped
            .iter()
            .all(|m| matches!(m.language.as_deref(), Some("nl" | "ja")))
    );
}

#[test]
fn dictionary_store_loads_all_78_languages_and_generates_candidates() {
    assert_eq!(world_languages().len(), 78);
    let store = DictionaryStore::discover(Some(repo_dicts_dir()));
    assert!(store.dicts_dir().is_some());

    let nl_words = store.load_language("nl");
    assert!(nl_words.len() >= 9000);

    let all_core = store.load_all_languages_core();
    assert_eq!(all_core.len(), 78);

    let dicts = store.load_for_scan(&["nl".to_string()]);
    let rules = PatternRules {
        starts_with: "v".to_string(),
        word_origin: WordOrigin::Dictionary,
        real_words_only: true,
        single_word_only: true,
        ..PatternRules::default()
    };
    let cands = generate_candidates(&GenerateParams {
        query: "",
        tones: &[],
        languages: &["nl".to_string()],
        rules: &rules,
        limit: 25,
        prefer_com_available: true,
        dictionaries: &dicts,
        dict_store: &store,
        similar_matches: &[],
    });
    assert_eq!(cands.len(), 25);
    assert!(
        cands
            .iter()
            .all(|c| c.stem.starts_with('v') && c.is_real_word)
    );

    let hacks = find_domain_hacks("studio");
    assert!(hacks.iter().any(|h| h.domain == "stud.io"));

    let (brand_score, _) = score_candidate(&cands[0], "com", "");
    assert!((15..=99).contains(&brand_score));
}

#[tokio::test]
async fn mcp_protocol_handles_initialize_tools_and_resources() {
    let server = SolarisServer::new(Some(repo_dicts_dir())).expect("server init");

    // 1. initialize
    let init_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-03-26" }
            })
            .to_string(),
        )
        .await
        .expect("initialize response");
    assert_eq!(init_resp["result"]["serverInfo"]["name"], "solaris-mcp");
    assert_eq!(init_resp["result"]["protocolVersion"], "2025-03-26");

    // 2. notifications/initialized returns None (no response on notification)
    let notif = server
        .handle_raw_message(
            &json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }).to_string(),
        )
        .await;
    assert!(notif.is_none());

    // 3. tools/list returns all 10 tools
    let tools_resp = server
        .handle_raw_message(
            &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }).to_string(),
        )
        .await
        .expect("tools/list response");
    let tools = tools_resp["result"]["tools"]
        .as_array()
        .expect("tools array");
    assert_eq!(tools.len(), 10);
    let search_schema = tools
        .iter()
        .find(|t| t["name"] == "search_domains")
        .expect("search_domains schema");
    assert!(
        search_schema["inputSchema"]["properties"]
            .get("definition_filter")
            .is_some(),
        "search_domains must expose definition_filter parity with Web App"
    );
    let sim_schema = tools
        .iter()
        .find(|t| t["name"] == "find_similar_words")
        .expect("find_similar_words schema");
    assert!(
        sim_schema["inputSchema"]["properties"]
            .get("definition_filter")
            .is_some(),
        "find_similar_words must expose definition_filter parity with Web App"
    );

    // 4. tools/call list_languages with filter + token-efficiency check (minified, zero structuredContent dup)
    let lang_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": { "name": "list_languages", "arguments": { "search": "dutch" } }
            })
            .to_string(),
        )
        .await
        .expect("list_languages response");
    assert_eq!(lang_resp["result"]["isError"], false);
    assert!(lang_resp["result"].get("structuredContent").is_none());
    let lang_text = lang_resp["result"]["content"][0]["text"]
        .as_str()
        .expect("compact text");
    assert!(!lang_text.contains('\n'), "output must be minified JSON");
    let lang_json: Value = serde_json::from_str(lang_text).expect("valid json");
    assert!(
        lang_json["languages"][0]
            .as_str()
            .expect("compact entry")
            .starts_with("nl:")
    );

    // Verify all 78 languages stay super compact (< 2.5 KB total)
    let all_langs_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 31,
                "method": "tools/call",
                "params": { "name": "list_languages", "arguments": {} }
            })
            .to_string(),
        )
        .await
        .expect("all languages response");
    let all_langs_text = all_langs_resp["result"]["content"][0]["text"]
        .as_str()
        .expect("all langs text");
    assert!(
        all_langs_text.len() < 2600,
        "all 78 languages payload too big: {} bytes",
        all_langs_text.len()
    );

    // 5. tools/call find_domain_hacks (offline)
    let hack_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "find_domain_hacks",
                    "arguments": { "word": "kanso", "check_availability": false }
                }
            })
            .to_string(),
        )
        .await
        .expect("find_domain_hacks response");
    let hack_json: Value = serde_json::from_str(
        hack_resp["result"]["content"][0]["text"]
            .as_str()
            .expect("hack text"),
    )
    .expect("hack json");
    assert_eq!(hack_json["hacks"][0], "kan.so");

    // 6. resources/read solaris://tlds
    let res_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "resources/read",
                "params": { "uri": "solaris://tlds" }
            })
            .to_string(),
        )
        .await
        .expect("resources/read response");
    let tld_text = res_resp["result"]["contents"][0]["text"]
        .as_str()
        .expect("tld json text");
    let parsed_tlds: Value = serde_json::from_str(tld_text).expect("valid json");
    assert!(parsed_tlds.as_array().expect("array").len() >= 20);

    // 7. Unknown tool returns JSON-RPC -32601 error
    let err_resp = server
        .handle_raw_message(
            &json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": { "name": "nonexistent_tool", "arguments": {} }
            })
            .to_string(),
        )
        .await
        .expect("error response");
    assert_eq!(err_resp["error"]["code"], -32601);
}

#[test]
fn stdio_binary_executes_real_mcp_handshake() {
    let bin = env!("CARGO_BIN_EXE_solaris-mcp");
    let mut child = Command::new(bin)
        .arg("--dicts-dir")
        .arg(repo_dicts_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("spawn solaris-mcp");

    let input = format!(
        "{}\n{}\n{}\n",
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05"}}),
        json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
        json!({"jsonrpc":"2.0","id":2,"method":"ping"})
    );
    child
        .stdin
        .as_mut()
        .expect("stdin")
        .write_all(input.as_bytes())
        .expect("write stdin");
    drop(child.stdin.take());

    let output = child.wait_with_output().expect("wait child");
    assert!(
        output.status.success(),
        "stderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );

    let stdout = String::from_utf8(output.stdout).expect("utf8 stdout");
    let lines: Vec<&str> = stdout.lines().filter(|l| !l.trim().is_empty()).collect();
    assert_eq!(lines.len(), 2);

    let r1: Value = serde_json::from_str(lines[0]).expect("r1 json");
    let r2: Value = serde_json::from_str(lines[1]).expect("r2 json");
    assert_eq!(r1["id"], 1);
    assert_eq!(r1["result"]["serverInfo"]["name"], "solaris-mcp");
    assert_eq!(r2["id"], 2);
    assert!(r2["result"].is_object());
}
