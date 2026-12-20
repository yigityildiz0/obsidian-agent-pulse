//! Vault registry, path safety and per-vault filters.

use serde_json::Value;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};

pub const DEFAULT_EXTENSIONS: &[&str] = &["md", "canvas", "base"];

pub fn home() -> Option<PathBuf> {
    ["USERPROFILE", "HOME"]
        .iter()
        .filter_map(std::env::var_os)
        .find(|v| !v.is_empty())
        .map(PathBuf::from)
}

pub fn registry_file() -> Option<PathBuf> {
    home().map(|h| h.join(".agent-pulse").join("vaults.json"))
}

/// Raw entries of `vaults.json` (missing or malformed file → empty).
pub fn read_registry(file: &Path) -> Vec<String> {
    let Ok(text) = fs::read_to_string(file) else {
        return Vec::new();
    };
    let Ok(v) = serde_json::from_str::<Value>(&text) else {
        return Vec::new();
    };
    v.get("vaults")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// All vaults from `--vault` flags, `AGENT_PULSE_VAULT` and `vaults.json`, canonical and deduplicated.
pub fn collect(cli: &[String]) -> Vec<PathBuf> {
    let mut raw: Vec<PathBuf> = cli.iter().map(PathBuf::from).collect();
    if let Some(v) = std::env::var_os("AGENT_PULSE_VAULT") {
        raw.extend(std::env::split_paths(&v));
    }
    if let Some(f) = registry_file() {
        raw.extend(read_registry(&f).into_iter().map(PathBuf::from));
    }
    let mut out: Vec<PathBuf> = Vec::new();
    for p in raw {
        if p.as_os_str().is_empty() {
            continue;
        }
        if let Some(c) = canon(&p) {
            if c.is_dir() && !out.iter().any(|o| same_path(o, &c)) {
                out.push(c);
            }
        }
    }
    out
}

pub fn canon(p: &Path) -> Option<PathBuf> {
    fs::canonicalize(p).ok().map(strip_verbatim)
}

/// `\\?\C:\x` → `C:\x`, `\\?\UNC\srv\share` → `\\srv\share`.
pub fn strip_verbatim(p: PathBuf) -> PathBuf {
    let Some(s) = p.to_str() else { return p };
    if let Some(rest) = s.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{rest}"))
    } else if let Some(rest) = s.strip_prefix(r"\\?\") {
        PathBuf::from(rest)
    } else {
        p
    }
}

fn comp_eq(a: &OsStr, b: &OsStr) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
    } else {
        a == b
    }
}

pub fn same_path(a: &Path, b: &Path) -> bool {
    let (mut x, mut y) = (a.components(), b.components());
    loop {
        match (x.next(), y.next()) {
            (None, None) => return true,
            (Some(p), Some(q)) if comp_eq(p.as_os_str(), q.as_os_str()) => {}
            _ => return false,
        }
    }
}

/// Vault-relative segments of `target`, or None when it is not strictly inside `vault`.
pub fn rel_inside(vault: &Path, target: &Path) -> Option<Vec<String>> {
    let mut t = target.components();
    for vc in vault.components() {
        let tc = t.next()?;
        if !comp_eq(vc.as_os_str(), tc.as_os_str()) {
            return None;
        }
    }
    let mut segs = Vec::new();
    for c in t {
        match c {
            Component::Normal(s) => segs.push(s.to_str()?.to_string()),
            _ => return None,
        }
    }
    (!segs.is_empty()).then_some(segs)
}

/// Resolve a raw path from a payload to an absolute, canonical path.
/// Rejects `..`, UNC, `$` expansions and Windows alternate data streams.
/// When `must_exist` is false and the file is gone, the parent is canonicalized instead.
pub fn resolve(raw: &str, cwd: &Path, must_exist: bool) -> Option<PathBuf> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > 4096 || raw.contains('\0') || raw.contains('$') {
        return None;
    }
    let mut s = raw;
    if let Some(r) = s.strip_prefix(r"\\?\").or_else(|| s.strip_prefix("//?/")) {
        if r.get(..4).is_some_and(|x| x.eq_ignore_ascii_case("UNC\\")) {
            return None;
        }
        s = r;
    }
    if s.starts_with(r"\\") || s.starts_with("//") || s.starts_with("\\/") || s.starts_with("/\\") {
        return None;
    }
    if s.split(['/', '\\']).any(|seg| seg == "..") {
        return None;
    }
    let p = match s.strip_prefix("~/").or_else(|| s.strip_prefix("~\\")) {
        Some(r) => home()?.join(r),
        None => PathBuf::from(s),
    };
    let joined = if p.is_absolute() { p } else { cwd.join(p) };
    if !joined.is_absolute() {
        return None;
    }
    if cfg!(windows) {
        let js = joined.to_string_lossy();
        if js.char_indices().any(|(i, c)| c == ':' && i != 1) {
            return None;
        }
    }
    match fs::canonicalize(&joined) {
        Ok(c) => Some(strip_verbatim(c)),
        Err(_) if !must_exist => {
            let parent = fs::canonicalize(joined.parent()?).ok()?;
            Some(strip_verbatim(parent).join(joined.file_name()?))
        }
        Err(_) => None,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Config {
    pub exclude: Vec<String>,
    pub extensions: Vec<String>,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            exclude: Vec::new(),
            extensions: DEFAULT_EXTENSIONS.iter().map(|s| s.to_string()).collect(),
        }
    }
}

