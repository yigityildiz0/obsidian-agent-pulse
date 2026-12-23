//! Subcommands.

use crate::payload::{self, Action, Parsed};
use crate::{log, vault, Args};
use serde_json::{json, Value};
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

const MAX_STDIN: u64 = 4 * 1024 * 1024;
const OPS: &[&str] = &[
    "read", "write", "create", "delete", "rename", "search", "start", "stop",
];

pub fn debug(msg: impl std::fmt::Display) {
    if std::env::var_os("AGENT_PULSE_DEBUG").is_some_and(|v| v == "1") {
        eprintln!("agent-pulse: {msg}");
    }
}

pub fn run(cmd: &str, a: &Args) -> Result<(), String> {
    match cmd {
        "emit" => emit(a),
        "register" => register(a),
        "unregister" => unregister(a),
        "vaults" => list_vaults(),
        "snippet" => snippet(a),
        "doctor" => doctor(),
        "stats" => stats(a),
        "prune" => prune(a),
        "demo" => demo(a),
        _ => Err(format!("unknown command '{cmd}' (see --help)")),
    }
}

// ---------- hook ----------

pub fn hook(argv: &[String]) {
    let a = match Args::parse(argv) {
        Ok(a) => a,
        Err(e) => return debug(e),
    };
    let agent = a.get("agent").unwrap_or("unknown");
    let mut buf = Vec::new();
    if std::io::stdin()
        .lock()
        .take(MAX_STDIN + 1)
        .read_to_end(&mut buf)
        .is_err()
        || buf.len() as u64 > MAX_STDIN
    {
        return debug("stdin unreadable or over 4 MiB");
    }
    let vaults = vault::collect(&a.all("vault"));
    if vaults.is_empty() {
        return debug("no registered vaults");
    }
    let cwd = std::env::current_dir().unwrap_or_default();
    for (v, line) in hook_lines(&buf, agent, &vaults, &cwd, log::now_ms()) {
        let cfg = vault::load_config(&v);
        let (hours, max_bytes) = cfg
            .as_ref()
            .map(|c| (c.retention_hours, c.max_bytes))
            .unwrap_or((None, None));
        if let Err(e) = log::append_with_limits(&v, &line, hours, max_bytes) {
            debug(format!("{}: {e}", v.display()));
        }
    }
}

pub fn hook_lines(
    input: &[u8],
    agent: &str,
    vaults: &[PathBuf],
    cwd: &Path,
    ts: u128,
) -> Vec<(PathBuf, String)> {
    let input = input.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(input);
    let v: Value = match serde_json::from_slice(input) {
        Ok(v) => v,
        Err(e) => {
            debug(format!("payload is not JSON: {e}"));
            return Vec::new();
        }
    };
    let p = payload::parse(&v);
    let ctx = ctx_from(agent, &p);
    let cwd = p
        .cwd
        .as_deref()
        .map(|c| cwd.join(c))
        .unwrap_or_else(|| cwd.to_path_buf());
    route(&p.actions, vaults, &cwd)
        .into_iter()
        .map(|(v, e)| (v, log::line(&ctx, &e, ts)))
        .collect()
}

pub fn ctx_from(agent: &str, p: &Parsed) -> log::Ctx {
    log::Ctx {
        agent: log::agent_id(agent),
        session: p.session.as_deref().map(log::hash_id),
        sub: p.sub.as_deref().map(log::hash_id),
        sub_type: p.sub_type.as_deref().map(|s| log::trunc(s, 40)),
        model: p.model.as_deref().map(|s| log::trunc(s, 40)),
    }
}

/// Raw payload path → (vault, vault-relative POSIX path) after every safety and privacy check.
pub fn locate(
    raw: &str,
    cwd: &Path,
    vaults: &[PathBuf],
    must_exist: bool,
) -> Option<(PathBuf, String)> {
    let t = vault::resolve(raw, cwd, must_exist)?;
    match fs::metadata(&t) {
        Ok(m) if !m.is_file() => return None,
        Err(_) if must_exist => return None,
        _ => {}
    }
    let (v, segs) = vaults
        .iter()
        .filter_map(|v| vault::rel_inside(v, &t).map(|s| (v, s)))
        .min_by_key(|(_, s)| s.len())?;
    let cfg = vault::load_config(v)?;
    vault::allowed(&segs, &cfg).then(|| (v.clone(), segs.join("/")))
}

