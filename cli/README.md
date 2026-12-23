# agent-pulse CLI

Small Rust binary that your AI agents' hooks call. It turns a harness hook payload into one line in `<vault>/.agent-pulse/events.jsonl`, which the [Agent Pulse](../README.md) Obsidian plugin draws live. No network, no telemetry, no runtime dependencies.

## Install

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.ps1 | iex
```

```sh
# macOS and Linux
curl -fsSL https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.sh | sh
```

```sh
# From source (Rust 2021 edition toolchain)
cargo install --path cli
```

The scripts install the newest `cli-v*` release to `~/.agent-pulse/bin` after checking its SHA-256 checksum. Add that folder to PATH if the script tells you to.

## Quick start

```sh
agent-pulse register "<vault>"      # opt the vault in and add it to ~/.agent-pulse/vaults.json
agent-pulse snippet claude          # print the hook config for one harness
agent-pulse doctor                  # check vaults, config, write access, last events
```

## Commands

| Command | Description |
|---|---|
| `hook --agent <name> [--vault <path>]...` | Read a harness hook payload on stdin and log the file actions in it. Prints nothing and always exits 0. |
| `emit --agent <a> --op <op> --path <p> [--vault V] [--session s] [--sub s] [--from p] [--tool t]` | Log one event by hand. `--op` is `read`, `write`, `create`, `delete`, `rename`, `search`, `start` or `stop`. `--path` is optional for `start`, `stop` and `search`. |
| `register <vault>` | Create `<vault>/.agent-pulse/` and add the vault to the registry. |
| `unregister <vault>` | Remove the vault from the registry. Its `.agent-pulse` folder stays. |
| `vaults` | List registered vaults and their state (`ok`, `paused`, `not opted in`, `missing`). |
| `snippet <harness>` | Print the hook config and the file it belongs in. Harnesses: `claude`, `codex`, `gemini`, `antigravity`, `qwen`, `kimi`, `cursor`, `copilot`, `crush`, `droid`, `opencode`. |
| `doctor` | Check the registry, opt-in folder, `config.json`, write access and the last five events. |
| `stats [--vault V] [--json]` | Show event line count and disk usage (`events.jsonl`, `events.1.jsonl`, legacy log) as text or JSON. |
| `prune [--vault V] [--hours H] [--max-bytes B] [--json]` | Atomically drop events older than `H` hours and trim oldest lines until total bytes fit under `B` (removes rotated `events.1.jsonl`). Defaults to each vault's `config.json` limits. |
| `demo --vault V [--seconds 30]` | Write simulated agent activity (a main agent, two subagents, Codex and Antigravity) walking your linked notes. |
| `--version`, `--help` | Version and usage. |

## Environment

| Variable | Effect |
|---|---|
| `AGENT_PULSE_VAULT` | Extra vault paths, separated like `PATH` on your OS. |
| `AGENT_PULSE_DEBUG=1` | Print to stderr why an event was skipped. Hook mode is silent otherwise. |

## What gets logged

A line is written only if all of these hold:

- the vault has a `.agent-pulse/` folder and no `paused` file;
- the path resolves inside a registered vault (no `..`, UNC paths, `$` expansion or symlink escape);
- no path segment starts with `.`;
- the extension is in `extensions` (default `md`, `canvas`, `base`) and no `exclude` glob matches;
- `<vault>/.agent-pulse/config.json` parses (a malformed file stops logging for that vault).

Session and subagent ids are hashed (first 12 hex characters of SHA-256). Note contents, prompts and absolute paths are never written. The log rotates to `events.1.jsonl` at 512 KiB, and the CLI refuses to write through a symlink or hard link.

Optional limits in `<vault>/.agent-pulse/config.json`:

```json
{
  "exclude": ["Private/**"],
  "extensions": ["md", "canvas", "base"],
  "retentionHours": 168,
  "maxBytes": 2097152
}
```

When `retentionHours` or `maxBytes` is set, normal appends remain O(1) and atomic pruning runs automatically on log rotation (or immediately via `agent-pulse prune`). In `0.2.0`, glob matching uses an iterative checkpoint algorithm (no exponential backtracking) and event lines are serialized directly into a reusable string buffer with zero temporary allocations.

Event format: [PROTOCOL.md](../PROTOCOL.md). Hook snippets and support status: [docs/HARNESSES.md](../docs/HARNESSES.md).

## Develop

```sh
cd cli
cargo test
cargo clippy --all-targets -- -D warnings
cargo build --release
```

Tags that start with `cli-v` build and publish the release binaries (Windows, macOS and Linux on x86_64 and aarch64) with a `SHA256SUMS` file.

MIT licensed, see [LICENSE](../LICENSE).
