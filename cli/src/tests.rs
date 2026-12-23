use crate::cmds::{hook_lines, locate, route, wikilinks};
use crate::log::{self, Ctx, Event};
use crate::payload::{parse, parse_patch, shell_read, Action};
use crate::vault::{self, Config};
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

static N: AtomicUsize = AtomicUsize::new(0);

struct Tmp(PathBuf);
impl Tmp {
    fn new() -> Tmp {
        let d = std::env::temp_dir().join(format!(
            "agent-pulse-test-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ));
        fs::create_dir_all(&d).unwrap();
        Tmp(vault::canon(&d).unwrap())
    }
    /// A vault with the opt-in folder and some notes.
    fn vault() -> Tmp {
        let t = Tmp::new();
        fs::create_dir_all(t.0.join(".agent-pulse")).unwrap();
        for f in [
            "Notes/Atlas.md",
            "Notes/Beta.md",
            "Board.canvas",
            "Private/Diary.md",
            "a.txt",
            ".obsidian/app.md",
        ] {
            t.file(f, "x");
        }
        t
    }
    fn file(&self, rel: &str, text: &str) -> PathBuf {
        let p = self.0.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, text).unwrap();
        p
    }
    fn p(&self) -> &Path {
        &self.0
    }
    fn events(&self) -> Vec<Value> {
        fs::read_to_string(self.0.join(".agent-pulse/events.jsonl"))
            .unwrap_or_default()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect()
    }
}
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn acts(v: Value) -> Vec<(String, String)> {
    parse(&v)
        .actions
        .into_iter()
        .map(|a| (a.op.to_string(), a.path.unwrap_or_default()))
        .collect()
}
fn one(op: &str, p: &str) -> Vec<(String, String)> {
    vec![(op.into(), p.into())]
}

// ---------- payload shapes ----------

#[test]
fn claude_read_and_ids() {
    let v = json!({"hook_event_name":"PostToolUse","session_id":"s1","tool_name":"Read",
        "tool_input":{"file_path":"/v/Notes/Atlas.md"},"tool_response":{"type":"text"},"cwd":"/v"});
    let p = parse(&v);
    assert_eq!(p.session.as_deref(), Some("s1"));
    assert_eq!(p.sub, None);
    assert_eq!(p.cwd.as_deref(), Some("/v"));
    assert_eq!(acts(v), one("read", "/v/Notes/Atlas.md"));
}

#[test]
fn claude_subagent_edit_multiedit_and_create() {
    let v = json!({"session_id":"s","agent_id":"a1","agent_type":"Explore","tool_name":"Edit","tool_input":{"file_path":"x.md"}});
    let p = parse(&v);
    assert_eq!(
        (p.sub.as_deref(), p.sub_type.as_deref()),
        (Some("a1"), Some("Explore"))
    );
    assert_eq!(acts(v), one("write", "x.md"));
    let m = json!({"tool_name":"MultiEdit","tool_input":{"edits":[{"file_path":"a.md"},{"file_path":"b.md"},{"file_path":"a.md"}]}});
    assert_eq!(
        acts(m),
        vec![
            ("write".into(), "a.md".into()),
            ("write".into(), "b.md".into())
        ]
    );
    let w = json!({"tool_name":"Write","tool_input":{"file_path":"n.md"},"tool_response":{"type":"create"}});
    assert_eq!(acts(w), one("create", "n.md"));
    let nb = json!({"tool_name":"NotebookEdit","tool_input":{"notebook_path":"n.md"}});
    assert_eq!(acts(nb), one("write", "n.md"));
}

#[test]
fn subagent_lifecycle() {
    let s = json!({"hook_event_name":"SubagentStart","session_id":"s","agent_id":"a9","agent_type":"Explore"});
    let p = parse(&s);
    assert_eq!(
        p.actions,
        vec![Action {
            op: "start",
            path: None,
            from: None,
            tool: None
        }]
    );
    assert_eq!(p.sub.as_deref(), Some("a9"));
    let e = json!({"hook_event_name":"SubagentStop","session_id":"s","agent_id":"a9"});
    assert_eq!(parse(&e).actions[0].op, "stop");
    // Kimi: name only, no id
    let k = json!({"hook_event_name":"SubagentStart","session_id":"s","agent_name":"coder"});
    assert_eq!(parse(&k).sub.as_deref(), Some("coder"));
}

#[test]
fn failed_tool_calls_are_ignored() {
    for r in [
        json!({"is_error":true}),
        json!({"success":false}),
        json!({"exit_code":1}),
        json!({"resultType":"failure"}),
    ] {
        let v = json!({"tool_name":"Read","tool_input":{"file_path":"a.md"},"tool_response":r});
        assert!(parse(&v).actions.is_empty(), "{v}");
    }
    let v = json!({"tool_name":"Read","tool_input":{"file_path":"a.md"},"error":"boom"});
    assert!(parse(&v).actions.is_empty());
}

#[test]
fn qwen_crush_droid_iflow_gemini_kimi() {
    assert_eq!(
        acts(json!({"tool_name":"read_file","tool_input":{"file_path":"a.md"},"session_id":"q"})),
        one("read", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"view","tool_input":{"file_path":"a.md"}})),
        one("read", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"Create","tool_input":{"file_path":"a.md"}})),
        one("write", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"replace","tool_input":{"file_path":"a.md"}})),
        one("write", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"read_file","tool_input":{"absolute_path":"/v/a.md"}})),
        one("read", "/v/a.md")
    );
    let many = json!({"tool_name":"read_many_files","tool_input":{"paths":["a.md","b.md"]}});
    assert_eq!(acts(many).len(), 2);
    assert_eq!(
        acts(json!({"tool_name":"ReadFile","tool_input":{"path":"a.md"}})),
        one("read", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"StrReplaceFile","tool_input":{"path":"a.md"}})),
        one("write", "a.md")
    );
    assert_eq!(
        acts(json!({"tool_name":"Delete","tool_input":{"file_path":"a.md"}})),
        one("delete", "a.md")
    );
}