pub fn route(actions: &[Action], vaults: &[PathBuf], cwd: &Path) -> Vec<(PathBuf, log::Event)> {
    let mut out: Vec<(PathBuf, log::Event)> = Vec::new();
    let ccwd = vault::canon(cwd).unwrap_or_else(|| cwd.to_path_buf());
    for a in actions {
        let ev = |op: &str, path: Option<String>, from: Option<String>| log::Event {
            op: op.into(),
            path,
            from,
            tool: a.tool.as_deref().map(|t| log::trunc(t, 40)),
        };
        let Some(raw) = a.path.as_deref() else {
            // Lifecycle events: the vault the agent works in, else every registered vault (append skips non-opted-in ones).
            let home: Vec<&PathBuf> = vaults
                .iter()
                .filter(|v| vault::same_path(v, &ccwd) || vault::rel_inside(v, &ccwd).is_some())
                .collect();
            let targets = if home.is_empty() {
                vaults.iter().collect()
            } else {
                home
            };
            out.extend(
                targets
                    .into_iter()
                    .map(|v| (v.clone(), ev(a.op, None, None))),
            );
            continue;
        };
        match locate(raw, cwd, vaults, a.op == "read") {
            Some((v, rel)) => {
                let from = a
                    .from
                    .as_deref()
                    .and_then(|f| locate(f, cwd, std::slice::from_ref(&v), false))
                    .map(|(_, r)| r);
                out.push((v, ev(a.op, Some(rel), from)));
            }
            None if a.op == "rename" => {
                // Moved somewhere we may not show: report only that the old note left.
                if let Some((v, r)) = a
                    .from
                    .as_deref()
                    .and_then(|f| locate(f, cwd, vaults, false))
                {
                    out.push((v, ev("delete", Some(r), None)));
                }
            }
            None => debug(format!(
                "skipped {} {raw}: outside vaults, hidden, excluded or filtered",
                a.op
            )),
        }
    }
    let mut seen: Vec<(PathBuf, log::Event)> = Vec::new();
    out.retain(|x| {
        let new = !seen.contains(x);
        seen.push(x.clone());
        new
    });
    out
}

// ---------- emit ----------

fn emit(a: &Args) -> Result<(), String> {
    let agent = a.get("agent").ok_or("--agent is required")?;
    let op_raw = a.get("op").ok_or("--op is required")?;
    let op = *OPS
        .iter()
        .find(|o| **o == op_raw)
        .ok_or(format!("--op must be one of {}", OPS.join(", ")))?;
    let path = a.get("path").map(String::from);
    if path.is_none() && !matches!(op, "start" | "stop" | "search") {
        return Err("--path is required for this op".into());
    }
    let vaults = vault::collect(&a.all("vault"));
    if vaults.is_empty() {
        return Err("no vaults: run `agent-pulse register <vault>` or pass --vault".into());
    }
    let p = Parsed {
        session: a.get("session").map(String::from),
        sub: a.get("sub").map(String::from),
        actions: vec![Action {
            op,
            path,
            from: a.get("from").map(String::from),
            tool: a.get("tool").map(String::from),
        }],
        ..Parsed::default()
    };
    let ctx = ctx_from(agent, &p);
    // emit paths are vault-relative when an explicit --vault is given (as documented); else cwd-relative
    let cwd = match a.all("vault").first() {
        Some(v)
            if a.get("path")
                .is_some_and(|x| std::path::Path::new(x).is_relative()) =>
        {
            std::path::PathBuf::from(v)
        }
        _ => std::env::current_dir().map_err(|e| e.to_string())?,
    };
    let routed = route(&p.actions, &vaults, &cwd);
    if routed.is_empty() {
        return Err("path rejected: outside registered vaults, hidden, excluded, wrong extension or missing".into());
    }
    let mut ok = 0;
    for (v, e) in routed {
        let cfg = vault::load_config(&v);
        let (hours, max_bytes) = cfg
            .as_ref()
            .map(|c| (c.retention_hours, c.max_bytes))
            .unwrap_or((None, None));
        match log::append_with_limits(&v, &log::line(&ctx, &e, log::now_ms()), hours, max_bytes) {
            Ok(()) => {
                ok += 1;
                say!(
                    "{} {} -> {}",
                    e.op,
                    e.path.as_deref().unwrap_or("-"),
                    shown(&v)
                );
            }
            Err(err) => eprintln!("{}: {err}", shown(&v)),
        }
    }
    if ok == 0 {
        return Err("nothing written".into());
    }
    Ok(())
}

