//! Event lines and the append-only log writer.

use sha2::{Digest, Sha256};
use std::fmt::Write as _;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::Path;

pub const ROTATE_AT: u64 = 512 * 1024;
pub const DEFAULT_MAX_BYTES: u64 = 1024 * 1024;
pub const DEFAULT_RETENTION_HOURS: f64 = 168.0; // 7 days

#[derive(Debug, Clone, Default, PartialEq)]
pub struct StorageStats {
    pub events_bytes: u64,
    pub rotated_bytes: u64,
    pub legacy_bytes: u64,
    pub total_bytes: u64,
    pub event_lines: u64,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct PruneReport {
    pub removed_lines: u64,
    pub kept_lines: u64,
    pub bytes_before: u64,
    pub bytes_after: u64,
}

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

/// Append a JSON-escaped string directly into `out` (zero intermediate String allocations).
fn write_json_str(out: &mut String, s: &str) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\x08' => out.push_str("\\b"),
            '\x0c' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

fn push_kv(out: &mut String, k: &str, v: &str) {
    out.push_str(",\"");
    out.push_str(k);
    out.push_str("\":");
    write_json_str(out, v);
}

pub fn line(ctx: &Ctx, e: &Event, ts: u128) -> String {
    let mut out = String::with_capacity(192);
    let _ = write!(out, "{{\"v\":1,\"ts\":{ts},\"agent\":");
    write_json_str(&mut out, &ctx.agent);
    if let Some(v) = &ctx.session {
        push_kv(&mut out, "session", v);
    }
    if let Some(v) = &ctx.sub {
        push_kv(&mut out, "sub", v);
    }
    if let Some(v) = &ctx.sub_type {
        push_kv(&mut out, "subType", v);
    }
    push_kv(&mut out, "op", &e.op);
    if let Some(v) = &e.path {
        push_kv(&mut out, "path", v);
    }
    if let Some(v) = &e.from {
        push_kv(&mut out, "from", v);
    }
    if let Some(v) = &e.tool {
        push_kv(&mut out, "tool", v);
    }
    if let Some(v) = &ctx.model {
        push_kv(&mut out, "model", v);
    }
    out.push('}');
    out
}

/// Fast extractor for `"ts":<digits>` without full JSON parsing (used during log pruning).
fn extract_ts_ms(line: &str) -> Option<u128> {
    let idx = line.find("\"ts\":")?;
    let bytes = line.as_bytes();
    let mut i = idx + 5;
    while i < bytes.len() && bytes[i] == b' ' {
        i += 1;
    }
    let start = i;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == start {
        return None;
    }
    let raw: u128 = line[start..i].parse().ok()?;
    Some(if raw < 100_000_000_000 {
        raw * 1000
    } else {
        raw
    })
}

/// Append one line to `<vault>/.agent-pulse/events.jsonl` using default rotation cap (512 KiB).
pub fn append(vault: &Path, line: &str) -> Result<(), String> {
    append_with_limits(vault, line, None, None)
}

/// Append one line with optional per-vault retention and max total byte limits.
/// Prunes only on rotation so normal hook appends stay O(1).
pub fn append_with_limits(
    vault: &Path,
    line: &str,
    retention_hours: Option<f64>,
    max_bytes: Option<u64>,
) -> Result<(), String> {
    let dir = vault.join(".agent-pulse");
    let md =
        fs::symlink_metadata(&dir).map_err(|_| "no .agent-pulse folder (vault not opted in)")?;
    if md.file_type().is_symlink() || !md.is_dir() {
        return Err(".agent-pulse is not a plain folder".into());
    }
    if fs::symlink_metadata(dir.join("paused")).is_ok() {
        return Err("paused".into());
    }
    let rotate_at = max_bytes
        .map(|b| (b / 2).max(32 * 1024))
        .unwrap_or(ROTATE_AT);
    let log = dir.join("events.jsonl");
    let mut f = open_checked(&log)?;
    if f.metadata().map(|m| m.len()).unwrap_or(0) >= rotate_at {
        drop(f);
        if let Some(hours) = retention_hours {
            // Bounded compaction directly in Rust keeps disk usage strictly capped.
            let _ = prune_vault(vault, Some(hours), max_bytes, now_ms());
            f = open_checked(&log)?;
            if f.metadata().map(|m| m.len()).unwrap_or(0) >= rotate_at {
                drop(f);
                let _ = fs::rename(&log, dir.join("events.1.jsonl"));
                f = open_checked(&log)?;
            }
        } else {
            // shortcut: two writers rotating at the same instant can drop one rotated file; fine for a live activity feed.
            let _ = fs::rename(&log, dir.join("events.1.jsonl"));
            f = open_checked(&log)?;
        }
    }
    let mut buf = Vec::with_capacity(line.len() + 1);
    buf.extend_from_slice(line.as_bytes());
    buf.push(b'\n');
    f.write_all(&buf).map_err(|e| format!("write failed: {e}"))
}

fn file_size_safe(p: &Path) -> u64 {
    fs::symlink_metadata(p)
        .ok()
        .filter(|m| m.is_file() && !m.file_type().is_symlink())
        .map(|m| m.len())
        .unwrap_or(0)
}

fn count_lines_safe(p: &Path) -> u64 {
    let Ok(f) = File::open(p) else { return 0 };
    let mut reader = BufReader::with_capacity(64 * 1024, f);
    let mut count = 0u64;
    let mut buf = Vec::with_capacity(512);
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) => break,
            Ok(_) => {
                if buf.iter().any(|b| !b.is_ascii_whitespace()) {
                    count += 1;
                }
            }
            Err(_) => break,
        }
    }
    count
}