#[test]
fn droid_subagent_session() {
    let v = json!({"hook_event_name":"SubagentStop","session_id":"child","calling_session_id":"parent"});
    let p = parse(&v);
    assert_eq!(
        (p.session.as_deref(), p.sub.as_deref()),
        (Some("parent"), Some("child"))
    );
}

#[test]
fn search_tools_are_ignored() {
    for t in [
        "Grep",
        "Glob",
        "search_file_content",
        "LS",
        "list_directory",
        "find_files",
        "WebFetch",
    ] {
        assert!(
            acts(json!({"tool_name":t,"tool_input":{"path":"a.md","pattern":"x"}})).is_empty(),
            "{t}"
        );
    }
    assert_eq!(
        acts(json!({"tool_name":"mcp__filesystem__read_text_file","tool_input":{"path":"a.md"}})),
        one("read", "a.md")
    );
}

#[test]
fn codex_apply_patch_shapes() {
    let patch = "*** Begin Patch\n*** Add File: Notes/New.md\n+hi\n*** Update File: Notes/Atlas.md\n@@\n-a\n+b\n*** Delete File: Old.md\n*** Update File: A.md\n*** Move to: B.md\n@@\n-x\n+y\n*** End Patch";
    let expect = vec![
        Action {
            op: "create",
            path: Some("Notes/New.md".into()),
            from: None,
            tool: Some("apply_patch".into()),
        },
        Action {
            op: "write",
            path: Some("Notes/Atlas.md".into()),
            from: None,
            tool: Some("apply_patch".into()),
        },
        Action {
            op: "delete",
            path: Some("Old.md".into()),
            from: None,
            tool: Some("apply_patch".into()),
        },
        Action {
            op: "rename",
            path: Some("B.md".into()),
            from: Some("A.md".into()),
            tool: Some("apply_patch".into()),
        },
    ];
    assert_eq!(parse_patch(patch, "apply_patch"), expect);
    assert_eq!(
        parse(&json!({"tool_name":"apply_patch","tool_input":{"command":patch}})).actions,
        expect
    );
    assert_eq!(
        parse(&json!({"tool_name":"apply_patch","tool_input":{"command":["apply_patch", patch]}}))
            .actions,
        expect
    );
    assert_eq!(
        parse(&json!({"tool_name":"apply_patch","tool_input":{"patch":patch}}))
            .actions
            .len(),
        4
    );
    assert_eq!(
        parse(&json!({"tool_name":"apply_patch","tool_input":patch}))
            .actions
            .len(),
        4
    );
    let heredoc = format!("apply_patch <<'EOF'\n{patch}\nEOF");
    assert_eq!(
        parse(&json!({"tool_name":"exec_command","tool_input":{"cmd":heredoc}}))
            .actions
            .len(),
        4
    );
    // "Move to" only applies right after "Update File"
    assert_eq!(
        parse_patch("*** Add File: a.md\n*** Move to: b.md", "p")[0].op,
        "create"
    );
    // CRLF patches
    assert_eq!(
        parse_patch("*** Update File: a.md\r\n*** Move to: b.md\r\n", "p")[0]
            .from
            .as_deref(),
        Some("a.md")
    );
}