// ---------- registry ----------

fn shown(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

fn canon_or_raw(s: &str) -> PathBuf {
    vault::canon(Path::new(s)).unwrap_or_else(|| PathBuf::from(s))
}

fn write_registry(file: &Path, list: &[String]) -> Result<(), String> {
    let mut doc = fs::read_to_string(file)
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    doc["vaults"] = json!(list);
    let dir = file.parent().ok_or("bad registry path")?;
    fs::create_dir_all(dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let tmp = dir.join("vaults.json.tmp");
    let text = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())? + "\n";
    fs::write(&tmp, text).map_err(|e| format!("cannot write {}: {e}", tmp.display()))?;
    fs::rename(&tmp, file).map_err(|e| format!("cannot replace {}: {e}", file.display()))
}

fn register(a: &Args) -> Result<(), String> {
    let raw = a.pos.first().ok_or("usage: agent-pulse register <vault>")?;
    let c = vault::canon(Path::new(raw))
        .filter(|c| c.is_dir())
        .ok_or(format!("not a folder: {raw}"))?;
    let dir = c.join(".agent-pulse");
    fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
    let file = vault::registry_file().ok_or("cannot find the home folder (USERPROFILE/HOME)")?;
    let mut list = vault::read_registry(&file);
    if !list.iter().any(|e| vault::same_path(&canon_or_raw(e), &c)) {
        list.push(shown(&c));
        write_registry(&file, &list)?;
    }
    say!("registered {}", shown(&c));
    say!("next: agent-pulse snippet claude   (or codex, gemini, cursor, ...)");
    Ok(())
}

fn unregister(a: &Args) -> Result<(), String> {
    let raw = a
        .pos
        .first()
        .ok_or("usage: agent-pulse unregister <vault>")?;
    let target = canon_or_raw(raw);
    let file = vault::registry_file().ok_or("cannot find the home folder")?;
    let mut list = vault::read_registry(&file);
    let before = list.len();
    list.retain(|e| !vault::same_path(&canon_or_raw(e), &target));
    if list.len() == before {
        return Err(format!("not registered: {raw}"));
    }
    write_registry(&file, &list)?;
    say!(
        "unregistered {} (its .agent-pulse folder was left in place)",
        shown(&target)
    );
    Ok(())
}

fn status(v: &Path) -> &'static str {
    let dir = v.join(".agent-pulse");
    if !v.is_dir() {
        "missing"
    } else if !dir.is_dir() {
        "not opted in (no .agent-pulse/ folder)"
    } else if fs::symlink_metadata(dir.join("paused")).is_ok() {
        "paused"
    } else {
        "ok"
    }
}

fn list_vaults() -> Result<(), String> {
    let file = vault::registry_file().ok_or("cannot find the home folder")?;
    let list = vault::read_registry(&file);
    if list.is_empty() {
        say!("no vaults registered in {}", shown(&file));
        say!("run: agent-pulse register \"<vault>\"");
    }
    for e in &list {
        say!("{e}  [{}]", status(&canon_or_raw(e)));
    }
    if let Some(env) = std::env::var_os("AGENT_PULSE_VAULT") {
        for p in std::env::split_paths(&env).filter(|p| !p.as_os_str().is_empty()) {
            say!("{}  [{}] (from AGENT_PULSE_VAULT)", shown(&p), status(&p));
        }
    }
    Ok(())
}

// ---------- stats & prune ----------

