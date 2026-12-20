//! Event lines and the append-only log writer.

use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::Path;

pub const ROTATE_AT: u64 = 512 * 1024;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Ctx {
    pub agent: String,
    pub session: Option<String>,
    pub sub: Option<String>,
    pub sub_type: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub op: String,
    pub path: Option<String>,
    pub from: Option<String>,
    pub tool: Option<String>,
}

/// First 12 hex chars of SHA-256.
pub fn hash_id(raw: &str) -> String {
    Sha256::digest(raw.as_bytes())
        .iter()
        .take(6)
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn trunc(s: &str, n: usize) -> String {
    s.trim().chars().take(n).collect()
}

/// Lowercase harness id matching `[a-z0-9_-]{1,32}`, else `unknown`.
pub fn agent_id(raw: &str) -> String {
    let a = raw.trim().to_ascii_lowercase();
    let ok = !a.is_empty()
        && a.len() <= 32
        && a.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    if ok {
        a
    } else {
        "unknown".into()
    }
}

pub fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn js(s: &str) -> String {
    serde_json::Value::from(s).to_string()
}

pub fn line(ctx: &Ctx, e: &Event, ts: u128) -> String {
    let mut out = format!("{{\"v\":1,\"ts\":{ts},\"agent\":{}", js(&ctx.agent));
    let fields = [
        ("session", &ctx.session),
        ("sub", &ctx.sub),
        ("subType", &ctx.sub_type),
    ];
    for (k, v) in fields {
        if let Some(v) = v {
            out += &format!(",\"{k}\":{}", js(v));
        }
    }
    out += &format!(",\"op\":{}", js(&e.op));
    for (k, v) in [
        ("path", &e.path),
        ("from", &e.from),
        ("tool", &e.tool),
        ("model", &ctx.model),
    ] {
        if let Some(v) = v {
            out += &format!(",\"{k}\":{}", js(v));
        }
    }
    out.push('}');
    out
}

/// Append one line to `<vault>/.agent-pulse/events.jsonl` if the vault opted in and is not paused.
pub fn append(vault: &Path, line: &str) -> Result<(), String> {
    let dir = vault.join(".agent-pulse");
    let md =
        fs::symlink_metadata(&dir).map_err(|_| "no .agent-pulse folder (vault not opted in)")?;
    if md.file_type().is_symlink() || !md.is_dir() {
        return Err(".agent-pulse is not a plain folder".into());
    }
    if fs::symlink_metadata(dir.join("paused")).is_ok() {
        return Err("paused".into());
    }
    let log = dir.join("events.jsonl");
    let mut f = open_checked(&log)?;
    if f.metadata().map(|m| m.len()).unwrap_or(0) >= ROTATE_AT {
        drop(f);
        // shortcut: two writers rotating at the same instant can drop one rotated file; fine for a live activity feed.
        let _ = fs::rename(&log, dir.join("events.1.jsonl"));
        f = open_checked(&log)?;
    }
    let mut buf = Vec::with_capacity(line.len() + 1);
    buf.extend_from_slice(line.as_bytes());
    buf.push(b'\n');
    f.write_all(&buf).map_err(|e| format!("write failed: {e}"))
}

/// Open for append (O_APPEND / FILE_APPEND_DATA), refusing symlinks and hard links.
pub fn open_checked(p: &Path) -> Result<File, String> {
    if let Ok(md) = fs::symlink_metadata(p) {
        if md.file_type().is_symlink() || !md.is_file() {
            return Err("log file is a symlink or not a regular file".into());
        }
    }
    let mut o = OpenOptions::new();
    o.append(true).create(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        o.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT: open a link itself, never its target
    }
    let f = o.open(p).map_err(|e| format!("cannot open log: {e}"))?;
    check_handle(&f, p)?;
    Ok(f)
}

#[cfg(unix)]
fn check_handle(f: &File, p: &Path) -> Result<(), String> {
    use std::os::unix::fs::MetadataExt;
    let m = f.metadata().map_err(|e| e.to_string())?;
    let l = fs::symlink_metadata(p).map_err(|e| e.to_string())?;
    if m.nlink() != 1 || l.file_type().is_symlink() || l.ino() != m.ino() || l.dev() != m.dev() {
        return Err("log file is linked; refusing".into());
    }
    Ok(())
}

#[cfg(windows)]
fn check_handle(f: &File, _p: &Path) -> Result<(), String> {
    use std::os::windows::io::AsRawHandle;
    #[repr(C)]
    #[derive(Default)]
    struct Info {
        attrs: u32,
        times: [u32; 6],
        volume: u32,
        size_hi: u32,
        size_lo: u32,
        links: u32,
        idx_hi: u32,
        idx_lo: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetFileInformationByHandle(h: *mut std::ffi::c_void, info: *mut Info) -> i32;
    }
    let mut info = Info::default();
    // SAFETY: valid open handle and a correctly sized, writable BY_HANDLE_FILE_INFORMATION.
    let ok = unsafe { GetFileInformationByHandle(f.as_raw_handle() as _, &mut info) };
    if ok == 0 {
        return Err("cannot inspect log file".into());
    }
    if info.attrs & 0x400 != 0 || info.links != 1 {
        return Err("log file is a link; refusing".into());
    }
    Ok(())
}

#[cfg(not(any(unix, windows)))]
fn check_handle(_f: &File, _p: &Path) -> Result<(), String> {
    Ok(())
}
