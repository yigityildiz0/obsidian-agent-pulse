//! Harness payload detection: turns a hook's stdin JSON into file actions.
//! Field names marked UNVERIFIED in the research notes are probed leniently.

use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct Action {
    pub op: &'static str,
    pub path: Option<String>,
    pub from: Option<String>,
    pub tool: Option<String>,
}

#[derive(Debug, Default, PartialEq)]
pub struct Parsed {
    pub session: Option<String>,
    pub sub: Option<String>,
    pub sub_type: Option<String>,
    pub model: Option<String>,
    pub cwd: Option<String>,
    pub actions: Vec<Action>,
}

const PATH_KEYS: &[&str] = &[
    "file_path",
    "filePath",
    "path",
    "notebook_path",
    "notebookPath",
    "Path",
    "AbsolutePath",
    "absolute_path",
    "absolutePath",
    "TargetFile",
    "target_file",
    "targetFile",
    "file",
    "filename",
];
const PATH_LIST_KEYS: &[&str] = &["paths", "file_paths", "filePaths", "absolute_paths"];
const SHELLS: &[&str] = &[
    "bash",
    "shell",
    "exec_command",
    "shell_command",
    "powershell",
    "run_shell_command",
    "local_shell",
];

fn st<'a>(v: &'a Value, keys: &[&str]) -> Option<&'a str> {
    keys.iter()
        .find_map(|k| v.get(*k)?.as_str().map(str::trim).filter(|s| !s.is_empty()))
}

fn id(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|k| match v.get(*k)? {
        Value::String(s) if !s.trim().is_empty() => Some(s.trim().to_string()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    })
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty() && s != "0",
        _ => true,
    }
}

fn response(v: &Value) -> Option<&Value> {
    ["tool_response", "toolResponse", "tool_result", "toolResult"]
        .iter()
        .find_map(|k| v.get(*k))
}

/// The tool call failed (error flags, non-zero exit, Copilot failure result).
pub fn failed(v: &Value) -> bool {
    if ["error", "is_error", "isError"]
        .iter()
        .any(|k| truthy(v.get(*k)))
    {
        return true;
    }
    let Some(Value::Object(o)) = response(v) else {
        return false;
    };
    ["isError", "is_error", "error", "interrupted", "timed_out"]
        .iter()
        .any(|k| truthy(o.get(*k)))
        || ["exit_code", "exitCode", "returncode"]
            .iter()
            .any(|k| truthy(o.get(*k)))
        || o.get("success") == Some(&Value::Bool(false))
        || o.get("resultType")
            .and_then(Value::as_str)
            .is_some_and(|r| matches!(r, "failure" | "error" | "denied" | "rejected"))
}

/// Extra checks for shell reads, as in the Python reference: background shells and error text.
fn shell_failed(v: &Value) -> bool {
    let r = response(v);
    if let Some(Value::Object(o)) = r {
        if truthy(o.get("session_id")) {
            return true;
        }
    }
    let out = match r {
        Some(Value::String(s)) => Some(s.as_str()),
        Some(o) => st(
            o,
            &["stdout", "output", "aggregated_output", "formatted_output"],
        ),
        None => None,
    };
    let Some(out) = out else { return false };
    let head: String = out.chars().take(360).collect::<String>().to_lowercase();
    head.lines().map(str::trim_start).any(|l| {
        l.starts_with("error:")
            || l.starts_with("command failed")
            || l.starts_with("get-content:")
            || l.starts_with("cat: ")
            || ["exit code:", "process exited with code"].iter().any(|p| {
                l.strip_prefix(p)
                    .map(str::trim_start)
                    .and_then(|r| r.chars().next())
                    .is_some_and(|c| ('1'..='9').contains(&c))
            })
    })
}

/// Tool name → op. None = ignored (search/glob/grep) or unknown.
pub fn op_for(tool: &str) -> Option<&'static str> {
    let lower = tool.to_ascii_lowercase();
    let l = lower.rsplit("__").next().unwrap_or(&lower);
    match l {
        "read" | "read_file" | "view" | "readfile" | "notebookread" | "view_file"
        | "read_many_files" | "read_text_file" => Some("read"),
        "write"
        | "write_file"
        | "writefile"
        | "create"
        | "write_to_file"
        | "edit"
        | "multiedit"
        | "replace"
        | "edit_file"
        | "strreplacefile"
        | "notebookedit"
        | "multi_replace_file_content"
        | "replace_file_content" => Some("write"),
        "delete" | "delete_file" | "deletefile" => Some("delete"),
        _ => {
            let has = |w: &[&str]| w.iter().any(|x| l.contains(x));
            if l == "ls" || has(&["grep", "glob", "search", "find", "list"]) {
                None
            } else if has(&["delete", "remove"]) {
                Some("delete")
            } else if has(&[
                "write", "edit", "replace", "create", "save", "patch", "insert",
            ]) {
                Some("write")
            } else if has(&["read", "view", "open"]) {
                Some("read")
            } else {
                None
            }
        }
    }
}