fn stats(a: &Args) -> Result<(), String> {
    let vaults = vault::collect(&a.all("vault"));
    if vaults.is_empty() {
        return Err("no vaults: run `agent-pulse register <vault>` or pass --vault".into());
    }
    let as_json = a.get("json").is_some();
    let mut rows = Vec::new();
    for v in &vaults {
        let st = log::storage_stats(v);
        if as_json {
            rows.push(json!({
                "vault": shown(v),
                "eventsBytes": st.events_bytes,
                "rotatedBytes": st.rotated_bytes,
                "legacyBytes": st.legacy_bytes,
                "totalBytes": st.total_bytes,
                "eventLines": st.event_lines,
            }));
        } else {
            say!(
                "{}  total={}B  events={}B  rotated={}B  legacy={}B  lines={}",
                shown(v),
                st.total_bytes,
                st.events_bytes,
                st.rotated_bytes,
                st.legacy_bytes,
                st.event_lines
            );
        }
    }
    if as_json {
        say!(
            "{}",
            serde_json::to_string(&rows).map_err(|e| e.to_string())?
        );
    }
    Ok(())
}

fn prune(a: &Args) -> Result<(), String> {
    let vaults = vault::collect(&a.all("vault"));
    if vaults.is_empty() {
        return Err("no vaults: run `agent-pulse register <vault>` or pass --vault".into());
    }
    let cli_hours = a
        .get("hours")
        .map(|s| s.parse::<f64>().map_err(|_| "--hours must be a number"))
        .transpose()?;
    let cli_max = a
        .get("max-bytes")
        .map(|s| s.parse::<u64>().map_err(|_| "--max-bytes must be a number"))
        .transpose()?;
    let as_json = a.get("json").is_some();
    let now = log::now_ms();
    let mut rows = Vec::new();
    for v in &vaults {
        let cfg = vault::load_config(v).unwrap_or_default();
        let hours = cli_hours.or(cfg.retention_hours);
        let max_bytes = cli_max.or(cfg.max_bytes);
        let rep = log::prune_vault(v, hours, max_bytes, now)?;
        if as_json {
            rows.push(json!({
                "vault": shown(v),
                "removedLines": rep.removed_lines,
                "keptLines": rep.kept_lines,
                "bytesBefore": rep.bytes_before,
                "bytesAfter": rep.bytes_after,
            }));
        } else {
            say!(
                "{}  removed={}  kept={}  {}B -> {}B",
                shown(v),
                rep.removed_lines,
                rep.kept_lines,
                rep.bytes_before,
                rep.bytes_after
            );
        }
    }
    if as_json {
        say!(
            "{}",
            serde_json::to_string(&rows).map_err(|e| e.to_string())?
        );
    }
    Ok(())
}

// ---------- doctor ----------

fn tail_lines(file: &Path, n: usize) -> Vec<String> {
    let Ok(mut f) = fs::File::open(file) else {
        return Vec::new();
    };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let _ = f.seek(SeekFrom::Start(len.saturating_sub(64 * 1024)));
    let mut buf = Vec::new();
    let _ = f.read_to_end(&mut buf);
    let text = String::from_utf8_lossy(&buf);
    let lines: Vec<&str> = text.lines().filter(|l| !l.trim().is_empty()).collect();
    lines[lines.len().saturating_sub(n)..]
        .iter()
        .map(|l| l.chars().take(220).collect())
        .collect()
}

fn doctor() -> Result<(), String> {
    let exe = std::env::current_exe()
        .map(|p| shown(&vault::strip_verbatim(p)))
        .unwrap_or_default();
    say!("agent-pulse {}  {exe}", env!("CARGO_PKG_VERSION"));
    let file = vault::registry_file().ok_or("cannot find the home folder")?;
    say!(
        "registry: {} ({} entries)",
        shown(&file),
        vault::read_registry(&file).len()
    );
    if let Some(e) = std::env::var_os("AGENT_PULSE_VAULT") {
        say!("AGENT_PULSE_VAULT: {}", e.to_string_lossy());
    }
    let vaults = vault::collect(&[]);
    if vaults.is_empty() {
        say!("no usable vaults. run: agent-pulse register \"<vault>\"");
        return Ok(());
    }
    for v in &vaults {
        say!("\n{}", shown(v));
        let st = status(v);
        say!("  state:    {st}");
        match vault::load_config(v) {
            Some(c) => say!(
                "  config:   extensions [{}], {} exclude pattern(s)",
                c.extensions.join(", "),
                c.exclude.len()
            ),
            None => say!(
                "  config:   config.json is malformed, nothing will be logged until it is fixed"
            ),
        }
        if st == "ok" {
            let log_file = v.join(".agent-pulse").join("events.jsonl");
            match log::open_checked(&log_file) {
                Ok(_) => say!("  writable: yes"),
                Err(e) => say!("  writable: no ({e})"),
            }
            let last = tail_lines(&log_file, 5);
            say!("  last {} event(s):", last.len());
            for l in last {
                say!("    {l}");
            }
        }
    }
    Ok(())
}

