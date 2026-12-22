# Harness hook snippets

Every snippet runs `agent-pulse hook --agent <name>`. The harness passes its tool-call payload on stdin, and the CLI turns it into one line in `<vault>/.agent-pulse/events.jsonl`.

These are the outputs of `agent-pulse snippet <name>` with the absolute path of the binary replaced by `agent-pulse`. That works when `~/.agent-pulse/bin` (or `~/.cargo/bin`) is on the PATH of the program that starts the agent. For the most robust setup, run `agent-pulse snippet <name>` yourself: it fills in the full path, which also works for apps that do not read your shell profile.

- **Verified**: tested live, end to end, by the author (Claude Code, Codex, Antigravity).
- **Best-effort**: hook format and payload fields follow the harness's public documentation and are covered by unit tests in [`cli/src/tests.rs`](../cli/src/tests.rs), but were not run live. If one breaks, run the agent with `AGENT_PULSE_DEBUG=1` and open an issue with the output.

Harnesses without a usable hook (Cline, Roo Code, Trae) can report with `agent-pulse emit`, see the [README](../README.md#3-connect-your-agent). Support matrix: [README](../README.md#harness-support-matrix). Event format: [PROTOCOL.md](../PROTOCOL.md).

| Harness | Config file | Status |
|---|---|---|
| [Claude Code](#claude-code) | `~/.claude/settings.json` | Verified |
| [Codex](#codex) | `~/.codex/hooks.json` | Verified |
| [Gemini CLI](#gemini-cli) | `~/.gemini/settings.json` | Best-effort |
| [Antigravity](#antigravity) | `~/.gemini/config/hooks.json` | Verified (`agy` CLI) |
| [Qwen Code](#qwen-code) | `~/.qwen/settings.json` | Best-effort |
| [Kimi CLI](#kimi-cli) | `~/.kimi/config.toml` | Best-effort |
| [Cursor](#cursor) | `~/.cursor/hooks.json` | Best-effort |
| [Copilot CLI](#copilot-cli) | `~/.copilot/hooks/agent-pulse.json` | Best-effort |
| [Crush](#crush) | `crush.json` | Best-effort |
| [Droid](#droid) | `~/.factory/settings.json` | Best-effort |
| [opencode](#opencode) | `~/.config/opencode/plugins/agent-pulse.js` | Best-effort |

## Claude Code

**Status:** Verified. **File:** `~/.claude/settings.json` (merge into "hooks")

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent claude",
            "type": "command"
          }
        ],
        "matcher": "Read|Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell"
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent claude",
            "type": "command"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent claude",
            "type": "command"
          }
        ]
      }
    ]
  }
}
```

Also reports `SubagentStart` and `SubagentStop`, so subagents get their own lane. The `Bash` and `PowerShell` matchers let the CLI spot simple one-file reads such as `cat note.md`.

## Codex

**Status:** Verified. **File:** `~/.codex/hooks.json` (then run /hooks in Codex once to trust it)

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent codex",
            "type": "command"
          }
        ],
        "matcher": "apply_patch|Edit|Write|Bash|shell|exec_command|shell_command"
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent codex",
            "type": "command"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent codex",
            "type": "command"
          }
        ]
      }
    ]
  }
}
```

After saving, run `/hooks` once in Codex and trust the hook; untrusted hooks do not run. Codex has no read tool, so reads appear only for simple shell commands. Writes come from `apply_patch` (add, update, delete, move).

## Gemini CLI

**Status:** Best-effort. **File:** `~/.gemini/settings.json` (merge into "hooks"; timeout is in ms)

```json
{
  "hooks": {
    "AfterTool": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent gemini",
            "timeout": 5000,
            "type": "command"
          }
        ],
        "matcher": "read_file|read_many_files|write_file|replace"
      }
    ]
  }
}
```

The timeout is in milliseconds. No subagent information is documented.

## Antigravity

**Status:** Verified (`agy` CLI). **File:** `~/.gemini/config/hooks.json`

```json
{
  "agent-pulse": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent antigravity",
            "timeout": 10,
            "type": "command"
          }
        ],
        "matcher": "read_file|write_file|edit_file|view_file|write_to_file|replace_file_content|multi_replace_file_content"
      }
    ]
  }
}
```

The file is a map of named groups; `agent-pulse` is the group name. Hooks in `~/.gemini/antigravity-cli/settings.json` are not loaded. Hooks are reported to fire in the `agy` CLI but not reliably in the IDE. A subagent is detected when `rootConversationId` differs from `conversationId`.

## Qwen Code

**Status:** Best-effort. **File:** `~/.qwen/settings.json` (merge into "hooks")

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent qwen",
            "type": "command"
          }
        ],
        "matcher": "read_file|read_many_files|write_file|edit"
      }
    ],
    "SubagentStart": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent qwen",
            "type": "command"
          }
        ]
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent qwen",
            "type": "command"
          }
        ]
      }
    ]
  }
}
```

The user-level settings path follows Qwen Code's convention but was not confirmed in its documentation.

## Kimi CLI

**Status:** Best-effort. **File:** `~/.kimi/config.toml`

```toml
[[hooks]]
event = "PostToolUse"
matcher = "ReadFile|WriteFile|StrReplaceFile"
command = "agent-pulse hook --agent kimi"
timeout = 10
```

Append this block to the file; do not replace the file. The timeout is in seconds.

## Cursor

**Status:** Best-effort. **File:** `~/.cursor/hooks.json`

```json
{
  "hooks": {
    "afterFileEdit": [
      {
        "command": "agent-pulse hook --agent cursor"
      }
    ],
    "beforeReadFile": [
      {
        "command": "agent-pulse hook --agent cursor"
      }
    ],
    "subagentStart": [
      {
        "command": "agent-pulse hook --agent cursor"
      }
    ],
    "subagentStop": [
      {
        "command": "agent-pulse hook --agent cursor"
      }
    ]
  },
  "version": 1
}
```

Cursor reports subagents through `subagentStart` and `subagentStop`.

## Copilot CLI

**Status:** Best-effort. **File:** `~/.copilot/hooks/agent-pulse.json`

```json
{
  "hooks": {
    "postToolUse": [
      {
        "bash": "agent-pulse hook --agent copilot",
        "command": "agent-pulse hook --agent copilot",
        "powershell": "agent-pulse hook --agent copilot",
        "type": "command"
      }
    ]
  },
  "version": 1
}
```

Copilot CLI documents `bash` and `powershell` command variants; the snippet fills both.

## Crush

**Status:** Best-effort. **File:** `crush.json` (merge into "hooks")

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "command": "agent-pulse hook --agent crush",
        "matcher": "^(view|write|edit)$"
      }
    ]
  }
}
```