pub fn arg_paths(args: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    if let Some(p) = st(args, PATH_KEYS) {
        out.push(p.into());
    }
    for k in PATH_LIST_KEYS {
        if let Some(Value::Array(a)) = args.get(*k) {
            out.extend(a.iter().filter_map(Value::as_str).map(String::from));
        }
    }
    if let Some(Value::Array(edits)) = args.get("edits") {
        out.extend(
            edits
                .iter()
                .filter_map(|e| st(e, PATH_KEYS))
                .map(String::from),
        );
    }
    let mut seen = Vec::new();
    out.retain(|p| {
        let new = !seen.contains(p);
        seen.push(p.clone());
        new
    });
    out
}

fn tool_and_args(v: &Value) -> (Option<String>, Value) {
    let tc = v
        .get("toolCall")
        .or_else(|| v.get("tool_call"))
        .filter(|t| t.is_object());
    let name = tc
        .and_then(|t| st(t, &["name", "toolName"]))
        .or_else(|| st(v, &["tool_name", "toolName", "tool"]))
        .map(String::from);
    let args = tc
        .and_then(|t| {
            t.get("args")
                .or_else(|| t.get("arguments"))
                .or_else(|| t.get("input"))
        })
        .or_else(|| {
            [
                "tool_input",
                "toolArgs",
                "args",
                "toolInput",
                "input",
                "arguments",
            ]
            .iter()
            .find_map(|k| v.get(*k))
        })
        .cloned()
        .unwrap_or(Value::Null);
    let args = match args {
        Value::String(s) if s.trim_start().starts_with('{') => {
            serde_json::from_str(&s).unwrap_or(Value::String(s))
        }
        a => a,
    };
    (name, args)
}