// ---------- snippet ----------

fn snippet(a: &Args) -> Result<(), String> {
    let harness = a.pos.first().map(|s| s.to_ascii_lowercase()).ok_or(
        "usage: agent-pulse snippet <claude|codex|gemini|antigravity|qwen|kimi|cursor|copilot|crush|droid|opencode>",
    )?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe = vault::canon(&exe).unwrap_or(exe);
    let native = exe.to_string_lossy().to_string();
    // Forward slashes work in bash, cmd and PowerShell alike; backslashes break unquoted in bash.
    let fwd = native.replace('\\', "/");
    let spaced = fwd.contains(' ');
    let c = |agent: &str| {
        if spaced {
            format!("\"{fwd}\" hook --agent {agent}")
        } else {
            format!("{fwd} hook --agent {agent}")
        }
    };
    let h = |agent: &str| json!({"type": "command", "command": c(agent)});
    let (place, body) = match harness.as_str() {
        "claude" => (
            "~/.claude/settings.json (merge into \"hooks\")",
            json!({"hooks": {
                "PostToolUse": [{"matcher": "Read|Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell", "hooks": [h("claude")]}],
                "SubagentStart": [{"hooks": [h("claude")]}],
                "SubagentStop": [{"hooks": [h("claude")]}]
            }}),
        ),
        "codex" => (
            "~/.codex/hooks.json (then run /hooks in Codex once to trust it)",
            json!({"hooks": {
                "PostToolUse": [{"matcher": "apply_patch|Edit|Write|Bash|shell|exec_command|shell_command", "hooks": [h("codex")]}],
                "SubagentStart": [{"hooks": [h("codex")]}],
                "SubagentStop": [{"hooks": [h("codex")]}]
            }}),
        ),
        "gemini" => (
            "~/.gemini/settings.json (merge into \"hooks\"; timeout is in ms)",
            json!({"hooks": {"AfterTool": [{"matcher": "read_file|read_many_files|write_file|replace",
                "hooks": [{"type": "command", "command": c("gemini"), "timeout": 5000}]}]}}),
        ),
        "antigravity" => (
            "~/.gemini/config/hooks.json",
            json!({"agent-pulse": {"PostToolUse": [{
                "matcher": "read_file|write_file|edit_file|view_file|write_to_file|replace_file_content|multi_replace_file_content",
                "hooks": [{"type": "command", "command": c("antigravity"), "timeout": 10}]}]}}),
        ),
        "qwen" => (
            "~/.qwen/settings.json (merge into \"hooks\")",
            json!({"hooks": {
                "PostToolUse": [{"matcher": "read_file|read_many_files|write_file|edit", "hooks": [h("qwen")]}],
                "SubagentStart": [{"hooks": [h("qwen")]}],
                "SubagentStop": [{"hooks": [h("qwen")]}]
            }}),
        ),
        "cursor" => (
            "~/.cursor/hooks.json",
            json!({"version": 1, "hooks": {
                "beforeReadFile": [{"command": c("cursor")}],
                "afterFileEdit": [{"command": c("cursor")}],
                "subagentStart": [{"command": c("cursor")}],
                "subagentStop": [{"command": c("cursor")}]
            }}),
        ),
        "copilot" => {
            let ps = if spaced {
                format!("& {}", c("copilot"))
            } else {
                c("copilot")
            };
            (
                "~/.copilot/hooks/agent-pulse.json",
                json!({"version": 1, "hooks": {"postToolUse": [
                    {"type": "command", "command": c("copilot"), "bash": c("copilot"), "powershell": ps}]}}),
            )
        }
        "crush" => (
            "crush.json (merge into \"hooks\")",
            json!({"hooks": {"PostToolUse": [{"matcher": "^(view|write|edit)$", "command": c("crush")}]}}),
        ),
        "droid" => (
            "~/.factory/settings.json (merge into \"hooks\")",
            json!({"hooks": {
                "PostToolUse": [{"matcher": "Read|Edit|MultiEdit|Create|Write", "hooks": [h("droid")]}],
                "SubagentStop": [{"hooks": [h("droid")]}]
            }}),
        ),
        "kimi" => {
            let cmd = Value::from(c("kimi")).to_string(); // a JSON string is a valid TOML basic string
            eprintln!("# append to ~/.kimi/config.toml");
            say!(
                "[[hooks]]\nevent = \"PostToolUse\"\nmatcher = \"ReadFile|WriteFile|StrReplaceFile\"\ncommand = {cmd}\ntimeout = 10"
            );
            return Ok(());
        }
        "opencode" => {
            let exe_js = Value::from(native).to_string();
            eprintln!("# save as ~/.config/opencode/plugins/agent-pulse.js");
            say!(
                r#"import {{ spawn }} from "node:child_process";

const EXE = {exe_js};

export const AgentPulse = async ({{ directory }}) => ({{
  "tool.execute.after": async (input, output) => {{
    const payload = JSON.stringify({{
      tool: input?.tool,
      sessionID: input?.sessionID,
      args: input?.args ?? output?.args,
      cwd: directory,
    }});
    try {{
      const child = spawn(EXE, ["hook", "--agent", "opencode"], {{ stdio: ["pipe", "ignore", "ignore"] }});
      child.on("error", () => {{}});
      child.stdin.on("error", () => {{}});
      child.stdin.end(payload);
    }} catch {{}}
  }},
}});"#
            );
            return Ok(());
        }
        other => return Err(format!("unknown harness '{other}'")),
    };
    eprintln!("# {place}");
    if spaced {
        eprintln!("# note: the path contains spaces; if this harness runs hooks through PowerShell, prefix the command with '& '");
    }
    say!(
        "{}",
        serde_json::to_string_pretty(&body).map_err(|e| e.to_string())?
    );
    Ok(())
}