#[test]
fn codex_shell_reads() {
    let ok = json!({"stdout":"# Atlas","exit_code":0});
    let v = json!({"tool_name":"Bash","tool_input":{"command":"cat Notes/Atlas.md"},"tool_response":ok});
    assert_eq!(acts(v), one("read", "Notes/Atlas.md"));
    let v = json!({"tool_name":"exec_command","tool_input":{"cmd":"Get-Content -Raw 'Notes/Atlas.md'","workdir":"/v"},"tool_response":"Exit code: 0\nOutput:\n# Atlas"});
    let p = parse(&v);
    assert_eq!(p.cwd.as_deref(), Some("/v"));
    assert_eq!(p.actions[0].path.as_deref(), Some("Notes/Atlas.md"));
    let arr =
        json!({"tool_name":"shell","tool_input":{"command":["bash","-lc","head -n 20 a.md"]}});
    assert_eq!(acts(arr), one("read", "a.md"));
    let pw = json!({"tool_name":"shell","tool_input":{"command":["pwsh","-NoProfile","-Command","gc a.md"]}});
    assert_eq!(acts(pw), one("read", "a.md"));
    for bad in [
        json!({"stdout":"cat: a.md: No such file"}),
        json!("Exit code: 1\nOutput:\nerror"),
        json!({"output":"Get-Content: Cannot find path"}),
        json!({"session_id":"bg1"}),
    ] {
        let v = json!({"tool_name":"Bash","tool_input":{"command":"cat a.md"},"tool_response":bad});
        assert!(parse(&v).actions.is_empty(), "{v}");
    }
    let v = json!({"tool_name":"Bash","tool_input":{"command":"rm a.md"}});
    assert!(parse(&v).actions.is_empty());
}

#[test]
fn shell_read_positive() {
    let cases = [
        ("cat a.md", "a.md"),
        ("cat -n a.md", "a.md"),
        ("cat -- a.md", "a.md"),
        ("/usr/bin/cat a.md", "a.md"),
        ("type a.md", "a.md"),
        ("type.exe a.md", "a.md"),
        ("Get-Content -Raw a.md", "a.md"),
        (
            "Get-Content -LiteralPath 'My Note.md' -Encoding utf8",
            "My Note.md",
        ),
        ("gc -TotalCount 5 \"My Note.md\"", "My Note.md"),
        ("gc -Tail 10 a.md", "a.md"),
        ("head -n 20 a.md", "a.md"),
        ("head -20 a.md", "a.md"),
        ("head -n20 a.md", "a.md"),
        ("tail -n +5 a.md", "a.md"),
        ("tail --lines=5 a.md", "a.md"),
        ("less a.md", "a.md"),
        ("more a.md", "a.md"),
        ("bat --plain a.md", "a.md"),
        ("bat -r 1:20 a.md", "a.md"),
        ("bat --paging=never a.md", "a.md"),
        ("sed -n '1,40p' a.md", "a.md"),
        ("sed -n 5p a.md", "a.md"),
        ("cat 'C:\\Vault\\My Note.md'", "C:\\Vault\\My Note.md"),
        ("  cat a.md  ", "a.md"),
    ];
    for (cmd, want) in cases {
        assert_eq!(shell_read(cmd).as_deref(), Some(want), "{cmd}");
    }
}

#[test]
fn shell_read_negative() {
    let cases = [
        "cat a.md | head",
        "cat a.md > b.md",
        "cat a.md >> b.md",
        "cat < a.md",
        "cat a.md 2>/dev/null",
        "cat *.md",
        "cat a?.md",
        "cat [ab].md",
        "cat a.md b.md",
        "head -n 5 a.md b.md",
        "cat a.md; rm b.md",
        "cat a.md && rm b.md",
        "cat a.md || true",
        "type a.md & del a.md",
        "cat a.md\nrm b.md",
        "cat $HOME/a.md",
        "cat %USERPROFILE%\\a.md",
        "cat `echo a.md`",
        "cat $(echo a.md)",
        "cat \"a.md",
        "cat",
        "cat -",
        "cat --",
        "rm a.md",
        "python a.md",
        "echo hi",
        "sed -i 's/a/b/' a.md",
        "sed -n 's/x/y/p' a.md",
        "sed -n '1,2,3p' a.md",
        "sed '1p' a.md",
        "gc a.md,b.md",
        "Get-Content -Wait a.md",
        "Get-Content -Tot 5 a.md",
        "cat --show-all=$x a.md",
        "cat -Xyz1 a.md",
        "head -n '5;rm' a.md",
        "bash -c 'cat a.md'",
        "& cat a.md",
        "cat {a,b}.md",
        "cat !$",
    ];
    for cmd in cases {
        assert_eq!(shell_read(cmd), None, "{cmd:?}");
    }
    assert_eq!(shell_read(&format!("cat {}", "a".repeat(4000))), None);
}

