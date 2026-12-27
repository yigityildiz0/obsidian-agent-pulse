# Agent Pulse event protocol (v1)

One JSON object per line (JSON Lines, UTF-8, `\n`). Writers append; readers tail.

## File location

| Item | Value |
|---|---|
| Primary file | `<vault>/.agent-pulse/events.jsonl` |
| Legacy file (read-only compatibility) | `<vault>/.cortex/activity.jsonl` (Cortex Graph format) |
| Pause flag | `<vault>/.agent-pulse/paused` exists → writers skip |
| Size cap | When the file exceeds 512 KiB the writer renames it to `events.1.jsonl` (replacing any older one) and starts a new file. Readers handle truncation/rotation by resetting their offset when the size shrinks. |

## Opt-in and vault registry

- Writers only write into a vault whose `<vault>/.agent-pulse/` folder already exists (the Obsidian plugin creates it when enabled). No folder → nothing is logged.
- Global registry of vaults for CLI writers: `~/.agent-pulse/vaults.json` → `{"vaults":["C:/Users/me/MyVault"]}` (absolute paths). Also `AGENT_PULSE_VAULT` env (OS path-list separator) and repeated `--vault` flags.
- Per-vault settings: `<vault>/.agent-pulse/config.json` → `{"exclude":["Private/**"],"extensions":["md","canvas","base"]}` (both optional; defaults shown).

## Event object

```json
{"v":1,"ts":1766246400123,"agent":"claude","session":"8f2c1a","sub":"a91b","subType":"Explore","op":"read","path":"Projects/Atlas.md","tool":"Read"}
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `v` | number | yes (v1) | Protocol version. Missing → legacy line. |
| `ts` | number | yes | Unix epoch milliseconds. Missing → reader uses arrival time. |
| `agent` | string | yes | Harness id, lowercase: `claude`, `codex`, `gemini`, `antigravity`, `qwen`, `kimi`, `cursor`, `copilot`, `opencode`, `crush`, `droid`, `cline`, `roo`, `chatgpt`, `ollama`, `lmstudio`, `llamacpp`, `human`, or any other `[a-z0-9_-]{1,32}`. Missing → `unknown`. |
| `session` | string | no | Short, non-reversible session id (writers hash the raw id; max 12 chars). |
| `sub` | string | no | Subagent id (hashed, max 12 chars). Absent = main agent. |
| `subType` | string | no | Subagent type/name as reported by the harness (e.g. `Explore`), max 40 chars. |
| `op` | string | yes | `read`, `write`, `create`, `delete`, `rename`, `search`, `start`, `stop`. `start`/`stop` mark a session or subagent lifecycle and carry no `path`. |
| `path` | string | for file ops | Vault-relative POSIX path (`/` separators, no leading `/`, no `..`). |
| `from` | string | no | Previous path, for `rename`. |
| `tool` | string | no | Tool name as the harness reported it, max 40 chars. |
| `model` | string | no | Model label if the harness exposes it, max 40 chars. |

Legacy line (`{"op":"read","path":"x.md"}`) is valid: `agent` becomes `unknown`, `ts` becomes arrival time.

## Privacy rules (writers MUST)

- Never write file contents, prompts, tool output, or absolute paths.
- Only write paths inside a registered vault, and skip any path segment starting with `.`.
- Honour the vault's exclude list (`<vault>/.agent-pulse/config.json` → `{"exclude":["Private/**","*secret*"]}`, glob, case-insensitive).
- Session/subagent ids are hashed (first 12 hex chars of SHA-256).

## Obsidian integration contract

Agent Pulse (plugin id `agent-pulse`) re-broadcasts every accepted event:

```ts
app.workspace.trigger('agent-pulse:event', ev: PulseEvent);
// PulseEvent = protocol fields + { id: number; color: string; lane: string; label: string; linkedToPrev: boolean }
```

And exposes `app.plugins.plugins['agent-pulse']?.api`:

```ts
interface AgentPulseApi {
  version: 1;
  on(cb: (ev: PulseEvent) => void): () => void;           // returns unsubscribe
  recent(ms?: number): PulseEvent[];                       // newest last
  colorFor(agent: string, sub?: string): string;           // CSS hex, theme-adapted
  // look = id of the look the caller draws in; may then answer with an effect made for it ('relay', 'current', ...). Unknown name: draw 'comet'
  style(look?: string): { name: 'comet'|'synapse'|'ripple'|'constellation'|'heat'|'minimal'|'target'|'beam'|'spark'|'orbit' | string; durationMs: number; intensity: number };
  claimNative(viewType: string, info?: { look?: () => string }): () => void;               // a view that draws pulses itself; Agent Pulse skips its 2D overlay for that view type
}
```

Views that render pulses natively (Mindscape) call `claimNative('mindscape-view')` on load and release on unload.