// ---------- demo ----------

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n.max(1) as u64) as usize
    }
    fn chance(&mut self, pct: u64) -> bool {
        self.next() % 100 < pct
    }
}

fn walk(root: &Path, dir: &Path, depth: usize, cfg: &vault::Config, out: &mut Vec<String>) {
    if depth > 12 || out.len() >= 5000 {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if e.file_name().to_string_lossy().starts_with('.') || ft.is_symlink() {
            continue;
        }
        if ft.is_dir() {
            walk(root, &p, depth + 1, cfg, out);
        } else if let Some(segs) = vault::rel_inside(root, &p) {
            if segs
                .last()
                .is_some_and(|n| n.to_lowercase().ends_with(".md"))
                && vault::allowed(&segs, cfg)
            {
                out.push(segs.join("/"));
            }
        }
    }
}

/// Targets of `[[wikilinks]]` in a note, resolved by path or by note name.
pub fn wikilinks(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find("[[") {
        rest = &rest[i + 2..];
        let Some(j) = rest.find("]]") else { break };
        let inner = &rest[..j];
        rest = &rest[j + 2..];
        let target = inner.split(['|', '#', '^']).next().unwrap_or("").trim();
        if !target.is_empty() && !target.contains('\n') {
            out.push(target.to_string());
        }
    }
    out
}

fn link_targets(vault: &Path, note: &str, notes: &[String]) -> Vec<usize> {
    let Ok(f) = fs::File::open(vault.join(note)) else {
        return Vec::new();
    };
    let mut text = String::new();
    let _ = f.take(256 * 1024).read_to_string(&mut text);
    let key = |s: &str| s.to_lowercase().trim_end_matches(".md").to_string();
    let mut out = Vec::new();
    for l in wikilinks(&text) {
        let k = key(&l);
        let found = notes.iter().position(|n| key(n) == k).or_else(|| {
            notes
                .iter()
                .position(|n| key(n).rsplit('/').next() == k.rsplit('/').next())
        });
        if let Some(i) = found {
            if notes[i] != note && !out.contains(&i) {
                out.push(i);
            }
        }
    }
    out
}

struct Actor {
    ctx: log::Ctx,
    read_tool: &'static str,
    write_tool: Option<&'static str>,
    at: usize,
}