/// `["bash","-lc","cat x"]` → `cat x`; otherwise a space-joined command line.
fn unwrap_argv(a: &[&str]) -> String {
    if let Some(i) = a.iter().position(|x| {
        matches!(
            x.to_ascii_lowercase().as_str(),
            "-c" | "-lc" | "-ic" | "-command" | "/c"
        )
    }) {
        if i + 2 == a.len() {
            return a[i + 1].to_string();
        }
    }
    a.iter()
        .map(|x| {
            if x.contains(' ') {
                format!("\"{x}\"")
            } else {
                x.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn text_of(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Array(a) => {
            let parts: Vec<&str> = a.iter().filter_map(Value::as_str).collect();
            if parts.len() != a.len() || parts.is_empty() {
                return None;
            }
            if let Some(p) = parts.iter().find(|p| p.contains("*** Begin Patch")) {
                return Some(p.to_string());
            }
            Some(unwrap_argv(&parts))
        }
        _ => None,
    }
}

fn command_text(args: &Value) -> Option<String> {
    if let Value::String(s) = args {
        return Some(s.clone());
    }
    ["command", "cmd", "script", "patch", "input"]
        .iter()
        .find_map(|k| args.get(*k).and_then(text_of))
}

/// Codex `apply_patch` headers → create / write / delete / rename.
pub fn parse_patch(text: &str, tool: &str) -> Vec<Action> {
    let mut out: Vec<Action> = Vec::new();
    let mut last_update: Option<usize> = None;
    let act = |op, p: &str| Action {
        op,
        path: Some(p.trim().to_string()),
        from: None,
        tool: Some(tool.to_string()),
    };
    for line in text.lines() {
        let l = line.trim_end();
        let prev = last_update.take();
        if let Some(p) = l.strip_prefix("*** Add File:") {
            out.push(act("create", p));
        } else if let Some(p) = l.strip_prefix("*** Update File:") {
            out.push(act("write", p));
            last_update = Some(out.len() - 1);
        } else if let Some(p) = l.strip_prefix("*** Delete File:") {
            out.push(act("delete", p));
        } else if let Some(p) = l.strip_prefix("*** Move to:") {
            if let Some(a) = prev.and_then(|i| out.get_mut(i)) {
                a.op = "rename";
                a.from = a.path.take();
                a.path = Some(p.trim().to_string());
            }
        }
    }
    out.retain(|a| a.path.as_deref().is_some_and(|p| !p.is_empty()));
    out
}

/// Conservative read detection for one simple shell command (spirit of hook.py `cortex_read`):
/// no pipes, chaining, redirection, globs or expansions; exactly one file argument; simple flags only.
pub fn shell_read(cmd: &str) -> Option<String> {
    let cmd = cmd.trim();
    if cmd.is_empty() || cmd.len() > 3072 {
        return None;
    }
    const BAD: &[char] = &[
        ';', '|', '&', '\n', '\r', '`', '*', '?', '<', '>', '$', '(', ')', '{', '}', '[', ']', '%',
        '!', '^',
    ];
    if cmd.contains(BAD) {
        return None;
    }
    let toks = split_tokens(cmd)?;
    let (head, rest) = toks.split_first()?;
    let base = head
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(head)
        .to_lowercase();
    let name = base.strip_suffix(".exe").unwrap_or(&base);
    let file = match name {
        "cat" | "head" | "tail" | "less" | "more" | "bat" | "batcat" => unix_file(name, rest)?,
        "type" | "get-content" | "gc" => ps_file(rest)?,
        "sed" => match rest {
            [n, script, f] if n == "-n" && sed_print(script) => f.clone(),
            _ => return None,
        },
        _ => return None,
    };
    (!file.is_empty() && !file.starts_with('-') && !file.contains(',')).then_some(file)
}

fn sed_print(s: &str) -> bool {
    let Some(body) = s.strip_suffix('p') else {
        return false;
    };
    let mut parts = body.split(',');
    let num =
        |x: Option<&str>| x.is_some_and(|x| !x.is_empty() && x.bytes().all(|b| b.is_ascii_digit()));
    match body.matches(',').count() {
        0 => num(parts.next()),
        1 => num(parts.next()) && num(parts.next()),
        _ => false,
    }
}

fn simple_val(v: &str) -> bool {
    !v.is_empty()
        && v.chars()
            .all(|c| c.is_ascii_alphanumeric() || ":.,+-".contains(c))
}

fn simple_flag(t: &str) -> bool {
    let Some(body) = t.strip_prefix('-') else {
        return false;
    };
    if let Some(long) = body.strip_prefix('-') {
        let (name, val) = long.split_once('=').unwrap_or((long, ""));
        return name.chars().next().is_some_and(|c| c.is_ascii_lowercase())
            && name.chars().all(|c| c.is_ascii_lowercase() || c == '-')
            && (val.is_empty() || simple_val(val));
    }
    let letters = body.trim_end_matches(|c: char| c.is_ascii_digit());
    if letters.len() < body.len() {
        letters.len() <= 1 && letters.chars().all(|c| c.is_ascii_alphabetic())
    } else {
        !body.is_empty() && body.chars().all(|c| c.is_ascii_alphabetic())
    }
}

fn unix_file(name: &str, rest: &[String]) -> Option<String> {
    let valued: &[&str] = match name {
        "head" | "tail" => &["-n", "-c", "--lines", "--bytes"],
        "bat" | "batcat" => &[
            "-r",
            "--line-range",
            "-l",
            "--language",
            "--style",
            "--paging",
            "-H",
            "--highlight-line",
        ],
        _ => &[],
    };
    let mut file = None;
    let mut end_opts = false;
    let mut it = rest.iter();
    while let Some(t) = it.next() {
        if !end_opts && t == "--" {
            end_opts = true;
        } else if !end_opts && t.starts_with('-') && t.len() > 1 {
            if valued.contains(&t.as_str()) {
                if !simple_val(it.next()?) {
                    return None;
                }
            } else if !simple_flag(t) {
                return None;
            }
        } else if file.replace(t.clone()).is_some() {
            return None;
        }
    }
    file
}

fn ps_file(rest: &[String]) -> Option<String> {
    let mut file = None;
    let mut it = rest.iter();
    while let Some(t) = it.next() {
        let l = t.to_ascii_lowercase();
        match l.as_str() {
            "-raw" | "-force" | "-path" | "-literalpath" => {}
            "-encoding" | "-totalcount" | "-first" | "-head" | "-tail" | "-last" | "-readcount" => {
                if !simple_val(it.next()?) {
                    return None;
                }
            }
            _ if l.starts_with('-') => return None,
            _ => {
                if file.replace(t.clone()).is_some() {
                    return None;
                }
            }
        }
    }
    file
}

/// Whitespace split with single/double quotes; backslashes are literal (Windows paths). Unbalanced → None.
fn split_tokens(s: &str) -> Option<Vec<String>> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_tok = false;
    let mut quote: Option<char> = None;
    for c in s.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => cur.push(c),
            None if c == '\'' || c == '"' => {
                quote = Some(c);
                in_tok = true;
            }
            None if c.is_whitespace() => {
                if in_tok {
                    out.push(std::mem::take(&mut cur));
                    in_tok = false;
                }
            }
            None => {
                cur.push(c);
                in_tok = true;
            }
        }
    }
    if quote.is_some() {
        return None;
    }
    if in_tok {
        out.push(cur);
    }
    Some(out)
}

