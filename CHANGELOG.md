# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin follows [Semantic Versioning](https://semver.org/). The command line tool is versioned separately and released with `cli-v*` tags.

## [1.1.0] - 2026-12-22

### Added

- Provider trails: Claude, OpenAI (Codex, ChatGPT), Google (Gemini, Antigravity), local models (Ollama, LM Studio, llama.cpp) and other agents each have their own head shape and trail.
- Operation marks: read, write, search, create and delete differ by shape and direction, not only by strength.
- Recent path: the last steps of each agent stay as a line that fades (Comet and Synapse, can be turned off).
- Agents on the same note take places around it instead of covering each other.
- Monitor: session summary (notes read, notes written, searches, most touched notes), agent filter that also applies to the graph, captions and replay, an operation icon per row, and "Copy session summary" as Markdown.
- Settings: grouped again, a reset button per option and "Reset all settings", a legend of the shapes, row spacing and status bar options. All new texts in 12 languages.
- [UPDATE.md](UPDATE.md): where this copy came from, its version and safe update steps (English and Turkish), so that an AI assistant can update it when asked. `AGENTS.md`, the README and the header of `main.js` point to it.
- Releases also carry `agent-pulse.zip` (the three plugin files and `UPDATE.md`); command line tool archives include `UPDATE.md`.

### Changed

- `cli-v*` releases are no longer marked as the latest release, so the latest release is always the plugin's.

### Fixed

- On a display scaled to anything but 100% (Windows scaling, Retina), pulses in the core and local graph were drawn beside the note instead of on it.
- The caption strip could disappear under the Mindscape side panel; it now centres itself in the free space.
- Events already in the log were played again as if they were live right after start.
- One line with an unusual agent name (for example `constructor`) could stop the reader and make the same events repeat forever.
- A log that was cleared and refilled between two reads, a short read, a locked file or an endless line no longer loses or repeats events.
- After the system clock was set back, the graph kept animating, lanes stayed active and the monitor froze until time caught up.
- After a note was renamed, or one was deleted and another created, pulses could appear on the wrong note.
- Two sessions of the same agent no longer draw a trail between their unrelated notes.
- With many agents at once, effects no longer cut each other off on every event.
- Themes that define their background with `color-mix()` were read as plain dark or light; running effects and the event list now follow a theme change.
- Nothing runs after the plugin is turned off; changing a setting no longer duplicates the replay history.

### Performance

- The event log is read when its folder changes instead of about three times a second; a slow check every ten seconds remains as a safety net.
- When only fading paths are left, the graph is redrawn about 15 times a second instead of at full rate. Screens above 190 Hz draw every other frame.

## [1.0.1] - 2026-12-20

### Added

- Demo strip at the bottom of the monitor while a demo runs or has finished: state, counter, progress bar, **Stop demo** (or **Start demo** again) and **Close demo**. Close stops the demo and clears the live view; the event log on disk is never touched.
- Visible close button in the monitor header.
- Unit tests for the demo player.

### Changed

- The bottom bar with replay controls (play, scrubber, speed, time) is visible again instead of hiding behind "Details".
- The style menu in the header has room for its full name; the empty state is a centred call to action.
- The demo menu shows Start or Stop, plus Close demo, as separate items.

## [1.0.0] - 2026-12-20

First public release.

### Changed

- Calmer pulse monitor: one line per agent with its current note, a live activity indicator and read/write counts; rows keep their place instead of reshuffling. Mini map, sparklines, recent events and the replay bar sit behind a remembered "Details" toggle. The header holds only the title, the style menu and one menu button.
- Caption strip shows at most three chips plus a "+N" chip, in fixed slots that fade in and out without jumping.
- Smoother effects: tapered comet tails, soft pre-rendered glows, eased rings and fades.

### Added

- Rendering quality setting (Auto, Low, High). Auto starts low on machines with 4 or fewer cores or 4 GB of memory or less, drops to low when frames stay slower than 20 ms for 1.5 seconds and steps back up with hysteresis. Low caps effects, trail detail and pixel ratio.
- "Reduce motion" setting, on top of the system preference.

### Performance

- No allocations per effect in the drawing loop, no blur filters, layout read only when something is resized or scrolled, hidden or off-screen views are skipped, and monitor updates are batched to at most four per second.