fn demo(a: &Args) -> Result<(), String> {
    let raw = a
        .get("vault")
        .or(a.pos.first().map(String::as_str))
        .ok_or("usage: agent-pulse demo --vault <vault> [--seconds 30]")?;
    let seconds: u64 = a
        .get("seconds")
        .unwrap_or("30")
        .parse()
        .map_err(|_| "--seconds must be a number")?;
    let v = vault::canon(Path::new(raw))
        .filter(|c| c.is_dir())
        .ok_or(format!("not a folder: {raw}"))?;
    match status(&v) {
        "ok" => {}
        s => {
            return Err(format!(
                "{}: {s}. run: agent-pulse register \"{}\"",
                shown(&v),
                shown(&v)
            ))
        }
    }
    let cfg = vault::load_config(&v).ok_or("config.json is malformed")?;
    let mut notes = Vec::new();
    walk(&v, &v, 0, &cfg, &mut notes);
    if notes.is_empty() {
        return Err("no notes found in this vault".into());
    }
    let mut rng = Rng(log::now_ms() as u64 | 1);
    let mk = |agent: &str, session: &str, sub: Option<&str>, model: &str| log::Ctx {
        agent: agent.into(),
        session: Some(log::hash_id(session)),
        sub: sub.map(log::hash_id),
        sub_type: sub.map(|_| "Explore".to_string()),
        model: Some(model.into()),
    };
    let mut actors = vec![
        Actor {
            ctx: mk("claude", "demo-claude", None, "claude-opus"),
            read_tool: "Read",
            write_tool: Some("Edit"),
            at: 0,
        },
        Actor {
            ctx: mk(
                "claude",
                "demo-claude",
                Some("demo-explore-1"),
                "claude-sonnet",
            ),
            read_tool: "Read",
            write_tool: None,
            at: 0,
        },
        Actor {
            ctx: mk(
                "claude",
                "demo-claude",
                Some("demo-explore-2"),
                "claude-sonnet",
            ),
            read_tool: "Read",
            write_tool: None,
            at: 0,
        },
        Actor {
            ctx: mk("codex", "demo-codex", None, "gpt-codex"),
            read_tool: "shell",
            write_tool: Some("apply_patch"),
            at: 0,
        },
        Actor {
            ctx: mk("antigravity", "demo-antigravity", None, "gemini-pro"),
            read_tool: "view_file",
            write_tool: Some("replace_file_content"),
            at: 0,
        },
    ];
    for act in actors.iter_mut() {
        act.at = rng.below(notes.len());
    }
    let emit =
        |ctx: &log::Ctx, op: &str, path: Option<&str>, tool: Option<&str>| -> Result<(), String> {
            let e = log::Event {
                op: op.into(),
                path: path.map(String::from),
                from: None,
                tool: tool.map(String::from),
            };
            log::append(&v, &log::line(ctx, &e, log::now_ms()))?;
            let who = match &ctx.sub {
                Some(_) => format!("{}/Explore", ctx.agent),
                None => ctx.agent.clone(),
            };
            say!("{who:<18} {op:<6} {}", path.unwrap_or(""));
            Ok(())
        };
    say!(
        "demo: {} notes, {seconds}s, writing to {}",
        notes.len(),
        shown(&v)
    );
    for act in &actors {
        if act.ctx.sub.is_some() {
            emit(&act.ctx, "start", None, None)?;
        }
    }
    let end = Instant::now() + Duration::from_secs(seconds);
    while Instant::now() < end {
        std::thread::sleep(Duration::from_millis(250 + rng.below(250) as u64));
        let i = rng.below(actors.len());
        let act = &mut actors[i];
        if let (Some(w), true) = (act.write_tool, rng.chance(15)) {
            emit(&act.ctx, "write", Some(&notes[act.at]), Some(w))?;
            continue;
        }
        let links = link_targets(&v, &notes[act.at], &notes);
        act.at = if !links.is_empty() && rng.chance(80) {
            links[rng.below(links.len())]
        } else {
            rng.below(notes.len())
        };
        emit(&act.ctx, "read", Some(&notes[act.at]), Some(act.read_tool))?;
    }
    for act in &actors {
        if act.ctx.sub.is_some() {
            emit(&act.ctx, "stop", None, None)?;
        }
    }
    Ok(())
}
