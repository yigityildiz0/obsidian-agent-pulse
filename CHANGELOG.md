# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the plugin follows [Semantic Versioning](https://semver.org/). The command line tool is versioned separately and released with `cli-v*` tags.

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