#[test]
fn antigravity_shape() {
    let v = json!({"hook_event_name":"PostToolUse","conversationId":"c2","rootConversationId":"c1",
        "toolCall":{"name":"view_file","args":{"AbsolutePath":"/v/a.md"}}});
    let p = parse(&v);
    assert_eq!(
        (p.session.as_deref(), p.sub.as_deref()),
        (Some("c1"), Some("c2"))
    );
    assert_eq!(p.actions[0].path.as_deref(), Some("/v/a.md"));
    assert_eq!(p.actions[0].op, "read");
    let main = json!({"conversationId":"c1","rootConversationId":"c1","tool_name":"write_file","toolCall":{"args":{"Path":"a.md"}}});
    let p = parse(&main);
    assert_eq!(p.sub, None);
    assert_eq!(p.actions[0].op, "write");
    let t = json!({"toolCall":{"name":"write_to_file","args":{"TargetFile":"a.md"}}});
    assert_eq!(acts(t), one("write", "a.md"));
}

#[test]
fn cursor_shape() {
    let r = json!({"hook_event_name":"beforeReadFile","file_path":"/v/a.md","conversation_id":"cv","content":"secret"});
    let p = parse(&r);
    assert_eq!(p.session.as_deref(), Some("cv"));
    assert_eq!(acts(r), one("read", "/v/a.md"));
    assert_eq!(
        acts(json!({"hook_event_name":"afterFileEdit","file_path":"a.md","edits":[]})),
        one("write", "a.md")
    );
    let s = json!({"hook_event_name":"subagentStart","conversation_id":"x","parent_conversation_id":"cv","subagent_id":"sa","subagent_type":"explore"});
    let p = parse(&s);
    assert_eq!(p.actions[0].op, "start");
    assert_eq!(
        (p.sub.as_deref(), p.sub_type.as_deref()),
        (Some("sa"), Some("explore"))
    );
    let ws =
        json!({"hook_event_name":"beforeReadFile","file_path":"a.md","workspace_roots":["/w"]});
    assert_eq!(parse(&ws).cwd.as_deref(), Some("/w"));
}

#[test]
fn copilot_shape() {
    let v = json!({"sessionId":"cp","agentId":"ag","agentType":"task","toolName":"view","toolArgs":"{\"path\":\"/v/a.md\"}",
        "toolResult":{"resultType":"success"}});
    let p = parse(&v);
    assert_eq!(
        (
            p.session.as_deref(),
            p.sub.as_deref(),
            p.sub_type.as_deref()
        ),
        (Some("cp"), Some("ag"), Some("task"))
    );
    assert_eq!(acts(v), one("read", "/v/a.md"));
    assert_eq!(
        acts(json!({"toolName":"edit","toolArgs":{"filePath":"a.md"}})),
        one("write", "a.md")
    );
}

#[test]
fn opencode_shape() {
    let v = json!({"tool":"read","sessionID":"oc","args":{"filePath":"/v/a.md"},"cwd":"/v"});
    let p = parse(&v);
    assert_eq!(p.session.as_deref(), Some("oc"));
    assert_eq!(acts(v), one("read", "/v/a.md"));
    assert_eq!(
        acts(json!({"tool":"edit","args":{"filePath":"a.md"}})),
        one("write", "a.md")
    );
}

#[test]
fn generic_fallback_and_garbage() {
    assert!(acts(json!({"hook_event_name":"SessionStart","session_id":"s"})).is_empty());
    assert!(acts(json!([1, 2])).is_empty());
    assert!(acts(json!({"tool_name":"Read"})).is_empty());
    assert!(acts(json!({"tool_name":"Read","tool_input":{"file_path":42}})).is_empty());
    assert_eq!(
        acts(json!({"event":"fileRead","path":"a.md"})),
        one("read", "a.md")
    );
}

// ---------- path safety ----------

fn cfg() -> Config {
    Config::default()
}