fn top_level(v: &Value, op: &'static str, tool: Option<&str>) -> Vec<Action> {
    arg_paths(v)
        .into_iter()
        .map(|p| Action {
            op,
            path: Some(p),
            from: None,
            tool: tool.map(String::from),
        })
        .collect()
}

pub fn parse(v: &Value) -> Parsed {
    let event = st(
        v,
        &["hook_event_name", "hookEventName", "event", "eventName"],
    )
    .unwrap_or("")
    .to_ascii_lowercase();
    let root = st(v, &["rootConversationId", "root_conversation_id"]);
    let conv = st(v, &["conversationId", "conversation_id"]);
    let calling = id(v, &["calling_session_id", "callingSessionId"]);
    let mut p = Parsed {
        session: root
            .map(String::from)
            .or_else(|| calling.clone())
            .or_else(|| {
                id(
                    v,
                    &[
                        "session_id",
                        "sessionId",
                        "sessionID",
                        "parent_conversation_id",
                        "conversation_id",
                        "conversationId",
                    ],
                )
            }),
        sub: id(v, &["agent_id", "agentId", "subagent_id", "subagentId"]),
        sub_type: st(
            v,
            &[
                "agent_type",
                "agentType",
                "subagent_type",
                "subagentType",
                "agent_name",
                "agentName",
            ],
        )
        .map(String::from),
        model: st(v, &["model", "model_name", "modelName"]).map(String::from),
        cwd: st(v, &["cwd", "workdir"])
            .or_else(|| {
                v.get("workspace_roots")
                    .and_then(|w| w.get(0))
                    .and_then(Value::as_str)
            })
            .map(String::from),
        actions: Vec::new(),
    };
    if p.sub.is_none() {
        // Antigravity: a subagent conversation has its own id under the root one. Droid: the subagent's own session.
        p.sub = match (root, conv) {
            (Some(r), Some(c)) if r != c => Some(c.to_string()),
            _ => calling.and_then(|_| id(v, &["session_id", "sessionId"])),
        };
    }
    if p.sub.is_none() && event.starts_with("subagent") {
        p.sub = p.sub_type.clone();
    }

    let (tool, args) = tool_and_args(v);
    match event.as_str() {
        "subagentstart" | "subagentstop" => {
            let op = if event.ends_with("start") {
                "start"
            } else {
                "stop"
            };
            p.actions.push(Action {
                op,
                path: None,
                from: None,
                tool: None,
            });
            return p;
        }
        "beforereadfile" => {
            p.actions = top_level(v, "read", None);
            return p;
        }
        "afterfileedit" => {
            p.actions = top_level(v, "write", None);
            return p;
        }
        _ => {}
    }
    let Some(tool) = tool else {
        // Generic fallback: top-level path keys with the op guessed from the event name.
        let op = if event.contains("read") {
            Some("read")
        } else if event.contains("edit") || event.contains("write") {
            Some("write")
        } else {
            None
        };
        if let Some(op) = op {
            p.actions = top_level(v, op, None);
        }
        return p;
    };
    if failed(v) {
        return p;
    }
    let lname = tool.to_ascii_lowercase();
    let short = lname.rsplit("__").next().unwrap_or(&lname);
    if short == "apply_patch" {
        if let Some(t) = command_text(&args) {
            p.actions = parse_patch(&t, &tool);
        }
        return p;
    }
    if SHELLS.contains(&short) {
        let Some(cmd) = command_text(&args) else {
            return p;
        };
        if cmd.contains("*** Begin Patch") {
            p.actions = parse_patch(&cmd, &tool);
        } else if !shell_failed(v) {
            if let Some(f) = shell_read(&cmd) {
                if let Some(w) = st(&args, &["workdir", "cwd"]) {
                    p.cwd = Some(w.to_string());
                }
                p.actions.push(Action {
                    op: "read",
                    path: Some(f),
                    from: None,
                    tool: Some(tool),
                });
            }
        }
        return p;
    }
    let Some(mut op) = op_for(&tool) else {
        return p;
    };
    if op == "write"
        && short == "write"
        && response(v)
            .and_then(|r| r.get("type"))
            .and_then(Value::as_str)
            == Some("create")
    {
        op = "create";
    }
    p.actions = arg_paths(&args)
        .into_iter()
        .map(|path| Action {
            op,
            path: Some(path),
            from: None,
            tool: Some(tool.clone()),
        })
        .collect();
    p
}
