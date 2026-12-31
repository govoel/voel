---
name: agent-device
description: Automates Apple-platform apps (iOS, tvOS, macOS), Android devices, and Amazon Vega OS TV apps in Vega Virtual Devices. Use when navigating apps, taking snapshots/screenshots where supported, driving TV remotes, tapping, typing, scrolling, extracting UI info, installing or replacing an app binary, collecting evidence, finding why a React Native screen shows a wrong value, or planning agent-device CLI commands.
disable-model-invocation: true
---

# agent-device

For a normal app-driving task, start immediately. Do not probe first with `--help`, `--version`, `devices`, `appstate`, `snapshot`, or `screenshot`:

```bash
bun agent-device open <app>
```

That starts the session and returns the initial interactive snapshot with `@refs`. If a first `snapshot` on a local iOS simulator prints `Attached: <bundle id>`, it bound the app already on screen, and a plain `close` leaves that app running.

Loop: act with `press|click|fill|longpress <target> ... --settle`, `scroll <direction> --settle`, or `back --settle`; continue from the printed diff, verify the named expectation with a read-only command (`wait text "..."`, `is`, or `get`; bare `find` clicks, so check with `find text "..." exists`), then run `bun agent-device close`. Plain close also stops a local simulator or emulator your open booted, and leaves one that was already running. Pass `--shutdown` to stop a local simulator or emulator regardless of which session booted it. If close warns that a device stays running, report it. When a result needs time, wait with `wait stable` or `wait absent <selector>` instead of sleeping and reading again. Pull to refresh is `scroll refresh`. To restart the app, or make it load new JavaScript, run `open <app> --relaunch`; for a JS-only change, `metro reload`. There is no `reload` command.

Install, reinstall, or uninstall an app binary with the `install`, `reinstall`, and `uninstall` commands, not `adb`. For exploratory QA, read `bun agent-device help dogfood`; its platform checks run `bun agent-device audit`. For an accessibility review of a whole app, read `bun agent-device help accessibility`. For VoiceOver on iOS and iPadOS, read `bun agent-device help voiceover`.

Reaching an off-screen target is one command, not a scroll-and-check loop: `scroll down --until <selector>` scrolls until that element is on screen, and `scroll bottom` runs to the end of the content. Repeated bare `scroll down` calls are the slow way to find something.

Copy refs byte-for-byte: `@e12`, `@e12-s4` — keep the `@` and any `-sN`. Prefer current refs, then `id`/`label`/`role` selectors; coordinates are a last resort. If snapshot reports sparse/AX-unavailable, its refs and selectors are invalid: run `bun agent-device screenshot`, inspect the image, use coordinates, then retry `snapshot -i` after navigating. Otherwise run `snapshot -i` only when the diff lacks the next target. Save a capture to a file you keep: `bun agent-device screenshot evidence.png` (or pass `--out <path>`).

Error output includes corrective hints; follow them instead of re-planning. If the error is `DEVICE_IN_USE` with reason `request_lock_timeout`, an earlier command is still running and nothing was sent: retry it after that command finishes. If `DEVICE_IN_USE` says another session holds the device, open with `--wait <ms>`, or run `bun agent-device device status --stale` and then `bun agent-device device release --stale` to clear a reclaimable owner. Never kill daemon processes with `pkill -f agent-device`. Only when the task is specialized (for example gestures, scripting, TV, macOS, remote, or debugging) or a command shape is unclear, run `bun agent-device help <topic>`. `bun agent-device --help` lists topics and `bun agent-device help commands` lists commands; neither is a startup step.

When a React Native screen shows a wrong or missing value, run `bun agent-device react-devtools find <Screen>`, then `bun agent-device react-devtools inspect @c<id>` before you edit code; `bun agent-device help react-native` has the details.