#[test]
fn locate_basic_and_filters() {
    let t = Tmp::vault();
    let vs = vec![t.0.clone()];
    let abs = t.p().join("Notes/Atlas.md");
    assert_eq!(
        locate(abs.to_str().unwrap(), Path::new("/"), &vs, true)
            .unwrap()
            .1,
        "Notes/Atlas.md"
    );
    assert_eq!(
        locate("Notes/Atlas.md", t.p(), &vs, true).unwrap().1,
        "Notes/Atlas.md"
    );
    assert_eq!(
        locate("Board.canvas", t.p(), &vs, true).unwrap().1,
        "Board.canvas"
    );
    assert!(locate("a.txt", t.p(), &vs, true).is_none(), "extension");
    assert!(
        locate(".obsidian/app.md", t.p(), &vs, true).is_none(),
        "dot dir"
    );
    assert!(
        locate("Notes/Missing.md", t.p(), &vs, true).is_none(),
        "read needs an existing file"
    );
    assert_eq!(
        locate("Notes/Gone.md", t.p(), &vs, false).unwrap().1,
        "Notes/Gone.md"
    );
    assert!(locate("Notes", t.p(), &vs, false).is_none(), "directory");
}

#[test]
fn traversal_unc_dollar_rejected() {
    let t = Tmp::vault();
    let vs = vec![t.0.clone()];
    let inner = t.p().join("Notes");
    for raw in [
        "../Notes/Atlas.md",
        "Notes/../Notes/Atlas.md",
        "Notes\\..\\Notes\\Atlas.md",
        "\\\\server\\share\\a.md",
        "//server/share/a.md",
        "\\\\?\\UNC\\server\\share\\a.md",
        "$HOME/Notes/Atlas.md",
        "Notes/$x.md",
        "",
    ] {
        assert!(locate(raw, &inner, &vs, false).is_none(), "{raw}");
        assert!(locate(raw, t.p(), &vs, false).is_none(), "{raw}");
    }
}

#[test]
fn outside_vault_rejected() {
    let t = Tmp::vault();
    let other = Tmp::new();
    let f = other.file("x.md", "x");
    assert!(locate(f.to_str().unwrap(), t.p(), std::slice::from_ref(&t.0), true).is_none());
    // a sibling folder whose name starts with the vault name
    let sib = PathBuf::from(format!("{}-evil", t.p().display()));
    fs::create_dir_all(&sib).unwrap();
    fs::write(sib.join("a.md"), "x").unwrap();
    assert!(locate(
        sib.join("a.md").to_str().unwrap(),
        t.p(),
        std::slice::from_ref(&t.0),
        true
    )
    .is_none());
    let _ = fs::remove_dir_all(sib);
}

#[test]
fn nested_vault_picks_innermost() {
    let outer = Tmp::vault();
    let inner = outer.p().join("Inner");
    fs::create_dir_all(inner.join(".agent-pulse")).unwrap();
    fs::write(inner.join("n.md"), "x").unwrap();
    let vs = vec![outer.0.clone(), inner.clone()];
    let (v, rel) = locate("Inner/n.md", outer.p(), &vs, true).unwrap();
    assert!(vault::same_path(&v, &inner));
    assert_eq!(rel, "n.md");
}

#[test]
fn symlink_escape_rejected() {
    let t = Tmp::vault();
    let other = Tmp::new();
    let target = other.file("secret.md", "x");
    let link = t.p().join("Notes/link.md");
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(&target, &link).is_ok();
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_file(&target, &link).is_ok();
    if !made {
        eprintln!("symlink creation not permitted here; skipping");
        return;
    }
    assert!(locate("Notes/link.md", t.p(), std::slice::from_ref(&t.0), true).is_none());
}