Crush runs hooks in its own embedded shell and uses the Claude Code format. Add the block to a project `crush.json` or your global Crush config.

## Droid

**Status:** Best-effort. **File:** `~/.factory/settings.json` (merge into "hooks")

```json
{
  "hooks": {
    "PostToolUse": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent droid",
            "type": "command"
          }
        ],
        "matcher": "Read|Edit|MultiEdit|Create|Write"
      }
    ],
    "SubagentStop": [
      {
        "hooks": [
          {
            "command": "agent-pulse hook --agent droid",
            "type": "command"
          }
        ]
      }
    ]
  }
}
```

Droid asks for an absolute path to the binary, so keep the full path that `agent-pulse snippet droid` prints. `SubagentStop` runs in the subagent's own session.

## opencode

**Status:** Best-effort. **File:** `~/.config/opencode/plugins/agent-pulse.js`

```js
import { spawn } from "node:child_process";

const EXE = "agent-pulse";

export const AgentPulse = async ({ directory }) => ({
  "tool.execute.after": async (input, output) => {
    const payload = JSON.stringify({
      tool: input?.tool,
      sessionID: input?.sessionID,
      args: input?.args ?? output?.args,
      cwd: directory,
    });
    try {
      const child = spawn(EXE, ["hook", "--agent", "opencode"], { stdio: ["pipe", "ignore", "ignore"] });
      child.on("error", () => {});
      child.stdin.on("error", () => {});
      child.stdin.end(payload);
    } catch {}
  },
});
```

opencode has no external-command hook, so a small plugin forwards each tool call to the CLI on stdin. The CLI skips anything that is not a note inside a registered vault.

## Local models and your own scripts

A model running on your computer has no hook of its own. The tool that lets it open notes can report for it, one call per note:

```bash
agent-pulse emit --agent ollama --op read --path "Projects/Atlas.md" --vault "/path/to/vault"
```

`ollama`, `lmstudio`, `llamacpp` and `local` (also with a suffix, such as `ollama-qwen`) get the square head and block trail of local models; `chatgpt` gets the OpenAI one. Any other name works and gets a color of its own.