/// Measure disk usage of Agent Pulse event logs (and optional legacy Cortex log) in a vault.
pub fn storage_stats(vault: &Path) -> StorageStats {
    let dir = vault.join(".agent-pulse");
    let primary = dir.join("events.jsonl");
    let rotated = dir.join("events.1.jsonl");
    let legacy = vault.join(".cortex").join("activity.jsonl");
    let events_bytes = file_size_safe(&primary);
    let rotated_bytes = file_size_safe(&rotated);
    let legacy_bytes = file_size_safe(&legacy);
    let event_lines = count_lines_safe(&primary) + count_lines_safe(&rotated);
    StorageStats {
        events_bytes,
        rotated_bytes,
        legacy_bytes,
        total_bytes: events_bytes + rotated_bytes + legacy_bytes,
        event_lines,
    }
}

/// Prune `events.1.jsonl` + `events.jsonl` by age (`retention_hours`) and total byte cap (`max_bytes`).
/// Rewrites atomically via a temp file in `.agent-pulse/`.
pub fn prune_vault(
    vault: &Path,
    retention_hours: Option<f64>,
    max_bytes: Option<u64>,
    now: u128,
) -> Result<PruneReport, String> {
    let dir = vault.join(".agent-pulse");
    let md =
        fs::symlink_metadata(&dir).map_err(|_| "no .agent-pulse folder (vault not opted in)")?;
    if md.file_type().is_symlink() || !md.is_dir() {
        return Err(".agent-pulse is not a plain folder".into());
    }
    let primary = dir.join("events.jsonl");
    let rotated = dir.join("events.1.jsonl");
    let hours = retention_hours
        .filter(|h| h.is_finite() && *h > 0.0)
        .unwrap_or(DEFAULT_RETENTION_HOURS);
    let cutoff = now.saturating_sub((hours * 3_600_000.0) as u128);
    let cap = max_bytes.unwrap_or(DEFAULT_MAX_BYTES).max(32 * 1024);

    let bytes_before = file_size_safe(&primary) + file_size_safe(&rotated);
    let mut kept: Vec<String> = Vec::new();
    let mut kept_bytes: u64 = 0;
    let mut removed: u64 = 0;

    for p in [&rotated, &primary] {
        let Ok(meta) = fs::symlink_metadata(p) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_file() {
            continue;
        }
        let Ok(f) = File::open(p) else { continue };
        let reader = BufReader::with_capacity(64 * 1024, f);
        for line_res in reader.lines() {
            let Ok(l) = line_res else { break };
            let trimmed = l.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Some(ts) = extract_ts_ms(trimmed) {
                if ts < cutoff {
                    removed += 1;
                    continue;
                }
            }
            kept_bytes += trimmed.len() as u64 + 1;
            kept.push(trimmed.to_string());
        }
    }

    // Trim oldest entries from front until within byte cap.
    let mut start = 0usize;
    while kept_bytes > cap && start < kept.len() {
        kept_bytes = kept_bytes.saturating_sub(kept[start].len() as u64 + 1);
        start += 1;
        removed += 1;
    }

    let tmp = dir.join("events.jsonl.tmp");
    {
        let mut f = File::create(&tmp).map_err(|e| format!("cannot create temp log: {e}"))?;
        let mut buf = Vec::with_capacity(kept_bytes as usize);
        for l in &kept[start..] {
            buf.extend_from_slice(l.as_bytes());
            buf.push(b'\n');
        }
        f.write_all(&buf)
            .map_err(|e| format!("cannot write pruned log: {e}"))?;
        let _ = f.sync_data();
    }
    fs::rename(&tmp, &primary).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("cannot replace log: {e}")
    })?;
    if rotated.exists() {
        let _ = fs::remove_file(&rotated);
    }

    Ok(PruneReport {
        removed_lines: removed,
        kept_lines: (kept.len() - start) as u64,
        bytes_before,
        bytes_after: kept_bytes,
    })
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
