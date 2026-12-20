# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin follows [Semantic Versioning](https://semver.org/). The command line tool is versioned separately and released with `cli-v*` tags.

## [1.0.0] - 2026-12-20

First public release.

### Added

- Live view of AI agents reading and writing vault notes, fed by a JSON Lines log at `<vault>/.agent-pulse/events.jsonl` (protocol v1, see `PROTOCOL.md`).
- Floating pulse monitor: one lane per agent and subagent, read and write counts, 60-second sparkline, mini map, recent-events feed, pause, blur and a replay scrubber (1x, 4x, 16x) over the last 15 minutes.
- Pulse effects over the core Graph, Local graph and Galaxy View, in six styles (Comet, Synapse, Ripple, Constellation, Heat, Minimal), with duration, intensity and lane-count settings. Honors "reduce motion".
- Caption strip at the bottom of graph views, compact or full, pinned or auto-hiding.
- Per-agent colors adapted to the theme (contrast of at least 3:1), subagent shades, a color-blind-safe palette and per-agent color overrides.
- "You" lane for vault changes that no agent reported.
- Built-in demo (45 seconds) that needs no agent.
- Privacy controls: opt-in per vault, pause flag, exclude globs mirrored to `config.json`, note-name blur and clear-log.
- Settings tab with a guided "Connect agents" section and copyable hook snippets.
- Optional reading of the older Cortex Graph log (`.cortex/activity.jsonl`).
- 12 interface languages: English, Turkish, German, Spanish, French, Italian, Portuguese, Chinese, Japanese, Korean, Russian and Polish.
- Integration contract for other graph plugins: the `agent-pulse:event` workspace event and an `api` object with `on`, `recent`, `colorFor`, `style` and `claimNative`. Mindscape uses it to draw pulses natively.
- `agent-pulse` command line tool 0.1.0 (Rust): `hook`, `emit`, `register`, `unregister`, `vaults`, `snippet`, `doctor` and `demo`, plus install scripts for Windows, macOS and Linux that verify SHA-256 checksums.
- Hook support for Claude Code, Codex and Antigravity (verified live) and for Gemini CLI, Qwen Code, Kimi CLI, Cursor, Copilot CLI, Crush, Droid and opencode (best-effort, unit-tested payloads).
