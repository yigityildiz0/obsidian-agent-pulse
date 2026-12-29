<a id="english"></a>

**English** · [Türkçe](#turkce)

# Agent Pulse

<p align="center">
  <img src="assets/kapak-en.png" alt="Agent Pulse cover: Watch AI agents read and edit Obsidian notes." width="100%">
</p>

Watch your AI coding agents read and write your Obsidian vault, live.

[![Latest release](https://img.shields.io/github/v/release/yigityildiz0/obsidian-agent-pulse)](https://github.com/yigityildiz0/obsidian-agent-pulse/releases/latest)
[![License: MIT](https://img.shields.io/github/license/yigityildiz0/obsidian-agent-pulse)](LICENSE)
[![Obsidian 1.8.7+](https://img.shields.io/badge/Obsidian-1.8.7%2B-7C3AED)](manifest.json)
[![Desktop only](https://img.shields.io/badge/platform-desktop-555)](#privacy-and-security)
[![Network: none](https://img.shields.io/badge/network-none-2EA043)](#privacy-and-security)
[![Docs: EN | TR](https://img.shields.io/badge/docs-EN%20%7C%20TR-informational)](#turkce)

<p align="center">
  <img src="docs/assets/demo.gif" alt="Agent pulses moving through five Mindscape looks: Nerve, Circuit, Blossom, Bridges and Compass" width="100%">
</p>

> **New in 1.4:** thirteen effects made for one [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape) look each, **Match the open look**, suggestions for the look that is open, and a new settings page with moving previews. [All changes](CHANGELOG.md)

**Get started in three steps:**

1. **Install the plugin** and enable it in **Settings → Community plugins** ([how](#1-install-the-plugin)). Want a look first? Run the command **Start or stop demo**: it plays 45 seconds of made-up activity and writes nothing.
2. In the plugin settings press **Set up**, then [install the small command line tool](#install-the-cli).
3. Copy the hook for your agent from the same settings page ([where it goes](#3-connect-your-agent)). The next note your agent opens lights up.

Using [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape), the 3D view of your vault? The two work together: Mindscape draws the same pulses in space.

When an agent such as Claude Code, Codex or Gemini opens or edits a note, a small command in the agent's hook writes one line to a log inside your vault.
The Obsidian plugin follows that log and draws it: colored pulses travel across your graph, a caption strip names who is doing what, and a floating monitor lists every agent and subagent.
Each agent and each subagent gets its own color. Nothing leaves your computer.

```mermaid
flowchart LR
    A["AI agent<br/>Claude Code, Codex, Gemini, ..."] -->|"hook runs after<br/>each tool call"| C["agent-pulse CLI<br/>checks path and privacy rules"]
    C -->|"one line per event"| L[".agent-pulse/events.jsonl<br/>inside your vault"]
    L -->|"followed live"| P["Obsidian plugin"]
    P --> G["Graph pulses, captions,<br/>floating monitor"]
```

<p align="center">
  <a href="#install"><img alt="Install" src="https://img.shields.io/badge/Install-1D4ED8?style=for-the-badge"></a>
  <a href="#for-ai-agents"><img alt="For AI agents" src="https://img.shields.io/badge/For%20AI%20agents-1D4ED8?style=for-the-badge"></a>
  <a href="#features"><img alt="Features" src="https://img.shields.io/badge/Features-1D4ED8?style=for-the-badge"></a>
  <a href="#turkce"><img alt="Türkçe" src="https://img.shields.io/badge/T%C3%BCrk%C3%A7e-1D4ED8?style=for-the-badge"></a>
</p>

## What it does

**Who, and what they do, told by shape as well as color.** Each provider has its own head and trail; each operation has its own mark on the note. Reading opens outward, writing closes inward onto a solid core, searching sweeps like a radar.

<p align="center">
  <img src="docs/assets/signs.png" alt="Trails of Claude, Codex and ChatGPT, Gemini and Antigravity, local models and other agents; marks for read, write, search, create and delete" width="100%">
</p>

| | |
|---|---|
| <img src="docs/assets/monitor.png" alt="The floating pulse monitor with a session summary, an agent filter and five lanes, one of them an Explore subagent" width="100%"><br>**Floating monitor.** **Live** view (lanes, live counts, sparkline, mini map, session summary) plus a searchable **History** tab, storage readout, and multi-agent warnings. | <img src="docs/assets/core-graph.png" alt="Obsidian's core Graph view with pulse effects drawn over it" width="100%"><br>**Graph effects.** Pulses are drawn over the core Graph, the Local graph and Galaxy View. Mindscape draws them natively. |
| <img src="docs/assets/styles.png" alt="The six effect styles side by side: Comet, Synapse, Ripple, Constellation, Heat, Minimal" width="100%"><br>**Effect styles.** Comet, Synapse, Ripple, Constellation, Heat and Minimal, plus Target lock, Energy beam, Sparks and Orbit (not in the picture). Pick one in the monitor or in settings. | <img src="docs/assets/caption.png" alt="The caption strip at the bottom of a graph view: Claude reading a note, Codex writing a note" width="100%"><br>**Caption strip.** "Claude · Explore: reading Systems map" at the bottom of every graph view, so you know who caused which pulse. |

<p align="center">
  <img src="docs/assets/hero.png" alt="Agent Pulse: the floating monitor and colored pulses moving across an Obsidian graph" width="80%">
</p>

- **Live and History tabs:** watch active lanes in **Live**, or switch to **History** to inspect recorded actions over `15 min`–`30 days`–`All`, filtered by agent, action type or text search.
- **Per-agent colors** that adapt to your theme (contrast of at least 3:1) and have a color-blind-safe palette.
- **Subagents get their own lane** and a shade of the parent color, labeled with the type the harness reports (for example `Explore`).
- **Storage stays bounded:** default 7-day retention and 2 MB cap across active and rotated logs, mirrored to the Rust CLI, with live disk usage readout and one-click trim / two-click clear.
- **Works with 11 agent harnesses** through small hooks, see the [support matrix](#harness-support-matrix).
- **Private by default:** opt-in per vault, exclude patterns, hashed session ids, no note contents, no network.

## Install

You need three things: the plugin (Obsidian side), the CLI (writes the log) and one hook per agent you use. About five minutes.

### 1. Install the plugin

<details>
<summary><b>Community plugins</b> (once the listing is live)</summary>

1. Obsidian → **Settings → Community plugins → Browse**.
2. Search for **Agent Pulse**, then **Install** and **Enable**.

</details>

<details>
<summary><b>BRAT</b> (beta installer, works today)</summary>

1. Install the **BRAT** plugin from Community plugins and enable it.
2. Command palette → **BRAT: Add a beta plugin for testing**.
3. Paste `yigityildiz0/obsidian-agent-pulse`, then enable **Agent Pulse** under Community plugins.

</details>

<details>
<summary><b>Manual download</b></summary>

1. Open the [latest release](https://github.com/yigityildiz0/obsidian-agent-pulse/releases/latest) and download `main.js`, `manifest.json` and `styles.css` (or `agent-pulse.zip`, which also carries [UPDATE.md](UPDATE.md)).
2. Put the three files in `<your vault>/.obsidian/plugins/agent-pulse/` (create the folder).
3. Restart Obsidian, then enable **Agent Pulse** under **Settings → Community plugins**.

The plugin is desktop only, because it reads a log file from the vault folder.

</details>

<details>
<summary><b>Build from source</b></summary>

```sh
git clone https://github.com/yigityildiz0/obsidian-agent-pulse
cd obsidian-agent-pulse
npm ci
npm run build        # writes main.js, manifest.json and styles.css to dist/
```

Copy the three files from `dist/` into `<your vault>/.obsidian/plugins/agent-pulse/`.

</details>

### 2. Set up the vault

Open **Settings → Agent Pulse → Connect agents** and click **Set up**. This creates the `.agent-pulse` folder in your vault and registers the vault for the CLI. Nothing is logged in a vault that has not been set up.

### Install the CLI

The `agent-pulse` command is what your agents' hooks call. It is a single small Rust binary with no runtime dependencies. The scripts below download the latest `cli-v*` release from GitHub, check its SHA-256 checksum and copy it to `~/.agent-pulse/bin`.

<details>
<summary><b>Windows</b> (PowerShell)</summary>

```powershell
irm https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.ps1 | iex
```

If the script prints a PATH line at the end, run it once and open a new terminal.

</details>

<details>
<summary><b>macOS and Linux</b></summary>

```sh
curl -fsSL https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.sh | sh
```

If the script suggests a line for `~/.profile` or `~/.zshrc`, run it once and open a new terminal.

</details>

<details>
<summary><b>Build from source</b> (needs <a href="https://rustup.rs">Rust</a>)</summary>

```sh
git clone https://github.com/yigityildiz0/obsidian-agent-pulse
cd obsidian-agent-pulse
cargo install --path cli
```

Cargo puts `agent-pulse` in `~/.cargo/bin`, which is normally on your PATH already.

</details>

Then register your vault (skip this if you already clicked **Set up** in Obsidian) and check the result:

```sh
agent-pulse register "<path to your vault>"
agent-pulse doctor
```

### 3. Connect your agent

`agent-pulse snippet <harness>` prints the hook for one agent, with the full path to the binary already filled in, and the file it belongs in. Merge it into that file. If the file already has a `"hooks"` section, add the new entries next to the old ones instead of replacing it.

```sh
agent-pulse snippet claude
```

<details>
<summary><b>Claude Code</b> (verified)</summary>

1. Run `agent-pulse snippet claude`.
2. Merge the output into `~/.claude/settings.json`.
3. Start a new Claude Code session and ask it to read a note.

</details>

<details>
<summary><b>Codex</b> (verified)</summary>

1. Run `agent-pulse snippet codex`.
2. Save or merge the output in `~/.codex/hooks.json`.
3. In Codex, run `/hooks` once and trust the new hook. Codex ignores untrusted hooks.

Codex has no read tool, so reads show up only when it uses a plain shell command such as `cat`, `head` or `Get-Content` on one note.

</details>

<details>
<summary><b>Antigravity</b> (verified in the <code>agy</code> CLI)</summary>

1. Run `agent-pulse snippet antigravity`.
2. Save or merge the output in `~/.gemini/config/hooks.json`.

Hooks in `~/.gemini/antigravity-cli/settings.json` are not loaded. Reports say hooks do not fire reliably in the Antigravity IDE.

</details>

<details>
<summary><b>Gemini CLI, Qwen Code, Kimi CLI, Cursor, Copilot CLI, Crush, Droid, opencode</b> (best-effort)</summary>

Run `agent-pulse snippet <name>` with one of `gemini`, `qwen`, `kimi`, `cursor`, `copilot`, `crush`, `droid`, `opencode`, then follow the file path it prints. All snippets are also in [docs/HARNESSES.md](docs/HARNESSES.md).

</details>

<details>
<summary><b>Cline, Roo Code, Trae and others without hooks</b> (MCP fallback)</summary>

Agent Pulse does not ship an MCP server. Any bridge that sees an agent's file access, such as a small MCP tool that wraps note reads and writes, can report by running `agent-pulse emit` or by appending a [protocol](PROTOCOL.md) line itself:

```sh
agent-pulse emit --agent cline --op read --path "Projects/Atlas.md"
```

</details>

Finally, run **Agent Pulse: Start or stop demo** from the command palette to see the effects without an agent, then ask a connected agent to open a note.

## For AI agents

**Ask your AI agent to install this for you.** If you would rather not do this by hand, paste this prompt into your coding agent. It asks before it changes anything.

````text
Set up Agent Pulse for my Obsidian vault. Read these two files first:
https://github.com/yigityildiz0/obsidian-agent-pulse/blob/main/README.md
https://github.com/yigityildiz0/obsidian-agent-pulse/blob/main/docs/HARNESSES.md

My vault: <PATH TO MY VAULT>
My agent: <claude | codex | gemini | antigravity | qwen | kimi | cursor | copilot | crush | droid | opencode>

Do this in order and stop to ask me before steps 1 and 3:
1. Install the agent-pulse CLI with the install script for my operating system from the README
   ("Install the CLI"). Tell me what the script does before you run it.
2. Run: agent-pulse register "<PATH TO MY VAULT>"
3. Run: agent-pulse snippet <my agent>. Back up the config file it names, then merge the hook into
   it. Keep every hook I already have.
4. Run: agent-pulse doctor, and show me the output.
5. Tell me to enable the Agent Pulse plugin in Obsidian and run its demo command.

Do not edit any of my notes. Do not send anything over the network except downloads from GitHub.
````

Facts for agents reading this repo:

- Log: `<vault>/.agent-pulse/events.jsonl`, JSON Lines, schema in [PROTOCOL.md](PROTOCOL.md).
- A vault is logged only if `<vault>/.agent-pulse/` exists. `agent-pulse register` creates it.
- Hook mode (`agent-pulse hook --agent <name>`) reads the payload on stdin, never prints, and always exits 0. Set `AGENT_PULSE_DEBUG=1` to see why an event was skipped.
- `agent-pulse doctor` is the first thing to run when nothing appears.

## Features

**Monitor and captions**
- Floating, draggable, resizable monitor. `Escape` collapses it. Open it from the ribbon icon, the status bar item (`Pulse · n`) or the command palette.
- **Live** and **History** tabs:
  - **Live** shows one lane per active agent and subagent (operation icon, current note, read/write counts, 60-second sparkline), session summary (**Copy session summary** puts Markdown links on the clipboard), agent filter, mini map, and recent-events feed.
  - **History** reads recorded events from disk (`events.jsonl` and `events.1.jsonl`), lets you pick a time window (`15 min`, `1 hour`, `6 hours`, `24 hours`, `7 days`, `30 days`, `All`), filter by action type (*All*, *Writes*, *Reads*, *Searches*), agent, or text search (note path, agent, tool or model), and click any entry to open the note. The bottom bar shows used vs capped disk space with **Trim old logs** and two-click **Clear**.
- **Replay (inside Details):** replays the last 15 minutes from memory (up to 5,000 events) at `1×`, `4×` or `16×` using the **Play** button and **Replay position** scrubber. It is tucked inside **Details** to keep the footer calm and never writes files.
- **Recording-status note:** shows at a glance that AI agent hooks write directly to the vault log even when Obsidian is closed, while your own manual vault edits are logged only while Obsidian is open (and clearly states when paused).
- **Multiple-agent warning:** optional dismissible banner when `2–5+` distinct agents are active within the last 5 minutes (default `3+`, or `Off`), so forgotten background agents do not quietly waste resources.
- Caption strip on the Graph, Local graph, Galaxy View and Mindscape views. It can be compact or full, and pinned or auto-hiding after 20 seconds of silence.

<p align="center"><img src="docs/assets/effects.png" alt="The effects tab of the settings: thirteen cards with small moving pictures, each named after the Mindscape look it is made for" width="62%"></p>

**Graph effects**
- Ten general styles: Comet, Energy beam, Target lock, Orbit, Sparks, Synapse, Ripple, Constellation, Heat, Minimal.
- Thirteen styles made for one Mindscape look, such as *Relay (for Nerve)*. **Match the open look** picks them by itself.
- Pulses travel along links when the agent moves between linked notes, and in an arc otherwise. The last few steps of each agent stay as a line that fades (**Recent path**, Comet and Synapse).
- Own head and trail for Claude, OpenAI (Codex, ChatGPT), Google (Gemini, Antigravity), local models (Ollama, LM Studio, llama.cpp) and everyone else; own mark for read, write, search, create and delete.
- Agents working on the same note take places around it instead of covering each other. With more agents than **Simultaneous lanes**, the rest show as small rings.
- Every option in the settings has a reset button. Row spacing, caption strip and status bar item can be changed too.
- Settings: duration (400 to 6000 ms), intensity (0.2 to 1.5), simultaneous lanes (1 to 12). Honors the system "reduce motion" setting.
- The effects read the graph renderer in a read-only way. If a view cannot be read (for example an older Obsidian renderer), you get captions only and a one-time notice.

**Agents and colors**
- Fixed base colors for known agents, derived colors for others and for subagents. Override any color in settings.
- Color-blind-safe palette (Okabe-Ito).
- A "You" lane shows vault changes that no agent reported (create, modify, delete, rename of `.md`, `.canvas`, `.base` files). Turn it off with **Show vault changes**.

**Privacy and storage controls**
- Pause or resume from the monitor or the command palette. Pausing also writes a `paused` flag that CLI writers honor.
- **Log retention profile** (*Light* `24 hours / 1 MB`, *Balanced* `7 days / 2 MB` recommended default, *Extended* `30 days / 5 MB`, or *Custom* for exact **Log retention window** and **Maximum log size**) caps total disk usage across `events.jsonl` and `events.1.jsonl`, mirrored to `<vault>/.agent-pulse/config.json` for the Rust CLI.
- **Storage & cleanup:** live `B`/`KB`/`MB`/`GB` usage readout, **Trim old logs** (atomic prune) and two-click **Clear event log**.
- Excluded paths (one glob per line, for example `Private/**`) apply in the plugin and are mirrored to `<vault>/.agent-pulse/config.json` for the CLI.
- **Blur note names** for screenshots and screen sharing.

**Performance**
- The Rust CLI (`0.2.0`) uses an iterative checkpoint glob matcher (no exponential backtracking), zero-temp-allocation JSON line serialization, and O(1) normal appends with atomic pruning on rotation.
- The plugin uses binary search for `recent(ms)`, zero-copy `recolor()`, reused scratch buffers in `Scene` and `FileTail`, and skips sorting history when log lines are already newest-first.

**Other**
- 12 interface languages: English, Türkçe, Deutsch, Español, Français, Italiano, Português, 中文, 日本語, 한국어, Русский, Polski. Default follows Obsidian.
- Reads the older Cortex Graph log (`.cortex/activity.jsonl`) if you turn it on. It is switched on automatically only if that file exists the first time the plugin loads.
- Commands: toggle monitor, pause or resume, start or stop demo (45 seconds), copy hook snippet, copy session summary.

### Effects

**Thirteen effects made for Mindscape looks.** **Match the open look** (on by default) picks the right one by itself. Other graphs draw the closest general effect instead.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/relay.webp" alt="Relay effect in the Nerve look" width="100%"><br><b>Relay</b><br><sub>The signal leaps from station to station; each flares up and dies away.<br><b>Made for:</b> Nerve, Cortex</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/current.webp" alt="Current effect in the Timeline look" width="100%"><br><b>Current</b><br><sub>A shoal of lights drifts along the body, then the branch glows from its root.<br><b>Made for:</b> Timeline, Tree of life</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/charge.webp" alt="Charge effect in the Core look" width="100%"><br><b>Charge</b><br><sub>The spoke fires, the arc of the topic fills from both ends and discharges.<br><b>Made for:</b> Core, Supernova</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/sweep.webp" alt="Bearing effect in the Compass look" width="100%"><br><b>Bearing</b><br><sub>A needle swings from the middle onto the note and holds it.<br><b>Made for:</b> Compass</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/drop.webp" alt="Drop effect in the Wave look" width="100%"><br><b>Drop</b><br><sub>A drop falls, flat rings run over the water.<br><b>Made for:</b> Wave</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/veil.webp" alt="Hem of light effect in the Northern lights look" width="100%"><br><b>Hem of light</b><br><sub>Light runs along the hem and rains down.<br><b>Made for:</b> Northern lights, Jellyfish</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/pollen.webp" alt="Pollen effect in the Blossom look" width="100%"><br><b>Pollen</b><br><sub>The edge of the petal lights up on both sides, pollen rises from the note.<br><b>Made for:</b> Blossom</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/packet.webp" alt="Data packets effect in the Circuit look" width="100%"><br><b>Data packets</b><br><sub>Evenly spaced packets on the trace; the chip blinks when they arrive.<br><b>Made for:</b> Circuit, Helix</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/beacon.webp" alt="Beacon effect in the Islands look" width="100%"><br><b>Beacon</b><br><sub>A beam finds the island, its coast answers.<br><b>Made for:</b> Islands</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/pull.webp" alt="Pull effect in the Vortex look" width="100%"><br><b>Pull</b><br><sub>Lights circle the way and tighten towards its end.<br><b>Made for:</b> Vortex, Planets</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/span.webp" alt="Bridge effect in the Bridges look" width="100%"><br><b>Bridge</b><br><sub>A bridge grows from both notes, meets at the top and carries the light over.<br><b>Made for:</b> Bridges</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/weave.webp" alt="Weave effect in the Mandala look" width="100%"><br><b>Weave</b><br><sub>The thread is drawn once, and the pattern repeats it all the way round.<br><b>Made for:</b> Mandala, Web</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/refract.webp" alt="Refraction effect in the Crystal look" width="100%"><br><b>Refraction</b><br><sub>One ray goes in, three colors come out along the edges.<br><b>Made for:</b> Crystal</sub></td>
  </tr>
</table>

**Ten effects for every graph.** They work in the core Graph, the Local graph, Galaxy View and Mindscape. The pictures are close-ups from Mindscape's Minimal look.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/comet.webp" alt="Comet effect close to a note" width="100%"><br><b>Comet</b><br><sub>A head with a tail follows the link, a ring opens at the note.<br><b>Suggested for:</b> Minimal, Northern lights, Tree of life, Vortex, Bridges</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/beam.webp" alt="Energy beam effect close to a note" width="100%"><br><b>Energy beam</b><br><sub>A bright line joins both notes for a moment.<br><b>Suggested for:</b> Core, Circuit, Helix, Islands</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/target.webp" alt="Target lock effect close to a note" width="100%"><br><b>Target lock</b><br><sub>A frame closes in on the note.<br><b>Suggested for:</b> Compass, Minimal, Wave</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/orbit.webp" alt="Orbit effect close to a note" width="100%"><br><b>Orbit</b><br><sub>Small lights circle the note.<br><b>Suggested for:</b> Planets, Vortex, Blossom</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/spark.webp" alt="Sparks effect close to a note" width="100%"><br><b>Sparks</b><br><sub>The note throws sparks when the signal arrives.<br><b>Suggested for:</b> Crystal, Supernova, Blossom</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/synapse.webp" alt="Synapse effect close to a note" width="100%"><br><b>Synapse</b><br><sub>The link flashes like a firing nerve.<br><b>Suggested for:</b> Nerve, Cortex, Helix</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/ripple.webp" alt="Ripple effect close to a note" width="100%"><br><b>Ripple</b><br><sub>Rings spread from the note.<br><b>Suggested for:</b> Wave, Islands, Jellyfish</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/constellation.webp" alt="Constellation effect close to a note" width="100%"><br><b>Constellation</b><br><sub>A thin line joins the notes an agent visited.<br><b>Suggested for:</b> Mandala, Web, Bridges</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/heat.webp" alt="Heat effect close to a note" width="100%"><br><b>Heat</b><br><sub>Often used notes stay warm longer.<br><b>Suggested for:</b> Any graph</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/minimal.webp" alt="Minimal effect close to a note" width="100%"><br><b>Minimal</b><br><sub>A short glow, nothing else.<br><b>Suggested for:</b> Any graph</sub></td>
  </tr>
</table>

## Technical reference

### Settings overview

Options in **Settings → Agent Pulse** are grouped in workflow order:

| Section | Options |
|---|---|
| **Language** | Auto (follows Obsidian) or one of 12 languages |
| **Sources** | Enable live tracking, show your own vault edits, legacy Cortex log, recording-behavior note, **Log retention profile** (*Light* / *Balanced* / *Extended* / *Custom*), **Multiple-agent warning** |
| **Storage & cleanup** | Live disk usage readout (`B`/`KB`/`MB`/`GB` vs cap), **Trim old logs**, two-click **Clear event log** |
| **Look** | Effect cards with moving pictures, *Match the open look*, recommendations, shape legend, **Recent path**, duration, intensity, simultaneous lanes, quality tier, reduce motion |
| **Monitor and captions** | Row spacing (*Comfortable* / *Compact*), caption strip, status bar item |
| **Agent colors** | Color-blind-safe palette (Okabe-Ito) and per-agent color overrides |
| **Privacy** | **Blur note names**, excluded path globs |
| **Connect agents** | One-click **Set up**, CLI install link, copyable hook snippets, MCP note |
| **Related projects** | Links to Mindscape and Orkestra |
| **Reset all settings** | Two-click reset (keeps excluded paths and monitor position) |

### Harness support matrix

"Verified" means the author tested it live end to end. "Best-effort" means the hook config and payload parsing follow the harness's public documentation and are covered by unit tests in `cli/src/tests.rs`, but were not run live. Details and sources: [docs/HARNESSES.md](docs/HARNESSES.md).

| Harness | Reads | Writes | Subagents | Config file | Status |
|---|---|---|---|---|---|
| Claude Code | `Read`, simple shell reads | `Write`, `Edit`, `MultiEdit`, `NotebookEdit` | Yes (`SubagentStart`, `SubagentStop`, `agent_id`) | `~/.claude/settings.json` | Verified |
| Codex | Shell reads only (`cat`, `head`, `Get-Content`, `sed -n`) | `apply_patch` (add, update, delete, move) | Start and stop events | `~/.codex/hooks.json` (trust with `/hooks`) | Verified |
| Antigravity | `read_file`, `view_file` | `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content` | Yes (child conversation ids) | `~/.gemini/config/hooks.json` | Verified (`agy` CLI) |
| Gemini CLI | `read_file`, `read_many_files` | `write_file`, `replace` | No | `~/.gemini/settings.json` | Best-effort |
| Qwen Code | `read_file`, `read_many_files` | `write_file`, `edit` | Yes (`agent_id`, start and stop) | `~/.qwen/settings.json` | Best-effort |
| Kimi CLI | `ReadFile` | `WriteFile`, `StrReplaceFile` | No | `~/.kimi/config.toml` | Best-effort |
| Cursor | `beforeReadFile` | `afterFileEdit` | Start and stop events | `~/.cursor/hooks.json` | Best-effort |
| Copilot CLI | `view` | `create`, `edit` | Yes, when the payload has `agentId` | `~/.copilot/hooks/agent-pulse.json` | Best-effort |
| Crush | `view` | `write`, `edit` | No | `crush.json` | Best-effort |
| Droid | `Read` | `Edit`, `MultiEdit`, `Create`, `Write` | Stop events only | `~/.factory/settings.json` | Best-effort |
| opencode | `read` | `write`, `edit` | No | `~/.config/opencode/plugins/agent-pulse.js` | Best-effort |
| MCP fallback (Cline, Roo Code, ...) | Whatever your bridge reports | Whatever your bridge reports | Optional (`--sub`) | None. Call `agent-pulse emit` | Best-effort |

Search tools (`grep`, `glob`, `find`) are ignored. Hooks only fire on built-in tools, so a read done through an arbitrary script is not seen.

### CLI commands

| Command | What it does |
|---|---|
| `agent-pulse hook --agent <name> [--vault <path>]...` | Reads a hook payload on stdin and logs it. Silent, always exits 0. |
| `agent-pulse emit --agent <a> --op <op> --path <p> [--vault V] [--session s] [--sub s] [--from p] [--tool t]` | Logs one event by hand. |
| `agent-pulse register <vault>` / `unregister <vault>` / `vaults` | Manage `~/.agent-pulse/vaults.json`. `register` also creates `<vault>/.agent-pulse/`. |
| `agent-pulse snippet <harness>` | Prints the hook config and where to put it. |
| `agent-pulse doctor` | Checks vaults, opt-in folder, config, write access and the last events. |
| `agent-pulse stats [--vault V] [--json]` | Shows event line counts and disk usage (`events.jsonl`, `events.1.jsonl`, legacy log) as text or JSON. |
| `agent-pulse prune [--vault V] [--hours H] [--max-bytes B] [--json]` | Atomically prunes events older than `H` hours and trims oldest lines until total bytes fit under `B`. Defaults to each vault's `config.json`. |
| `agent-pulse demo --vault V [--seconds 30]` | Writes simulated agent activity into a registered vault. |

Environment: `AGENT_PULSE_VAULT` adds vaults (OS path-list separator), `AGENT_PULSE_DEBUG=1` explains skipped events. More in [cli/README.md](cli/README.md).

### Files

| Path | Written by | Purpose |
|---|---|---|
| `<vault>/.agent-pulse/events.jsonl` | CLI | Event log. Rotates at 512 KiB to `events.1.jsonl`; pruned atomically on rotation when limits are configured. |
| `<vault>/.agent-pulse/config.json` | Plugin (exclude, retention, size cap), you | `{"exclude":["Private/**"],"extensions":["md","canvas","base"],"retentionHours":168,"maxBytes":2097152}` — all keys optional. A malformed file stops all logging for that vault. |
| `<vault>/.agent-pulse/paused` | Plugin | Pause flag. Writers skip while it exists. |
| `~/.agent-pulse/vaults.json` | CLI, plugin (**Set up**) | Registry of vaults the CLI may write to. |
| `<vault>/.obsidian/plugins/agent-pulse/data.json` | Obsidian | Plugin settings. |

### Event protocol

One JSON object per line. Full field list and rules: [PROTOCOL.md](PROTOCOL.md).

```json
{"v":1,"ts":1766246400123,"agent":"claude","session":"8f2c1a","sub":"a91b","subType":"Explore","op":"read","path":"Projects/Atlas.md","tool":"Read"}
```

`op` is one of `read`, `write`, `create`, `delete`, `rename`, `search`, `start`, `stop`. `path` is always vault-relative with `/` separators. `start` and `stop` mark a session or subagent and carry no path. The plugin rejects absolute paths, `..`, hidden segments, control characters and lines over 16 KiB.

### Integrate with other graph plugins

Agent Pulse re-broadcasts every accepted event as a workspace event and exposes a small API. Both are versioned (`version: 1`).

```ts
import { Events, Plugin } from 'obsidian';

interface PulseEvent {
  id: number; ts: number; agent: string; sub?: string; subType?: string;
  op: 'read' | 'write' | 'create' | 'delete' | 'rename' | 'search' | 'start' | 'stop';
  path?: string; from?: string;
  color: string; lane: string; label: string; linkedToPrev: boolean; prev?: string;
}
interface AgentPulseApi {
  version: 1;
  on(cb: (ev: PulseEvent) => void): () => void;      // returns unsubscribe
  recent(ms?: number): PulseEvent[];                  // newest last
  colorFor(agent: string, sub?: string): string;      // CSS hex, adapted to the theme
  style(look?: string): { name: string; durationMs: number; intensity: number };
  claimNative(viewType: string): () => void;          // returns release
}

export default class MyGraphPlugin extends Plugin {
  onload() {
    // Option A: workspace event, no setup needed
    const ws = this.app.workspace as unknown as Events;
    this.registerEvent(ws.on('agent-pulse:event', (...args: unknown[]) => {
      const ev = args[0] as PulseEvent;
      if (ev.path) this.pulse(ev.path, ev.color);
    }));

    // Option B: the API, for colors, history and claiming a view
    this.app.workspace.onLayoutReady(() => {
      const api = (this.app as any).plugins?.plugins?.['agent-pulse']?.api as AgentPulseApi | undefined;
      if (api?.version !== 1) return;
      this.register(api.claimNative('galaxy-view'));  // see below
      for (const ev of api.recent(60_000)) this.pulse(ev.path, ev.color);
    });
  }
  pulse(path: string | undefined, color: string) { /* draw it */ }
}
```

`claimNative(viewType)` tells Agent Pulse that a view draws pulses itself, so it skips its own canvas overlay for that view type and keeps only the caption strip. It matters for the view types Agent Pulse otherwise covers: `graph`, `localgraph`, `galaxy-view` and `mindscape-view`. Mindscape does exactly this. For any other view type, subscribe to the event and draw your own effects.

### Develop

```sh
npm ci
npm run build   # tsc + esbuild → dist/
npm test        # vitest
npm run lint
cd cli && cargo test
```

## Privacy and security

Agent Pulse is built so that it can show what agents touch without becoming a second place where your notes live.

**What it reads**
- `<vault>/.agent-pulse/events.jsonl` (and `events.1.jsonl`), and `.cortex/activity.jsonl` only if you enable the legacy option.
- Obsidian's own vault events (create, modify, delete, rename) and its link index, to draw the "You" lane and to know which notes are linked.
- Read-only properties of the graph renderer, to place pulses on nodes.
- The CLI reads the hook payload on stdin, `~/.agent-pulse/vaults.json` and each vault's `config.json`. It checks that a note exists but never opens a note to read it. The only exception is `agent-pulse demo`, which scans note links to make believable fake activity.

**What it writes**
- Events, only into `<vault>/.agent-pulse/events.jsonl`. The log file must be a plain file: the CLI refuses symlinks and hard links.
- `<vault>/.agent-pulse/config.json` and the `paused` flag, from the plugin.
- `~/.agent-pulse/vaults.json`, outside the vault, when you click **Set up** or run `agent-pulse register`. The plugin refuses to overwrite a registry it cannot parse.
- Plugin settings in Obsidian's `data.json`.
- It never edits, moves or deletes your notes.

**What an event contains:** agent id, hashed session id, hashed subagent id, subagent type, tool name, an optional model label, the operation and the vault-relative path. It never contains note contents, prompts, tool output or absolute paths. Session and subagent ids are the first 12 hex characters of a SHA-256 hash.

**Rules the CLI enforces before it logs anything**
- The vault must be opted in (the `.agent-pulse` folder exists) and not paused.
- Only `md`, `canvas` and `base` files by default, only inside a registered vault, and never a path with a segment that starts with `.`.
- Your exclude globs win, case-insensitively. If `config.json` is malformed, nothing is logged (fail closed).
- Paths with `..`, UNC paths, `$` expansions, Windows alternate data streams and symlinks that leave the vault are rejected.

**Network and telemetry:** none. Neither the plugin nor the CLI opens a network connection, and there are no analytics or update checks. The only network use is the install scripts, which download a release from GitHub when you choose to run them and verify its SHA-256 checksum.

**Good to know**
- Note names and folder paths are stored in plain text in the log, so anyone who can read your vault folder can read them. If a sync or backup tool includes hidden folders, add `.agent-pulse/` to its ignore list.
- The log is untrusted input: another program can append lines to it. The plugin validates every line, and the worst a bad line can do is show a pulse on a note that exists.
- Hooks run with your user rights on every matching tool call. Read a snippet before you paste it. Yours should contain nothing except `agent-pulse hook --agent <name>`.
- A `Bash` or `PowerShell` hook payload contains the command the agent ran. The CLI only looks at it to find a simple one-file read and never stores it.

## Updating

Tell your AI assistant **“update”**: the plugin's `main.js` starts with a link to [UPDATE.md](UPDATE.md), which gives it the repository, your version and the safe steps.

## Uninstalling

1. Remove the hook you added to each agent (the lines that call `agent-pulse`, see [Connect your agent](#3-connect-your-agent)).
2. **Settings, Community plugins**, find **Agent Pulse**, press the bin icon.
3. Delete the log folder `.agent-pulse` in your vault and, for the command line tool, `.agent-pulse` in your user folder.

Your notes are not affected.

## Credits and license

Made by [Yiğit Yıldız](https://github.com/yigityildiz0). MIT licensed, see [LICENSE](LICENSE). Color-blind-safe palette: Okabe and Ito. The legacy log format is the one used by Cortex Graph. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Related projects

| Project | What it is |
|---|---|
| [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape) | A 3D view of your vault that draws Agent Pulse events natively. |
| [Orkestra](https://github.com/yigityildiz0/orkestra) | A Claude Code skill that routes sub-agent work across Claude, Codex, Gemini and free models. |
| [Claude Pixel Office](https://github.com/yigityildiz0/claude-pixel-office) | A pixel-art office where each Claude Code subagent sits at its own desk. |

---

<a id="turkce"></a>

[English](#english) · **Türkçe**

<p align="center">
  <img src="assets/kapak-tr.png" alt="Agent Pulse kapağı: Ajanların Obsidian’da ne yaptığını canlı izle." width="100%">
</p>

# Agent Pulse

Yapay zekâ kodlama ajanlarının Obsidian kasanı okuyup yazışını canlı izle.

[![Son sürüm](https://img.shields.io/github/v/release/yigityildiz0/obsidian-agent-pulse)](https://github.com/yigityildiz0/obsidian-agent-pulse/releases/latest)
[![Lisans: MIT](https://img.shields.io/github/license/yigityildiz0/obsidian-agent-pulse)](LICENSE)
[![Obsidian 1.8.7+](https://img.shields.io/badge/Obsidian-1.8.7%2B-7C3AED)](manifest.json)
[![Yalnız masaüstü](https://img.shields.io/badge/platform-masa%C3%BCst%C3%BC-555)](#gizlilik-ve-guvenlik)
[![Ağ: yok](https://img.shields.io/badge/a%C4%9F-yok-2EA043)](#gizlilik-ve-guvenlik)

<p align="center">
  <img src="docs/assets/demo.gif" alt="Beş Mindscape görünümünde dolaşan ajan nabızları: Sinir, Devre, Açılım, Köprüler ve Pusula" width="100%">
</p>

> **1.4 ile gelenler:** her biri bir [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape) görünümü için yapılmış on üç efekt, **Açık görünüme uy**, açık görünüme göre öneriler ve hareketli önizlemeli yeni ayar sayfası. [Bütün değişiklikler](CHANGELOG.md)

**Üç adımda başla:**

1. **Eklentiyi kur** ve **Ayarlar → Topluluk eklentileri** bölümünden aç ([nasıl](#1-eklentiyi-kur)). Önce görmek istersen **Demoyu başlat ya da durdur** komutunu çalıştır: 45 saniyelik uydurma bir etkinlik oynatır, hiçbir şey yazmaz.
2. Eklenti ayarlarında **Kur** düğmesine bas, sonra [küçük komut satırı aracını kur](#cli-kurulumu).
3. Ajanının hook'unu aynı ayar sayfasından kopyala ([nereye konur](#3-ajanını-bağla)). Ajanının açacağı bir sonraki not ışıldar.

Kasanı 3B gösteren [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape) eklentisini kullanıyorsan ikisi birlikte çalışır: Mindscape aynı darbeleri uzayda çizer.

Claude Code, Codex ya da Gemini gibi bir ajan bir notu açtığında ya da düzenlediğinde, ajanın hook'undaki küçük bir komut kasanın içindeki bir günlüğe tek satır yazar.
Obsidian eklentisi bu günlüğü izler ve çizer: renkli darbeler grafiğinde dolaşır, alt şeritte kimin ne yaptığı yazar, yüzen bir monitör de her ajanı ve alt ajanı listeler.
Her ajanın ve her alt ajanın kendi rengi var. Hiçbir veri bilgisayarından çıkmaz.

```mermaid
flowchart LR
    A["Yapay zekâ ajanı<br/>Claude Code, Codex, Gemini, ..."] -->|"her araç çağrısından<br/>sonra hook çalışır"| C["agent-pulse CLI<br/>yolu ve gizlilik kurallarını denetler"]
    C -->|"olay başına bir satır"| L[".agent-pulse/events.jsonl<br/>kasanın içinde"]
    L -->|"canlı izlenir"| P["Obsidian eklentisi"]
    P --> G["Grafik darbeleri, alt yazı,<br/>yüzen monitör"]
```

<p align="center">
  <a href="#kurulum"><img alt="Kurulum" src="https://img.shields.io/badge/Kurulum-1D4ED8?style=for-the-badge"></a>
  <a href="#yapay-zeka-ajanlari-icin"><img alt="Yapay zekâ ajanları için" src="https://img.shields.io/badge/Yapay%20zek%C3%A2%20ajanlar%C4%B1%20i%C3%A7in-1D4ED8?style=for-the-badge"></a>
  <a href="#ozellikler"><img alt="Özellikler" src="https://img.shields.io/badge/%C3%96zellikler-1D4ED8?style=for-the-badge"></a>
  <a href="#english"><img alt="English" src="https://img.shields.io/badge/English-1D4ED8?style=for-the-badge"></a>
</p>

## Ne yapar

**Kim, ne yapıyor: renkle birlikte şekil de söyler.** Her sağlayıcının kendi başı ve izi, her işlemin notun üzerinde kendi işareti var. Okuma dışa açılır, yazma içe kapanıp dolu bir çekirdeğe oturur, arama radar gibi tarar.

<p align="center">
  <img src="docs/assets/signs.png" alt="Claude, Codex ve ChatGPT, Gemini ve Antigravity, yerel modeller ve diğer ajanların izleri; okuma, yazma, arama, oluşturma ve silme işaretleri" width="100%">
</p>

| | |
|---|---|
| <img src="docs/assets/monitor.png" alt="Oturum özeti, ajan süzgeci ve biri Explore alt ajanı olan beş şeritle yüzen monitör" width="100%"><br>**Yüzen monitör.** **Canlı** görünüm (şeritler, canlı sayaçlar, etkinlik çizgisi, mini harita, oturum özeti), aranabilir **Geçmiş** sekmesi, depolama göstergesi ve çoklu uygulama uyarıları. | <img src="docs/assets/core-graph.png" alt="Obsidian'ın çekirdek Graf görünümü ve üstüne çizilen darbe efektleri" width="100%"><br>**Grafik efektleri.** Darbeler çekirdek Graf, Yerel graf ve Galaxy View üzerine çizilir. Mindscape bunları kendi içinde çizer. |
| <img src="docs/assets/styles.png" alt="Yan yana altı efekt stili: Comet, Synapse, Ripple, Constellation, Heat, Minimal" width="100%"><br>**Efekt stilleri.** Comet, Synapse, Ripple, Constellation, Heat ve Minimal; ayrıca Hedef kilidi, Enerji hattı, Kıvılcım ve Yörünge (görselde yok). Monitörden ya da ayarlardan seç. | <img src="docs/assets/caption.png" alt="Graf görünümünün altındaki alt yazı şeridi: Claude bir notu okuyor, Codex bir notu yazıyor" width="100%"><br>**Alt yazı şeridi.** Her graf görünümünün altında "Claude · Explore: Sistem haritası okunuyor" gibi bir satır; hangi darbeyi kimin yaptığı belli olur. |

<p align="center">
  <img src="docs/assets/hero.png" alt="Agent Pulse: yüzen monitör ve Obsidian grafiğinde dolaşan renkli darbeler" width="80%">
</p>

- **Canlı ve Geçmiş sekmeleri.** **Canlı** sekmede etkin şeritleri izle; **Geçmiş** sekmede `15 dk`–`30 gün`–`Tümü` aralığında ajana, işlem türüne ya da metne göre ara.
- **Ajan başına renk.** Renkler temana uyar (kontrast en az 3:1), renk körlüğüne uygun bir palet de var.
- **Alt ajanlar kendi şeridini alır.** Üst ajanın renginin bir tonunu kullanır, etiketinde harness'in bildirdiği tür görünür (örneğin `Explore`).
- **Disk şişmez.** Varsayılan 7 gün saklama ve 2 MB üst sınır Rust CLI ile paylaşılır; canlı boyut göstergesi, **Sıkıştır** ve iki tıkla temizleme vardır.
- **11 ajan harness'iyle çalışır.** Küçük hook'lar yeter, ayrıntı [destek tablosunda](#harness-destek-tablosu).
- **Varsayılanı gizlilik.** Kasa başına açık izin, hariç tutma desenleri, özetlenmiş oturum kimlikleri, not içeriği yok, ağ yok.

## Kurulum

Üç parça gerekir: eklenti (Obsidian tarafı), CLI (günlüğü yazar) ve kullandığın her ajan için bir hook. Yaklaşık beş dakika sürer.

### 1. Eklentiyi kur

<details>
<summary><b>Topluluk eklentileri</b> (listeleme yayına girince)</summary>

1. Obsidian → **Ayarlar → Topluluk eklentileri → Gözat**.
2. **Agent Pulse** diye ara, **Yükle**'ye ve **Etkinleştir**'e bas.

</details>

<details>
<summary><b>BRAT</b> (beta kurucusu, bugün çalışır)</summary>

1. Topluluk eklentilerinden **BRAT**'ı kur ve etkinleştir.
2. Komut paleti → **BRAT: Add a beta plugin for testing**.
3. `yigityildiz0/obsidian-agent-pulse` yaz, sonra Topluluk eklentilerinde **Agent Pulse**'ı etkinleştir.

</details>

<details>
<summary><b>Elle indirme</b></summary>

1. [Son sürümü](https://github.com/yigityildiz0/obsidian-agent-pulse/releases/latest) aç; `main.js`, `manifest.json` ve `styles.css` dosyalarını indir (ya da [UPDATE.md](UPDATE.md) dosyasını da taşıyan `agent-pulse.zip`).
2. Üç dosyayı `<kasan>/.obsidian/plugins/agent-pulse/` klasörüne koy (klasörü sen oluştur).
3. Obsidian'ı yeniden başlat, **Ayarlar → Topluluk eklentileri** altında **Agent Pulse**'ı etkinleştir.

Eklenti yalnız masaüstünde çalışır, çünkü kasa klasöründeki bir günlük dosyasını okur.

</details>

<details>
<summary><b>Kaynaktan derleme</b></summary>

```sh
git clone https://github.com/yigityildiz0/obsidian-agent-pulse
cd obsidian-agent-pulse
npm ci
npm run build        # main.js, manifest.json ve styles.css dosyalarını dist/ içine yazar
```

`dist/` içindeki üç dosyayı `<kasan>/.obsidian/plugins/agent-pulse/` klasörüne kopyala.

</details>

### 2. Kasayı hazırla

**Ayarlar → Agent Pulse → Ajanları bağla** bölümünde **Kur**'a tıkla. Bu, kasada `.agent-pulse` klasörünü oluşturur ve kasayı CLI için kaydeder. Hazırlanmamış bir kasaya hiçbir şey yazılmaz.

### CLI kurulumu

<a id="cli-kurulumu"></a>

`agent-pulse` komutunu ajanlarının hook'ları çağırır. Tek, küçük bir Rust programıdır ve ek bir çalışma ortamı istemez. Aşağıdaki betikler en son `cli-v*` sürümünü GitHub'dan indirir, SHA-256 sağlama toplamını doğrular ve `~/.agent-pulse/bin` klasörüne koyar.

<details>
<summary><b>Windows</b> (PowerShell)</summary>

```powershell
irm https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.ps1 | iex
```

Betik sonunda bir PATH satırı yazdırırsa onu bir kez çalıştır ve yeni bir terminal aç.

</details>

<details>
<summary><b>macOS ve Linux</b></summary>

```sh
curl -fsSL https://raw.githubusercontent.com/yigityildiz0/obsidian-agent-pulse/main/scripts/install.sh | sh
```

Betik `~/.profile` ya da `~/.zshrc` için bir satır önerirse onu bir kez çalıştır ve yeni bir terminal aç.

</details>

<details>
<summary><b>Kaynaktan derleme</b> (<a href="https://rustup.rs">Rust</a> gerekir)</summary>

```sh
git clone https://github.com/yigityildiz0/obsidian-agent-pulse
cd obsidian-agent-pulse
cargo install --path cli
```

Cargo, `agent-pulse` programını `~/.cargo/bin` içine koyar; bu klasör genellikle zaten PATH'tedir.

</details>

Ardından kasanı kaydet (Obsidian'da **Kur**'a bastıysan bu adımı atla) ve sonucu denetle:

```sh
agent-pulse register "<kasanın yolu>"
agent-pulse doctor
```

### 3. Ajanını bağla

`agent-pulse snippet <harness>` komutu bir ajanın hook'unu, programın tam yolu doldurulmuş hâlde ve konması gereken dosya adıyla birlikte yazdırır. Çıktıyı o dosyaya ekle. Dosyada zaten bir `"hooks"` bölümü varsa eskisini silme, yeni girdileri yanına ekle.

```sh
agent-pulse snippet claude
```

<details>
<summary><b>Claude Code</b> (doğrulandı)</summary>

1. `agent-pulse snippet claude` komutunu çalıştır.
2. Çıktıyı `~/.claude/settings.json` dosyasına ekle.
3. Yeni bir Claude Code oturumu başlat ve bir notu okumasını iste.

</details>

<details>
<summary><b>Codex</b> (doğrulandı)</summary>

1. `agent-pulse snippet codex` komutunu çalıştır.
2. Çıktıyı `~/.codex/hooks.json` dosyasına kaydet ya da ekle.
3. Codex içinde `/hooks` komutunu bir kez çalıştırıp yeni hook'a güven ver. Codex güvenilmeyen hook'ları çalıştırmaz.

Codex'in okuma aracı yoktur. Okumalar yalnız tek bir not üzerinde `cat`, `head` ya da `Get-Content` gibi düz bir kabuk komutu kullandığında görünür.

</details>

<details>
<summary><b>Antigravity</b> (<code>agy</code> CLI'de doğrulandı)</summary>

1. `agent-pulse snippet antigravity` komutunu çalıştır.
2. Çıktıyı `~/.gemini/config/hooks.json` dosyasına kaydet ya da ekle.

`~/.gemini/antigravity-cli/settings.json` içindeki hook'lar yüklenmez. Bildirilenlere göre hook'lar Antigravity IDE'de güvenilir çalışmıyor.

</details>

<details>
<summary><b>Gemini CLI, Qwen Code, Kimi CLI, Cursor, Copilot CLI, Crush, Droid, opencode</b> (en iyi çaba)</summary>

`agent-pulse snippet <ad>` komutunu `gemini`, `qwen`, `kimi`, `cursor`, `copilot`, `crush`, `droid` ya da `opencode` ile çalıştır, yazdırdığı dosya yolunu izle. Tüm örnekler [docs/HARNESSES.md](docs/HARNESSES.md) dosyasında da var.

</details>

<details>
<summary><b>Cline, Roo Code, Trae ve hook'u olmayan diğerleri</b> (MCP yedeği)</summary>

Agent Pulse bir MCP sunucusuyla gelmez. Ajanın dosya erişimini gören herhangi bir köprü (örneğin not okuma ve yazmayı saran küçük bir MCP aracı) `agent-pulse emit` komutunu çalıştırarak ya da [protokole](PROTOCOL.md) uygun bir satırı kendisi ekleyerek bildirim yapabilir:

```sh
agent-pulse emit --agent cline --op read --path "Projects/Atlas.md"
```

</details>

Son olarak komut paletinden **Agent Pulse: Start or stop demo** komutunu çalıştırıp efektleri ajansız gör, sonra bağlı bir ajandan bir not açmasını iste.

## Yapay zekâ ajanları için

<a id="yapay-zeka-ajanlari-icin"></a>

**Kurulumu yapay zekâ ajanına yaptır.** Bunu elle yapmak istemezsen aşağıdaki istemi kodlama ajanına yapıştır. Bir şeyi değiştirmeden önce sana sorar.

````text
Obsidian kasam için Agent Pulse'ı kur. Önce şu iki dosyayı oku:
https://github.com/yigityildiz0/obsidian-agent-pulse/blob/main/README.md
https://github.com/yigityildiz0/obsidian-agent-pulse/blob/main/docs/HARNESSES.md

Kasam: <KASANIN YOLU>
Ajanım: <claude | codex | gemini | antigravity | qwen | kimi | cursor | copilot | crush | droid | opencode>

Sırayla yap; 1. ve 3. adımdan önce dur ve bana sor:
1. README'deki ("Install the CLI") işletim sistemime uygun kurulum betiğiyle agent-pulse CLI'sini kur.
   Çalıştırmadan önce betiğin ne yaptığını anlat.
2. Çalıştır: agent-pulse register "<KASANIN YOLU>"
3. Çalıştır: agent-pulse snippet <ajanım>. Adını yazdığı yapılandırma dosyasının yedeğini al, hook'u
   içine ekle. Zaten var olan hiçbir hook'umu silme.
4. Çalıştır: agent-pulse doctor ve çıktıyı bana göster.
5. Bana Agent Pulse eklentisini Obsidian'da etkinleştirmemi ve demo komutunu çalıştırmamı söyle.

Hiçbir notumu değiştirme. GitHub'dan indirme dışında ağ üzerinden hiçbir şey gönderme.
````

Bu depoyu okuyan ajanlar için kısa bilgiler:

- Günlük: `<kasa>/.agent-pulse/events.jsonl`, JSON Lines biçiminde; şema [PROTOCOL.md](PROTOCOL.md) dosyasında.
- Bir kasaya yalnız `<kasa>/.agent-pulse/` klasörü varsa yazılır. `agent-pulse register` bu klasörü oluşturur.
- Hook kipi (`agent-pulse hook --agent <ad>`) yükü stdin'den okur, hiçbir şey yazdırmaz ve her zaman 0 koduyla çıkar. Bir olayın neden atlandığını görmek için `AGENT_PULSE_DEBUG=1` ayarla.
- Hiçbir şey görünmüyorsa ilk çalıştırılacak komut `agent-pulse doctor`.

## Özellikler

<a id="ozellikler"></a>

**Monitör ve alt yazılar**
- Yüzen, sürüklenebilen, boyutu değişen monitör. `Escape` onu küçültür. Şerit simgesinden, durum çubuğundaki `Pulse · n` öğesinden ya da komut paletinden açılır.
- **Canlı** ve **Geçmiş** sekmeleri:
  - **Canlı**: her etkin ajan ve alt ajan için bir şerit (işlem simgesi, güncel not, okuma/yazma sayıları, 60 saniyelik çizgi), oturum özeti (**Oturum özetini kopyala** bağlantılı Markdown verir), ajan süzgeci, mini harita ve son olaylar akışı.
  - **Geçmiş**: diskteki kayıtları (`events.jsonl` ve `events.1.jsonl`) okur; zaman aralığı (`15 dk`, `1 saat`, `6 saat`, `24 saat`, `7 gün`, `30 gün`, `Tümü`), işlem türü (*Tümü*, *Yazma*, *Okuma*, *Arama*), ajan ve metin araması (not yolu, ajan, araç ya da model) sunar. Satıra tıklayınca ilgili not açılır. Alt çubukta kullanılan/sınır boyut, **Sıkıştır** ve iki tıkla **Temizle** bulunur.
- **Yeniden oynatma (Ayrıntılar içinde):** son 15 dakikanın bellekteki kayıtlarını (en fazla 5.000 olay) **Oynat** düğmesi ve **Oynatma konumu** çubuğuyla `1×`, `4×` ya da `16×` hızında oynatır. Alt alanı sade tutmak için **Ayrıntılar** içine alınmıştır ve diske hiçbir şey yazmaz.
- **Kayıt durumu notu:** yapay zekâ ajan kancalarının Obsidian kapalıyken de kasa günlüğüne yazdığını, kendi elle yaptığın dosya değişikliklerinin ise yalnız Obsidian açıkken kaydedildiğini açıkça gösterir (duraklatıldığında bunu belirtir).
- **Çoklu uygulama uyarısı:** son 5 dakikada `2–5+` farklı ajan aynı anda çalışıyorsa (varsayılan `3+` ya da `Kapalı`) kapatılabilir bir uyarı gösterir.
- Graf, Yerel graf, Galaxy View ve Mindscape görünümlerinde alt yazı şeridi. Kompakt ya da tam olabilir; sabitlenebilir ya da 20 saniye sessizlikten sonra kendiliğinden gizlenir.

<p align="center"><img src="docs/assets/effects.png" alt="Ayarların efekt sekmesi: her biri ait olduğu Mindscape görünümünün adını taşıyan on üç hareketli kart" width="62%"></p>

**Grafik efektleri**
- On genel stil: Comet, Enerji hattı, Hedef kilidi, Yörünge, Kıvılcım, Synapse, Ripple, Constellation, Heat, Minimal.
- Tek bir Mindscape görünümü için yapılmış on üç stil, örneğin *Sinaps sıçraması (Sinir için)*. **Açık görünüme uy** bunları kendisi seçer.
- Ajan bağlantılı notlar arasında geçince darbe bağlantı boyunca, bağlantısızsa bir yay çizerek ilerler. Her ajanın son birkaç adımı yavaşça solan bir çizgi olarak kalır (**Son yol**; Comet ve Synapse).
- Claude, OpenAI (Codex, ChatGPT), Google (Gemini, Antigravity), yerel modeller (Ollama, LM Studio, llama.cpp) ve diğerleri için ayrı baş ve iz; okuma, yazma, arama, oluşturma ve silme için ayrı işaret.
- Aynı not üzerinde çalışan ajanlar üst üste binmez, notun çevresine dizilir. Ajan sayısı **Eş zamanlı kulvar** ayarını aşarsa fazlası küçük halkalarla gösterilir.
- Ayarlardaki seçeneklerin yanında varsayılana döndürme düğmesi var. Satır aralığı, alt yazı şeridi ve durum çubuğu öğesi de değiştirilebilir.
- Ayarlar: süre (400 ile 6000 ms), yoğunluk (0,2 ile 1,5), eş zamanlı şerit sayısı (1 ile 12). Sistemin "hareketi azalt" ayarına uyar.
- Efektler graf çizicisini yalnız okuyarak kullanır. Bir görünüm okunamazsa (örneğin eski bir Obsidian çizicisi) yalnız alt yazılar çalışır ve bir kez bildirim çıkar.

**Ajanlar ve renkler**
- Bilinen ajanlar için sabit temel renkler; diğerleri ve alt ajanlar için türetilmiş renkler. Ayarlardan her rengi değiştirebilirsin.
- Renk körlüğüne uygun palet (Okabe-Ito).
- "Sen" şeridi, hiçbir ajanın bildirmediği kasa değişikliklerini (`.md`, `.canvas`, `.base` dosyalarının oluşturulması, değiştirilmesi, silinmesi, yeniden adlandırılması) gösterir. **Kasa değişikliklerini göster** ayarıyla kapatılır.

**Gizlilik ve depolama denetimleri**
- Monitörden ya da komut paletinden duraklat ve sürdür. Duraklatma, CLI yazıcılarının da uyduğu bir `paused` bayrağı yazar.
- **Kayıt saklama profili** (*Hafif* `24 saat / 1 MB`, *Dengeli* `7 gün / 2 MB` önerilen varsayılan, *Geniş* `30 gün / 5 MB` ya da ince ayar için *Özel*), `events.jsonl` ve `events.1.jsonl` toplamını sınırlar; Rust CLI için `<kasa>/.agent-pulse/config.json` dosyasına yansıtılır.
- **Depolama ve temizlik:** canlı `B`/`KB`/`MB`/`GB` kullanım göstergesi, **Sıkıştır** (eski ve sınırı aşan satırları atomik temizler) ve iki tıkla **Olay günlüğünü temizle**.
- Hariç tutulan yollar (satır başına bir glob, örneğin `Private/**`) eklentide uygulanır ve CLI için `<kasa>/.agent-pulse/config.json` dosyasına yansıtılır.
- Ekran görüntüsü ve ekran paylaşımı için **Not adlarını bulanıklaştır**.

**Başarım**
- Rust CLI (`0.2.0`); özyinelemesiz kontrol noktalı glob eşleştirme, geçici bellek ayırmayan JSON satır yazımı ve döndürme sırasında atomik temizlikle O(1) normal ekleme kullanır.
- Eklenti `recent(ms)` içinde ikili arama, kopyasız `recolor()`, `Scene` ve `FileTail` içinde yeniden kullanılan tamponlar kullanır; kayıtlar zaten yeniden eskiye sıralıysa yeniden sıralamayı atlar.

**Diğer**
- 12 arayüz dili: English, Türkçe, Deutsch, Español, Français, Italiano, Português, 中文, 日本語, 한국어, Русский, Polski. Varsayılan olarak Obsidian'ın dilini izler.
- Eski Cortex Graph günlüğünü (`.cortex/activity.jsonl`) açarsan okur. Eklenti ilk yüklendiğinde bu dosya varsa kendiliğinden açılır.
- Komutlar: monitörü aç/kapat, duraklat/sürdür, demoyu başlat/durdur (45 saniye), hook örneğini kopyala, oturum özetini kopyala.

### Efektler

**Mindscape görünümlerine özel on üç efekt.** **Açık görünüme uy** (varsayılan açık) o görünümün efektini kendisi seçer. Öteki grafiklerde bunların yerine en yakın genel efekt çizilir.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/relay.webp" alt="Sinaps sıçraması efekti, Sinir görünümünde" width="100%"><br><b>Sinaps sıçraması</b><br><sub>Sinyal duraktan durağa sıçrar; her durak parlar ve söner.<br><b>Görünüm:</b> Sinir, Korteks</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/current.webp" alt="Akıntı efekti, Zaman çizgisi görünümünde" width="100%"><br><b>Akıntı</b><br><sub>Işık sürüsü gövde boyunca süzülür, sonra dal kökünden parlar.<br><b>Görünüm:</b> Zaman çizgisi, Hayat ağacı</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/charge.webp" alt="Halka şarjı efekti, Çekirdek görünümünde" width="100%"><br><b>Halka şarjı</b><br><sub>Kol ateşlenir, konunun yayı iki ucundan dolar ve boşalır.<br><b>Görünüm:</b> Çekirdek, Süpernova</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/sweep.webp" alt="Kerteriz efekti, Pusula görünümünde" width="100%"><br><b>Kerteriz</b><br><sub>Ortadan çıkan ibre nota döner ve orada durur.<br><b>Görünüm:</b> Pusula</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/drop.webp" alt="Damla efekti, Dalga görünümünde" width="100%"><br><b>Damla</b><br><sub>Damla düşer, suyun üstünde halkalar yayılır.<br><b>Görünüm:</b> Dalga</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/veil.webp" alt="Işık eteği efekti, Kutup ışıkları görünümünde" width="100%"><br><b>Işık eteği</b><br><sub>Işık etek boyunca akar ve yağmur gibi iner.<br><b>Görünüm:</b> Kutup ışıkları, Denizanası</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/pollen.webp" alt="Polen efekti, Açılım görünümünde" width="100%"><br><b>Polen</b><br><sub>Yaprağın iki kenarı yanar, nottan polen yükselir.<br><b>Görünüm:</b> Açılım</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/packet.webp" alt="Veri paketleri efekti, Devre görünümünde" width="100%"><br><b>Veri paketleri</b><br><sub>Yolda eşit aralıklı paketler; ulaşınca yonga yanıp söner.<br><b>Görünüm:</b> Devre, Sarmal</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/beacon.webp" alt="Fener efekti, Adalar görünümünde" width="100%"><br><b>Fener</b><br><sub>Işık demeti adayı bulur, kıyısı karşılık verir.<br><b>Görünüm:</b> Adalar</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/pull.webp" alt="Çekim efekti, Girdap görünümünde" width="100%"><br><b>Çekim</b><br><sub>Işıklar yolun çevresinde döner, sona doğru daralır.<br><b>Görünüm:</b> Girdap, Gezegenler</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/span.webp" alt="Kemer efekti, Köprüler görünümünde" width="100%"><br><b>Kemer</b><br><sub>Köprü iki nottan büyür, tepede birleşir ve ışığı taşır.<br><b>Görünüm:</b> Köprüler</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/weave.webp" alt="Dokuma efekti, Mandala görünümünde" width="100%"><br><b>Dokuma</b><br><sub>İplik bir kez çekilir, desen onu çepeçevre yineler.<br><b>Görünüm:</b> Mandala, Ağ</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/refract.webp" alt="Kırılma efekti, Kristal görünümünde" width="100%"><br><b>Kırılma</b><br><sub>Bir ışın girer, kenarlardan üç renk çıkar.<br><b>Görünüm:</b> Kristal</sub></td>
  </tr>
</table>

**Her grafikte çalışan on efekt.** Çekirdek Graf, Yerel graf, Galaxy View ve Mindscape içinde kullanılır. Resimler Mindscape'in Sade görünümünden yakın plandır.

<table>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/comet.webp" alt="Kuyruklu yıldız efekti, bir notun yakınında" width="100%"><br><b>Kuyruklu yıldız</b><br><sub>Kuyruklu bir baş bağlantıyı izler, notta halka açılır.<br><b>Öneri:</b> Sade, Kutup ışıkları, Hayat ağacı, Girdap, Köprüler</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/beam.webp" alt="Enerji hattı efekti, bir notun yakınında" width="100%"><br><b>Enerji hattı</b><br><sub>Parlak bir hat iki notu kısa süre birleştirir.<br><b>Öneri:</b> Çekirdek, Devre, Sarmal, Adalar</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/target.webp" alt="Hedef kilidi efekti, bir notun yakınında" width="100%"><br><b>Hedef kilidi</b><br><sub>Bir çerçeve notun üstüne kapanır.<br><b>Öneri:</b> Pusula, Sade, Dalga</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/orbit.webp" alt="Yörünge efekti, bir notun yakınında" width="100%"><br><b>Yörünge</b><br><sub>Küçük ışıklar notun çevresinde döner.<br><b>Öneri:</b> Gezegenler, Girdap, Açılım</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/spark.webp" alt="Kıvılcım efekti, bir notun yakınında" width="100%"><br><b>Kıvılcım</b><br><sub>Sinyal ulaşınca nottan kıvılcım saçılır.<br><b>Öneri:</b> Kristal, Süpernova, Açılım</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/synapse.webp" alt="Sinaps efekti, bir notun yakınında" width="100%"><br><b>Sinaps</b><br><sub>Bağlantı ateşlenen bir sinir gibi çakar.<br><b>Öneri:</b> Sinir, Korteks, Sarmal</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/ripple.webp" alt="Dalga efekti, bir notun yakınında" width="100%"><br><b>Dalga</b><br><sub>Nottan halkalar yayılır.<br><b>Öneri:</b> Dalga, Adalar, Denizanası</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/constellation.webp" alt="Takımyıldız efekti, bir notun yakınında" width="100%"><br><b>Takımyıldız</b><br><sub>Ajanın uğradığı notları ince bir çizgi birleştirir.<br><b>Öneri:</b> Mandala, Ağ, Köprüler</sub></td>
    <td width="33%" valign="top"><img src="docs/assets/effects/heat.webp" alt="Isı efekti, bir notun yakınında" width="100%"><br><b>Isı</b><br><sub>Çok kullanılan notlar daha uzun sıcak kalır.<br><b>Öneri:</b> Her grafik</sub></td>
  </tr>
  <tr>
    <td width="33%" valign="top"><img src="docs/assets/effects/minimal.webp" alt="Sade efekti, bir notun yakınında" width="100%"><br><b>Sade</b><br><sub>Kısa bir parıltı, başka bir şey yok.<br><b>Öneri:</b> Her grafik</sub></td>
  </tr>
</table>

## Teknik başvuru

### Ayarlar özeti

**Ayarlar → Agent Pulse** seçenekleri kullanım sırasına göre gruplanır:

| Bölüm | Seçenekler |
|---|---|
| **Dil** | Otomatik (Obsidian'ı izler) ya da 12 dilden biri |
| **Kaynaklar** | Canlı izlemeyi aç, kendi kasa değişikliklerini göster, eski Cortex günlüğü, kayıt davranışı notu, **Kayıt saklama profili** (*Hafif* / *Dengeli* / *Geniş* / *Özel*), **Çoklu uygulama uyarısı** |
| **Depolama ve temizlik** | Canlı disk kullanım göstergesi (`B`/`KB`/`MB`/`GB` ve üst sınır), **Sıkıştır**, iki tıkla **Olay günlüğünü temizle** |
| **Görünüm** | Hareketli efekt kartları, *Açık görünüme uy*, öneriler, şekil göstergesi, **Son yol**, süre, yoğunluk, eş zamanlı kulvar, kalite kademesi, hareketi azalt |
| **Monitör ve alt yazılar** | Satır aralığı (*Rahat* / *Sıkı*), alt yazı şeridi, durum çubuğu öğesi |
| **Ajan renkleri** | Renk körlüğüne uygun palet (Okabe-Ito) ve ajan başına renk seçimi |
| **Gizlilik** | **Not adlarını bulanıklaştır**, hariç tutulan yol desenleri |
| **Ajanları bağla** | Tek tıkla **Kur**, CLI kurulum bağlantısı, kopyalanabilir kanca kodları, MCP notu |
| **İlgili projeler** | Mindscape ve Orkestra bağlantıları |
| **Tüm ayarları sıfırla** | İki tıkla sıfırlama (hariç tutulan yollar ve monitör konumu korunur) |

### Harness destek tablosu

"Doğrulandı", yazarın uçtan uca canlı denediği anlamına gelir. "En iyi çaba", hook yapılandırmasının ve yük çözümlemesinin harness'in herkese açık belgelerine dayandığı ve `cli/src/tests.rs` içindeki birim testlerle sınandığı, ama canlı çalıştırılmadığı anlamına gelir. Ayrıntılar ve kaynaklar: [docs/HARNESSES.md](docs/HARNESSES.md).

| Harness | Okuma | Yazma | Alt ajanlar | Yapılandırma dosyası | Durum |
|---|---|---|---|---|---|
| Claude Code | `Read`, basit kabuk okumaları | `Write`, `Edit`, `MultiEdit`, `NotebookEdit` | Var (`SubagentStart`, `SubagentStop`, `agent_id`) | `~/.claude/settings.json` | Doğrulandı |
| Codex | Yalnız kabuk okumaları (`cat`, `head`, `Get-Content`, `sed -n`) | `apply_patch` (ekle, güncelle, sil, taşı) | Yalnız başlangıç ve bitiş olayları | `~/.codex/hooks.json` (`/hooks` ile güven ver) | Doğrulandı |
| Antigravity | `read_file`, `view_file` | `write_file`, `edit_file`, `write_to_file`, `replace_file_content`, `multi_replace_file_content` | Var (alt konuşma kimlikleri) | `~/.gemini/config/hooks.json` | Doğrulandı (`agy` CLI) |
| Gemini CLI | `read_file`, `read_many_files` | `write_file`, `replace` | Yok | `~/.gemini/settings.json` | En iyi çaba |
| Qwen Code | `read_file`, `read_many_files` | `write_file`, `edit` | Var (`agent_id`, başlangıç ve bitiş) | `~/.qwen/settings.json` | En iyi çaba |
| Kimi CLI | `ReadFile` | `WriteFile`, `StrReplaceFile` | Yok | `~/.kimi/config.toml` | En iyi çaba |
| Cursor | `beforeReadFile` | `afterFileEdit` | Başlangıç ve bitiş olayları | `~/.cursor/hooks.json` | En iyi çaba |
| Copilot CLI | `view` | `create`, `edit` | Yük `agentId` taşıyorsa var | `~/.copilot/hooks/agent-pulse.json` | En iyi çaba |
| Crush | `view` | `write`, `edit` | Yok | `crush.json` | En iyi çaba |
| Droid | `Read` | `Edit`, `MultiEdit`, `Create`, `Write` | Yalnız bitiş olayları | `~/.factory/settings.json` | En iyi çaba |
| opencode | `read` | `write`, `edit` | Yok | `~/.config/opencode/plugins/agent-pulse.js` | En iyi çaba |
| MCP yedeği (Cline, Roo Code, ...) | Köprünün bildirdiği her şey | Köprünün bildirdiği her şey | İsteğe bağlı (`--sub`) | Yok. `agent-pulse emit` çağır | En iyi çaba |

Arama araçları (`grep`, `glob`, `find`) yok sayılır. Hook'lar yalnız yerleşik araçlarda tetiklenir; bu yüzden rastgele bir betikle yapılan okuma görülmez.

### CLI komutları

| Komut | Ne yapar |
|---|---|
| `agent-pulse hook --agent <ad> [--vault <yol>]...` | stdin'den bir hook yükü okur ve günlüğe yazar. Sessizdir, her zaman 0 koduyla çıkar. |
| `agent-pulse emit --agent <a> --op <op> --path <p> [--vault V] [--session s] [--sub s] [--from p] [--tool t]` | Elle tek bir olay yazar. |
| `agent-pulse register <kasa>` / `unregister <kasa>` / `vaults` | `~/.agent-pulse/vaults.json` dosyasını yönetir. `register` ayrıca `<kasa>/.agent-pulse/` klasörünü oluşturur. |
| `agent-pulse snippet <harness>` | Hook yapılandırmasını ve konacağı yeri yazdırır. |
| `agent-pulse doctor` | Kasaları, açık izin klasörünü, yapılandırmayı, yazma erişimini ve son olayları denetler. |
| `agent-pulse stats [--vault V] [--json]` | Olay satır sayılarını ve disk kullanımını (`events.jsonl`, `events.1.jsonl`, eski günlük) metin ya da JSON olarak gösterir. |
| `agent-pulse prune [--vault V] [--hours H] [--max-bytes B] [--json]` | `H` saatten eski kayıtları atomik olarak siler ve toplam boyutu `B` altında tutar. Varsayılan olarak kasanın `config.json` sınırlarını kullanır. |
| `agent-pulse demo --vault V [--seconds 30]` | Kayıtlı bir kasaya sahte ajan etkinliği yazar. |

Ortam değişkenleri: `AGENT_PULSE_VAULT` kasa ekler (işletim sisteminin yol ayırıcısıyla), `AGENT_PULSE_DEBUG=1` atlanan olayların nedenini yazar. Daha fazlası [cli/README.md](cli/README.md) dosyasında.

### Dosyalar

| Yol | Yazan | Amaç |
|---|---|---|
| `<kasa>/.agent-pulse/events.jsonl` | CLI | Olay günlüğü. 512 KiB'ı aşınca `events.1.jsonl` dosyasına döner; sınır ayarlandıysa döndürmede atomik temizlenir. |
| `<kasa>/.agent-pulse/config.json` | Eklenti (hariç tutma, saklama, boyut sınırı), sen | `{"exclude":["Private/**"],"extensions":["md","canvas","base"],"retentionHours":168,"maxBytes":2097152}`; tüm anahtarlar isteğe bağlı. Bozuk bir dosya o kasa için tüm kayıtları durdurur. |
| `<kasa>/.agent-pulse/paused` | Eklenti | Duraklatma bayrağı. Var olduğu sürece yazıcılar atlar. |
| `~/.agent-pulse/vaults.json` | CLI, eklenti (**Kur**) | CLI'nin yazabileceği kasaların kaydı. |
| `<kasa>/.obsidian/plugins/agent-pulse/data.json` | Obsidian | Eklenti ayarları. |

### Olay protokolü

Satır başına bir JSON nesnesi. Tüm alanlar ve kurallar: [PROTOCOL.md](PROTOCOL.md).

```json
{"v":1,"ts":1766246400123,"agent":"claude","session":"8f2c1a","sub":"a91b","subType":"Explore","op":"read","path":"Projects/Atlas.md","tool":"Read"}
```

`op` değeri `read`, `write`, `create`, `delete`, `rename`, `search`, `start` ya da `stop` olur. `path` her zaman kasaya göre göreli ve `/` ayırıcılıdır. `start` ve `stop` bir oturumu ya da alt ajanı işaretler, yol taşımaz. Eklenti mutlak yolları, `..` içeren yolları, gizli bölümleri, denetim karakterlerini ve 16 KiB'ı aşan satırları reddeder.

### Başka graf eklentileriyle bütünleştirme

Agent Pulse kabul ettiği her olayı bir çalışma alanı olayı olarak yeniden yayımlar ve küçük bir API sunar. İkisi de sürümlüdür (`version: 1`).

Aşağıdaki TypeScript örneği İngilizce bölümdekiyle aynıdır:

```ts
import { Events, Plugin } from 'obsidian';

interface PulseEvent {
  id: number; ts: number; agent: string; sub?: string; subType?: string;
  op: 'read' | 'write' | 'create' | 'delete' | 'rename' | 'search' | 'start' | 'stop';
  path?: string; from?: string;
  color: string; lane: string; label: string; linkedToPrev: boolean; prev?: string;
}
interface AgentPulseApi {
  version: 1;
  on(cb: (ev: PulseEvent) => void): () => void;      // aboneliği bırakma işlevini döndürür
  recent(ms?: number): PulseEvent[];                  // en yeni sonda
  colorFor(agent: string, sub?: string): string;      // CSS hex, temaya uyarlanmış
  style(look?: string): { name: string; durationMs: number; intensity: number };
  claimNative(viewType: string): () => void;          // bırakma işlevini döndürür
}

export default class MyGraphPlugin extends Plugin {
  onload() {
    // Seçenek A: çalışma alanı olayı, ek kurulum gerekmez
    const ws = this.app.workspace as unknown as Events;
    this.registerEvent(ws.on('agent-pulse:event', (...args: unknown[]) => {
      const ev = args[0] as PulseEvent;
      if (ev.path) this.pulse(ev.path, ev.color);
    }));

    // Seçenek B: API; renkler, geçmiş ve bir görünümü üstlenmek için
    this.app.workspace.onLayoutReady(() => {
      const api = (this.app as any).plugins?.plugins?.['agent-pulse']?.api as AgentPulseApi | undefined;
      if (api?.version !== 1) return;
      this.register(api.claimNative('galaxy-view'));  // aşağıya bak
      for (const ev of api.recent(60_000)) this.pulse(ev.path, ev.color);
    });
  }
  pulse(path: string | undefined, color: string) { /* çiz */ }
}
```

`claimNative(görünümTürü)`, bir görünümün darbeleri kendisinin çizdiğini Agent Pulse'a bildirir. Agent Pulse o görünüm türü için kendi tuval katmanını atlar, yalnız alt yazı şeridini korur. Bu, Agent Pulse'ın zaten kapsadığı görünüm türleri için anlamlıdır: `graph`, `localgraph`, `galaxy-view` ve `mindscape-view`. Mindscape tam olarak bunu yapar. Başka bir görünüm türü için olaya abone ol ve kendi efektlerini çiz.

### Geliştirme

```sh
npm ci
npm run build   # tsc + esbuild → dist/
npm test        # vitest
npm run lint
cd cli && cargo test
```

## Gizlilik ve güvenlik

<a id="gizlilik-ve-guvenlik"></a>

Agent Pulse, ajanların neye dokunduğunu notlarının ikinci bir kopyasına dönüşmeden göstermek için tasarlandı.

**Ne okur**
- `<kasa>/.agent-pulse/events.jsonl` (ve `events.1.jsonl`); eski seçeneği açtıysan `.cortex/activity.jsonl`.
- Obsidian'ın kendi kasa olayları (oluşturma, değiştirme, silme, yeniden adlandırma) ve bağlantı dizini; "Sen" şeridini çizmek ve hangi notların bağlı olduğunu bilmek için.
- Darbeleri düğümlere yerleştirmek için graf çizicisinin salt okunur özellikleri.
- CLI, stdin'deki hook yükünü, `~/.agent-pulse/vaults.json` dosyasını ve her kasanın `config.json` dosyasını okur. Bir notun var olup olmadığına bakar ama notu okumak için hiçbir zaman açmaz. Tek istisna `agent-pulse demo`: inandırıcı sahte etkinlik üretmek için notların bağlantılarını tarar.

**Ne yazar**
- Olayları yalnız `<kasa>/.agent-pulse/events.jsonl` dosyasına. Günlük dosyası düz bir dosya olmalıdır: CLI sembolik ve sabit bağlantıları reddeder.
- Eklentiden, `<kasa>/.agent-pulse/config.json` ve `paused` bayrağı.
- Kasanın dışında, **Kur**'a bastığında ya da `agent-pulse register` çalıştırdığında `~/.agent-pulse/vaults.json`. Eklenti, çözümleyemediği bir kaydın üzerine yazmaz.
- Eklenti ayarları, Obsidian'ın `data.json` dosyasında.
- Notlarını hiçbir zaman düzenlemez, taşımaz ya da silmez.

**Bir olay ne içerir:** ajan kimliği, özetlenmiş oturum kimliği, özetlenmiş alt ajan kimliği, alt ajan türü, araç adı, isteğe bağlı bir model etiketi, işlem ve kasaya göre göreli yol. Not içeriğini, istemleri, araç çıktısını ve mutlak yolları hiçbir zaman içermez. Oturum ve alt ajan kimlikleri, SHA-256 özetinin ilk 12 onaltılık karakteridir.

**CLI, bir şeyi kaydetmeden önce şunları zorunlu tutar**
- Kasa açık izinli (`.agent-pulse` klasörü var) ve duraklatılmamış olmalı.
- Varsayılan olarak yalnız `md`, `canvas` ve `base` dosyaları, yalnız kayıtlı bir kasanın içinde ve `.` ile başlayan bölümü olan hiçbir yol.
- Hariç tutma glob'ların, büyük küçük harf ayırt etmeden, her şeyden önce gelir. `config.json` bozuksa hiçbir şey kaydedilmez (güvenli tarafta kalır).
- `..` içeren yollar, UNC yolları, `$` açılımları, Windows alternatif veri akışları ve kasadan dışarı çıkan sembolik bağlantılar reddedilir.

**Ağ ve telemetri:** yok. Ne eklenti ne de CLI bir ağ bağlantısı açar; analitik ya da güncelleme denetimi de yoktur. Ağ yalnız kurulum betiklerinde kullanılır: sen çalıştırınca GitHub'dan bir sürüm indirir ve SHA-256 sağlama toplamını doğrularlar.

**Bilmen gerekenler**
- Not adları ve klasör yolları günlükte düz metin olarak durur; kasa klasörünü okuyabilen herkes bunları okuyabilir. Bir eşitleme ya da yedekleme aracı gizli klasörleri de alıyorsa `.agent-pulse/` klasörünü onun yok sayma listesine ekle.
- Günlük güvenilmeyen bir girdidir: başka bir program ona satır ekleyebilir. Eklenti her satırı doğrular; kötü bir satırın yapabileceği en fazla var olan bir nota darbe göstermektir.
- Hook'lar eşleşen her araç çağrısında kullanıcı yetkinle çalışır. Bir örneği yapıştırmadan önce oku. Seninkinde `agent-pulse hook --agent <ad>` dışında bir şey olmamalı.
- Bir `Bash` ya da `PowerShell` hook yükü, ajanın çalıştırdığı komutu içerir. CLI onu yalnız tek dosyalık basit bir okumayı bulmak için inceler, hiçbir yere kaydetmez.

## Güncelleme

Yapay zekâ asistanına **“güncelle”** demek yeterli: eklentinin `main.js` dosyasının başında adresi duran [UPDATE.md](UPDATE.md) ona depoyu, kurulu sürümü ve güvenli adımları söyler.

## Kaldırma

1. Her ajana eklediğin hook'u sil (`agent-pulse` çağıran satırlar, bkz. [Ajanını bağla](#3-ajanını-bağla)).
2. **Ayarlar, Topluluk eklentileri** altında **Agent Pulse**'ı bul, çöp kutusu simgesine bas.
3. Kasandaki `.agent-pulse` kayıt klasörünü, komut satırı aracı için de kullanıcı klasöründeki `.agent-pulse` klasörünü sil.

Notların etkilenmez.

## Katkıda bulunanlar ve lisans

[Yiğit Yıldız](https://github.com/yigityildiz0) yaptı. MIT lisanslı, bkz. [LICENSE](LICENSE). Renk körlüğüne uygun palet: Okabe ve Ito. Eski günlük biçimi Cortex Graph'ın kullandığı biçimdir. Değişiklikler [CHANGELOG.md](CHANGELOG.md) dosyasında listelenir.

## İlgili projeler

| Proje | Nedir |
|---|---|
| [Mindscape](https://github.com/yigityildiz0/obsidian-mindscape) | Agent Pulse olaylarını kendi içinde çizen, kasanın 3B görünümü. |
| [Orkestra](https://github.com/yigityildiz0/orkestra) | Alt ajan işini Claude, Codex, Gemini ve ücretsiz modeller arasında yönlendiren bir Claude Code skill'i. |
| [Claude Pixel Office](https://github.com/yigityildiz0/claude-pixel-office) | Her Claude Code alt ajanının kendi masasında oturduğu piksel sanatı bir ofis. |