#[test]
fn excludes_and_extensions_config() {
    let t = Tmp::vault();
    t.file("Work/my-Secret-plan.md", "x");
    t.file("Public/a.md", "x");
    t.file(
        ".agent-pulse/config.json",
        r#"{"exclude":["private/**","*secret*"],"extensions":[".MD"]}"#,
    );
    let vs = vec![t.0.clone()];
    assert!(locate("Private/Diary.md", t.p(), &vs, true).is_none());
    assert!(locate("Work/my-Secret-plan.md", t.p(), &vs, true).is_none());
    assert!(
        locate("Board.canvas", t.p(), &vs, true).is_none(),
        "extensions override"
    );
    assert!(locate("Public/a.md", t.p(), &vs, true).is_some());
    t.file(".agent-pulse/config.json", "{not json");
    assert!(
        locate("Public/a.md", t.p(), &vs, true).is_none(),
        "malformed config fails closed"
    );
    t.file(".agent-pulse/config.json", r#"{"exclude":"Private/**"}"#);
    assert!(
        locate("Public/a.md", t.p(), &vs, true).is_none(),
        "wrong type fails closed"
    );
}

#[test]
fn glob_rules() {
    let ex = |p: &str, rel: &str| vault::excluded(p, &rel.to_lowercase());
    assert!(ex("Private/**", "Private/a.md"));
    assert!(ex("Private/**", "private/x/y/a.md"));
    assert!(!ex("Private/**", "Public/a.md"));
    assert!(ex("Private/", "Private/a.md"));
    assert!(
        ex("Private", "x/Private/a.md"),
        "bare name matches any segment"
    );
    assert!(ex("*secret*", "a/b/TopSecret.md"));
    assert!(ex("**/draft-*.md", "draft-1.md"), "**/ matches zero dirs");
    assert!(ex("**/draft-*.md", "a/b/draft-1.md"));
    assert!(ex("a/**/b.md", "a/b.md"));
    assert!(ex("a/**/b.md", "a/x/y/b.md"));
    assert!(!ex("a/*.md", "a/x/b.md"), "* stays in one segment");
    assert!(ex("a/?.md", "a/b.md"));
    assert!(!ex("a/?.md", "a/bc.md"));
    assert!(
        ex("Daily/2026", "Daily/2026/01.md"),
        "dir pattern covers children"
    );
    assert!(ex("Daily\\2026\\**", "Daily/2026/01.md"));
    assert!(!ex("", "a.md"));
    let mut c = cfg();
    assert!(vault::allowed(&["a.MD".into()], &c));
    assert!(!vault::allowed(&["README".into()], &c));
    c.extensions = vec!["md".into()];
    assert!(!vault::allowed(&["b.canvas".into()], &c));
}

#[test]
fn verbatim_and_case() {
    let t = Tmp::vault();
    let vs = vec![t.0.clone()];
    let abs = t.p().join("Notes/Atlas.md");
    let verb = format!(r"\\?\{}", abs.display());
    if cfg!(windows) {
        assert_eq!(locate(&verb, t.p(), &vs, true).unwrap().1, "Notes/Atlas.md");
        let upper = abs.to_string_lossy().to_uppercase();
        assert!(
            locate(&upper, t.p(), &vs, true).is_some(),
            "case-insensitive on Windows"
        );
        let vault_upper = PathBuf::from(t.p().to_string_lossy().to_uppercase());
        assert!(vault::rel_inside(&vault_upper, &abs).is_some());
        assert!(
            locate(&format!("{}:stream", abs.display()), t.p(), &vs, false).is_none(),
            "ADS"
        );
    }
    assert_eq!(
        vault::strip_verbatim(PathBuf::from(r"\\?\C:\x")),
        PathBuf::from(r"C:\x")
    );
    assert_eq!(
        vault::strip_verbatim(PathBuf::from(r"\\?\UNC\srv\share")),
        PathBuf::from(r"\\srv\share")
    );
}

// ---------- writer ----------

fn ctx() -> Ctx {
    Ctx {
        agent: "claude".into(),
        ..Ctx::default()
    }
}
fn ev(op: &str, p: &str) -> Event {
    Event {
        op: op.into(),
        path: Some(p.into()),
        from: None,
        tool: None,
    }
}

#[test]
fn opt_in_and_paused() {
    let t = Tmp::new();
    assert!(log::append(t.p(), "{}").is_err(), "no opt-in folder");
    assert!(!t.p().join(".agent-pulse").exists());
    fs::create_dir_all(t.p().join(".agent-pulse")).unwrap();
    log::append(t.p(), &log::line(&ctx(), &ev("read", "a.md"), 1)).unwrap();
    assert_eq!(t.events().len(), 1);
    t.file(".agent-pulse/paused", "");
    assert_eq!(log::append(t.p(), "{}"), Err("paused".into()));
    assert_eq!(t.events().len(), 1);
}

#[test]
fn rotation_at_512k() {
    let t = Tmp::vault();
    let log_file = t.p().join(".agent-pulse/events.jsonl");
    let big = "x".repeat(log::ROTATE_AT as usize);
    fs::write(&log_file, &big).unwrap();
    log::append(t.p(), &log::line(&ctx(), &ev("read", "a.md"), 1)).unwrap();
    assert_eq!(
        fs::metadata(t.p().join(".agent-pulse/events.1.jsonl"))
            .unwrap()
            .len(),
        log::ROTATE_AT
    );
    assert_eq!(t.events().len(), 1);
    // under the cap: plain append, no rotation
    log::append(t.p(), &log::line(&ctx(), &ev("read", "b.md"), 2)).unwrap();
    assert_eq!(t.events().len(), 2);
}

#[test]
fn linked_log_refused() {
    let t = Tmp::vault();
    let other = Tmp::new();
    let outside = other.file("hijack.jsonl", "");
    let log_file = t.p().join(".agent-pulse/events.jsonl");
    fs::hard_link(&outside, &log_file).unwrap();
    assert!(log::append(t.p(), "{}").is_err(), "hard link");
    assert_eq!(fs::read_to_string(&outside).unwrap(), "");
    fs::remove_file(&log_file).unwrap();
    #[cfg(unix)]
    let made = std::os::unix::fs::symlink(&outside, &log_file).is_ok();
    #[cfg(windows)]
    let made = std::os::windows::fs::symlink_file(&outside, &log_file).is_ok();
    if made {
        assert!(log::append(t.p(), "{}").is_err(), "symlink");
        assert_eq!(fs::read_to_string(&outside).unwrap(), "");
    }
}

#[test]
fn hashing_and_line_format() {
    assert_eq!(log::hash_id("abc"), "ba7816bf8f01");
    assert_eq!(log::agent_id("Claude"), "claude");
    assert_eq!(log::agent_id("bad agent!"), "unknown");
    assert_eq!(log::agent_id(&"a".repeat(33)), "unknown");
    let c = Ctx {
        agent: "codex".into(),
        session: Some(log::hash_id("s")),
        sub: Some("ab".into()),
        sub_type: Some("Explore".into()),
        model: Some("m".into()),
    };
    let e = Event {
        op: "rename".into(),
        path: Some("b \"q\".md".into()),
        from: Some("a.md".into()),
        tool: Some("apply_patch".into()),
    };
    let v: Value = serde_json::from_str(&log::line(&c, &e, 1766246400123)).unwrap();
    assert_eq!(v["v"], 1);
    assert_eq!(v["ts"], 1766246400123u64);
    assert_eq!(v["agent"], "codex");
    assert_eq!(v["session"].as_str().unwrap().len(), 12);
    assert_eq!(v["subType"], "Explore");
    assert_eq!(v["path"], "b \"q\".md");
    assert_eq!(v["from"], "a.md");
    let bare: Value = serde_json::from_str(&log::line(
        &ctx(),
        &Event {
            op: "start".into(),
            path: None,
            from: None,
            tool: None,
        },
        5,
    ))
    .unwrap();
    assert!(bare.get("path").is_none() && bare.get("session").is_none());
}

// ---------- end to end ----------

#[test]
fn hook_end_to_end() {
    let t = Tmp::vault();
    let vs = vec![t.0.clone()];
    let abs = t.p().join("Notes/Atlas.md");
    let payload = json!({"hook_event_name":"PostToolUse","session_id":"raw-session","agent_id":"sub-1","agent_type":"Explore",
        "tool_name":"Read","tool_input":{"file_path":abs},"model":"claude-opus"});
    let lines = hook_lines(
        payload.to_string().as_bytes(),
        "claude",
        &vs,
        Path::new("/"),
        42,
    );
    assert_eq!(lines.len(), 1);
    let v: Value = serde_json::from_str(&lines[0].1).unwrap();
    assert_eq!(v["path"], "Notes/Atlas.md");
    assert_eq!(v["session"], log::hash_id("raw-session"));
    assert_eq!(v["sub"], log::hash_id("sub-1"));
    assert_eq!(v["tool"], "Read");
    assert_eq!(v["model"], "claude-opus");
    assert!(
        !lines[0].1.contains(&*t.p().to_string_lossy()),
        "no absolute paths"
    );
    // relative path + payload cwd, with a UTF-8 BOM
    let rel = json!({"tool_name":"Read","tool_input":{"file_path":"Notes/Beta.md"},"cwd":t.p()});
    let mut bytes = b"\xEF\xBB\xBF".to_vec();
    bytes.extend(rel.to_string().as_bytes());
    assert_eq!(
        hook_lines(&bytes, "claude", &vs, Path::new("/"), 1).len(),
        1
    );
    assert!(hook_lines(b"not json", "claude", &vs, Path::new("/"), 1).is_empty());
}

#[test]
fn route_lifecycle_and_rename() {
    let a = Tmp::vault();
    let b = Tmp::vault();
    let vs = vec![a.0.clone(), b.0.clone()];
    let start = [Action {
        op: "start",
        path: None,
        from: None,
        tool: None,
    }];
    let r = route(&start, &vs, &b.p().join("Notes"));
    assert_eq!(r.len(), 1);
    assert!(vault::same_path(&r[0].0, b.p()));
    assert_eq!(
        route(&start, &vs, Path::new("/")).len(),
        2,
        "outside any vault → all vaults"
    );

    b.file("Notes/Moved.md", "x");
    let mv = [Action {
        op: "rename",
        path: Some("Notes/Moved.md".into()),
        from: Some("Notes/Old.md".into()),
        tool: None,
    }];
    let r = route(&mv, &vs, b.p());
    assert_eq!(
        (r[0].1.path.as_deref(), r[0].1.from.as_deref()),
        (Some("Notes/Moved.md"), Some("Notes/Old.md"))
    );
    let hide = [Action {
        op: "rename",
        path: Some("Private/X.md".into()),
        from: Some("Notes/Old.md".into()),
        tool: None,
    }];
    b.file(".agent-pulse/config.json", r#"{"exclude":["Private/**"]}"#);
    let r = route(&hide, &vs, b.p());
    assert_eq!(
        (r[0].1.op.as_str(), r[0].1.path.as_deref()),
        ("delete", Some("Notes/Old.md"))
    );
}

#[test]
fn wikilink_parsing() {
    let l = wikilinks("See [[Atlas]] and [[Notes/Beta|b]] or [[Gamma#Head]] [[]] [[ x ]]");
    assert_eq!(l, vec!["Atlas", "Notes/Beta", "Gamma", "x"]);
}

#[test]
fn glob_edge_cases_and_no_blowup() {
    let ex = |p: &str, rel: &str| vault::excluded(p, &rel.to_lowercase());
    assert!(!ex("**/b.md", "xb.md"), "**/ must stay on segment boundary");
    assert!(ex("**/b.md", "b.md"));
    assert!(ex("**/b.md", "a/b.md"));
    assert!(!ex("a*b", "a/b"));
    assert!(ex("*özel*", "notlar/Özel Günlük.md"));
    // Pathological input that would blow up exponential recursion
    let pat = "*a*a*a*a*a*a*a*a*b";
    let input = format!("{}{}", "a".repeat(60), "c");
    assert!(!ex(pat, &input));
}

#[test]
fn json_escape_control_and_unicode() {
    let c = Ctx {
        agent: "antigravity".into(),
        session: None,
        sub: None,
        sub_type: None,
        model: Some("gemini\tpro\x07".into()),
    };
    let e = Event {
        op: "write".into(),
        path: Some("Notes/Şeker \\ \"Test\".md".into()),
        from: None,
        tool: Some("edit\nfile".into()),
    };
    let raw = log::line(&c, &e, 1798052000000);
    let v: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(v["path"], "Notes/Şeker \\ \"Test\".md");
    assert_eq!(v["tool"], "edit\nfile");
    assert_eq!(v["model"], "gemini\tpro\x07");
}

#[test]
fn config_limits_prune_and_stats() {
    let t = Tmp::vault();
    t.file(
        ".agent-pulse/config.json",
        r#"{"retentionHours": 1, "maxBytes": 65536}"#,
    );
    let cfg = vault::load_config(t.p()).unwrap();
    assert_eq!(cfg.retention_hours, Some(1.0));
    assert_eq!(cfg.max_bytes, Some(65536));

    let now: u128 = 1_800_000_000_000;
    let old_ts = now - 2 * 3_600_000;
    let new_ts = now - 10 * 60_000;
    let old_line = log::line(&ctx(), &ev("read", "old.md"), old_ts);
    let new_line = log::line(&ctx(), &ev("write", "new.md"), new_ts);
    t.file(".agent-pulse/events.1.jsonl", &format!("{old_line}\n"));
    t.file(".agent-pulse/events.jsonl", &format!("{new_line}\n"));

    let st = log::storage_stats(t.p());
    assert_eq!(st.event_lines, 2);
    assert!(st.events_bytes > 0 && st.rotated_bytes > 0);
    assert_eq!(st.total_bytes, st.events_bytes + st.rotated_bytes);

    let rep = log::prune_vault(t.p(), Some(1.0), Some(65536), now).unwrap();
    assert_eq!(rep.removed_lines, 1);
    assert_eq!(rep.kept_lines, 1);
    assert!(!t.p().join(".agent-pulse/events.1.jsonl").exists());
    assert_eq!(t.events().len(), 1);
    assert_eq!(t.events()[0]["path"], "new.md");
}

#[test]
fn prune_enforces_max_bytes() {
    let t = Tmp::vault();
    let now: u128 = 1_800_000_000_000;
    let mut lines = Vec::new();
    for i in 0..800 {
        let name = format!("note-{i:04}-padding-to-exceed-cap-limit.md");
        lines.push(log::line(&ctx(), &ev("read", &name), now - 1000 + i));
    }
    t.file(
        ".agent-pulse/events.jsonl",
        &format!("{}\n", lines.join("\n")),
    );
    let rep = log::prune_vault(t.p(), Some(24.0), Some(32 * 1024), now).unwrap();
    assert!(rep.removed_lines > 0);
    assert!(rep.bytes_after <= 32 * 1024);
    assert!(t.events().last().unwrap()["path"]
        .as_str()
        .unwrap()
        .contains("note-0799"));
}