/// Per-vault config. Missing file → defaults; unreadable or malformed → None (fail closed).
pub fn load_config(vault: &Path) -> Option<Config> {
    let text = match fs::read_to_string(vault.join(".agent-pulse").join("config.json")) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Some(Config::default()),
        Err(_) => return None,
    };
    let v: Value = serde_json::from_str(&text).ok()?;
    let list = |key: &str| -> Option<Option<Vec<String>>> {
        match v.get(key) {
            None | Some(Value::Null) => Some(None),
            Some(Value::Array(a)) => Some(Some(
                a.iter()
                    .map(|x| x.as_str().map(String::from))
                    .collect::<Option<Vec<_>>>()?,
            )),
            _ => None,
        }
    };
    let mut cfg = Config::default();
    if let Some(ex) = list("exclude")? {
        cfg.exclude = ex;
    }
    if let Some(ext) = list("extensions")? {
        cfg.extensions = ext
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_lowercase())
            .filter(|e| !e.is_empty())
            .collect();
    }
    Some(cfg)
}

/// Privacy filter on vault-relative segments: dot segments, extension list, exclude globs.
pub fn allowed(segs: &[String], cfg: &Config) -> bool {
    if segs.is_empty() || segs.iter().any(|s| s.starts_with('.') || s.is_empty()) {
        return false;
    }
    let Some(ext) = segs
        .last()
        .and_then(|n| n.rsplit_once('.'))
        .map(|(_, e)| e.to_lowercase())
    else {
        return false;
    };
    if !cfg.extensions.contains(&ext) {
        return false;
    }
    let rel = segs.join("/").to_lowercase();
    !cfg.exclude.iter().any(|p| excluded(p, &rel))
}

/// Case-insensitive glob: `*` and `?` stay within a segment, `**` crosses segments.
/// A pattern without `/` matches any single segment (like `.gitignore`); `dir/` means `dir/**`.
pub fn excluded(pattern: &str, rel_lower: &str) -> bool {
    let p = pattern.trim().replace('\\', "/").to_lowercase();
    let p = p.trim_start_matches("./").trim_start_matches('/');
    if p.is_empty() {
        return false;
    }
    let p = if p.ends_with('/') {
        format!("{p}**")
    } else {
        p.to_string()
    };
    let pc: Vec<char> = p.chars().collect();
    if !p.contains('/') {
        return rel_lower
            .split('/')
            .any(|s| glob(&pc, &s.chars().collect::<Vec<_>>()));
    }
    let sc: Vec<char> = rel_lower.chars().collect();
    glob(&pc, &sc) || glob(&format!("{p}/**").chars().collect::<Vec<_>>(), &sc)
}

// shortcut: plain backtracking, exponential only for pathological user patterns like `*a*a*a*a`; memoize if that ever matters.
fn glob(p: &[char], s: &[char]) -> bool {
    match p.first() {
        None => s.is_empty(),
        Some('*') if p.get(1) == Some(&'*') => {
            let rest = &p[2..];
            if rest.first() == Some(&'/') && glob(&rest[1..], s) {
                return true;
            }
            (0..=s.len()).any(|i| glob(rest, &s[i..]))
        }
        Some('*') => (0..=s.len())
            .take_while(|&i| i == 0 || s[i - 1] != '/')
            .any(|i| glob(&p[1..], &s[i..])),
        Some('?') => s.first().is_some_and(|c| *c != '/') && glob(&p[1..], &s[1..]),
        Some(c) => s.first() == Some(c) && glob(&p[1..], &s[1..]),
    }
}
