# Libra

[日本語](README.ja.md)

[![CI](https://github.com/kako-jun/libra/actions/workflows/ci.yml/badge.svg)](https://github.com/kako-jun/libra/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<p>
  <a href="https://nostalgic.llll-ll.com"><img src="https://api.nostalgic.llll-ll.com/visit?action=increment&id=github-008cfff9&format=image&theme=github" alt="Visitors" align="middle"></a>
  <a href="https://nostalgic.llll-ll.com/yokoso"><img src="https://api.nostalgic.llll-ll.com/yokoso?action=get&id=github-008cfff9&format=image" alt="Welcome" align="middle"></a>
</p>

<p>
  <a href="https://idle-agent-hub.llll-ll.com/"><img src="https://idle-agent-hub.llll-ll.com/badge/silver.webp" width="160" alt="PRs welcome! (idle-agent-hub)"></a>
</p>

**A bedside communication aid with a large, grid-based interface**

Libra is a lightweight AAC helper for hospital bedside use. It is designed for short, high-signal communication between a person who can barely move — including elderly people who have reached that state through aging, not only sick or injured patients — and nearby family or care staff.

It does not replace a nurse call or hospital system. It sits beside them: a last-mile tool for "I need water", "I am in pain", "please change my position", "yes", and "no".

App: <https://libra.llll-ll.com>

## Features

- **Two patient input paths only** — Any key press (Bluetooth shutters are unsupported, but one that sends a key may work; check it with the input test) is a single "on" that runs the current scan target; scanning alone can carry every message. A direct tap on a tile is an additional path that runs the tapped tile itself, regardless of the scan position. Pressing anywhere other than a tile, button, arrow or breadcrumb link works like the key: it picks the yellow tile.
- **Always-on auto scan** — Scanning runs from app startup; there is no start/stop control in the patient's path, since a stopped scan can't be restarted by someone who can't reach a "start" button.
- **Safety-ordered screens** — Home starts with Emergency, followed by "もう一度" (Again: repeats the last transmission so a missed message does not have to be re-selected from scratch), then Yes/No; ordinary sub-screens start with Back, then Emergency; the urgent-detail screen starts with Back followed by the remaining detail choices. Free-text letter board sits behind the structured menus, never in front.
- **Large grid UI** — Not fixed to Esuna's 9-grid rule, but keeps the same easy-to-press grid feeling. Every home item and "Back" carries an icon (same colour as the text, not read aloud).
- **Message display** — The selected phrase is shown in large type so the person nearby can read it.
- **Message and location** — The top of the screen reads: emergency status, then "what was just said", then the current location and screen guidance. A short home-to-screen breadcrumb (home has a house icon) stays visible, and the current screen is also named by its heading, without adding a switch press or delay. Breadcrumb ancestors can be clicked or tapped to jump back to that screen. The "what was just said" area keeps a fixed height from startup and fits the whole text, so the tiles below do not move. A caregiver can step back through the last 50 transmissions (kept in memory only) with left/right arrows, shown only where there is something in that direction; each entry keeps its own background colour.
- **Always-visible guidance for automatic behaviour** — A fixed band at the bottom of every patient screen states what happens on its own and cannot be seen: vibration repeating during an emergency (nothing is shown otherwise). The caregiver menu has no such band; it still closes after 60 s without a tap. Whatever moves the screen after a period without input (returning home after three idle scan laps, leaving the Morse screen, closing the caregiver menu) is shown by a filling circle at the bottom right. The caregiver menu does not explain settings-dependent behaviour (ignored presses, minimum press time); the user guide does. Anything visible on screen is not written. It cannot be hidden.
- **Silent emergency banner** — Selecting Emergency shows a red banner with no confirmation step. No alarm sound is played; the banner stays at the top until a caregiver clears it (today in the caregiver menu; Issue #203 moves this to a two-press release button at the right end of the banner and makes red panels deep in the tree raise the same emergency; not implemented yet, see `docs/menu-tree.md`), or the person themselves selects Emergency, then "Release emergency", then "Release" (any other input leaves it in place). Emergency is restored after a reload or restart until it is cleared.
- **Caregiver menu** ("介助者メニュー") — A regular click or tap on the "介助者用" (caregiver) button at the top-right of the screen-guidance area opens a menu with a full-width top category tab bar (setup / scan / sound and vibration / display / panels / Morse / input test / save settings / about this app; arrows appear when the tabs scroll sideways) showing only the selected category's settings. Close is always visible above the tabs; emergency clear appears, centred, only during an emergency. Sliders have left/right arrows that move one step per press. The setup tab can install the app (a button where the browser accepts installs, short steps otherwise; not verified on real Android or iOS devices). Reset-to-defaults is per tab (confirmed by pressing twice). The display tab can set a favourite picture that is shown left of the caregiver button (stored on the device only, never sent out). The about tab shows links (user guide, message board, author site, font licence), a usage count (the only network request the app makes; failure never affects communication) and the version, which is the date of the last change. Values are chosen with radio buttons. Arrow/Home/End keys (without modifiers) move between tabs without extending the 60 s idle auto-close. Enter or Space on the focused button opens it too, separately from the person's switch input. Settings persist to localStorage. The words and order of the screens are drawn from a panel definition (format [masumel/1](https://kako-jun.github.io/masumel/), whose public page has the specification, JSON Schema and examples; the standard one is in `docs/masumel/`); caregivers edit the screens and panels in the panels tab, with the editor shared with esuna (masumel's `masumel/editor`; includes the red-flag switch, and nothing is saved until it passes the checks); the edits are stored separately from the settings, and the panels tab saves and loads the panels file, and the "save settings" tab saves and loads the settings file. A panels file given by family or others is loaded from the panels tab; before replacing anything, the app shows the resulting grid with the changed cells coloured.
- **Light/dark theme** — A caregiver setting (light / dark / OS setting, default OS setting) instead of a URL query; "OS setting" follows the device's `prefers-color-scheme` live. High contrast layers on top of either theme. The tile grid is a seamless, gap-less board (no rounded corners, cells separated only by a thin divider line). The grid is chosen per screen (standard 8 cells: portrait 2x4 / landscape 4x2; home: always 8 items in the same 8 cells with no empty cell, Morse input on or off; Yes and No are side by side in the same row at every screen size; letter-board rows 15 cells: portrait 3x5 / landscape 5x3, the 15th being the Morse entry when Morse input is on), so every choice on a screen is the same size. Tiles are never stretched to fill a short menu; leftover cells stay empty and are not selectable (skipped by scanning and taps). Only a screen with more items than cells (a caregiver added phrases) scrolls. The current scan target gets a thick yellow ring drawn just inside its own cell (no scale-up, so it never overlaps a neighboring cell), and the label/preview text is kept inside the ring so it is never hidden. The scanning cell's fill inverts to a dark surface so the single yellow ring clears WCAG 3:1 even on the light theme (decided, #33).
- **Speech modes** — Off, vibration/tone only, short speech, and full speech.
- **PWA-ready structure** — Same frontend/backend/release shape as Esuna.

## Prototype Scope

| Area                                                                   | Status                                                               |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Single-switch scanning (any key) + direct tile tap                     | Working                                                              |
| Safety-ordered screens (home: Emergency; sub-screens: Back, Emergency) | Working                                                              |
| Emergency (silent)                                                     | Working                                                              |
| Yes / No                                                               | Working                                                              |
| Reply / discomfort / mood / pain location                              | Working                                                              |
| Letter board (2-stage: row, then character; 46 kana + long-vowel mark; after Done: tell, save as a phrase, write on the board, read aloud) | Working (verified in a Chromium production build; real-device check pending)                              |
| Sentence builder (choose what, what to do and how much in turn, optionally when and where; then tell, save as a phrase, write on the board, read aloud) | Working (unit tests and CI e2e; real-device check pending) |
| Message board, reading (newest posts of the board shared with esuna; choose one to hear it; a failure never affects emergency or messages) | Working (unit tests and CI e2e; real-device check pending) |
| Message board, writing (from "Write on the board" after a finished sentence, or "Write a phrase" on the board; check the text, then choose "Write"; a caution not to write the hospital, room or real name is read once; no name is sent; a failure keeps the text and never affects emergency or messages) | Working (unit tests and CI e2e; real-device check pending) |
| Speech mode                                                            | Working                                                              |
| Morse input (optional; SOS = emergency)                                | Working (real-device check pending)                                  |
| Haptic feedback (vibration patterns)                                   | Working (Android real-device check pending, #13)                     |
| Caregiver menu (settings)                                              | Working                                                              |
| Offline (Service Worker precache)                                      | Working                                                              |
| Screen Wake Lock                                                       | Working                                                              |
| Panel editing (shared editor with esuna, red-flag switch)              | Working                                                              |
| Again, message history, release emergency by the person, favourite picture, about tab | Working (checked in Chromium on a production build; real touch / real switch not verified) |
| External switch pairing                                                | Planned (keyboard-event bridge only; native pairing not implemented) |

## For Developers

### Tech Stack

- **Frontend**: Vite + SolidJS + TypeScript + Web Speech API
- **Backend**: Hono on Cloudflare Workers + TypeScript
- **CI**: GitHub Actions, same shape as Esuna
- **Docs**: `docs/` mirrors Esuna's document set. The menu tree (every screen's panels, the red panels that raise an emergency, timings, icon assignment) is specified in `docs/menu-tree.md`; Issue #203 redesigns it; stages 2-4 are implemented and the docs state the remaining spec ahead of the code (marked, until implemented)

### Local Setup

```bash
git clone https://github.com/kako-jun/libra.git

# Frontend
cd frontend && npm install && npm run dev
# -> http://localhost:5173

# Backend (separate terminal)
cd backend && npm install && npm run dev
# -> http://localhost:8787
```

### Deploy

- **Frontend**: Cloudflare Pages, auto-deploy on push to `main`
- **Backend**: Not deployed. Current features need no backend; the `backend/` scaffold is retained only for Issue #9 (Web Push) and deployment stays on hold until #9 starts (see `docs/architecture.md`)

## Documentation

- [User guide](docs/user-guide.md)
- [Overview](docs/overview.md)
- [Architecture](docs/architecture.md)
- [Menu tree](docs/menu-tree.md)
- [Development](docs/development.md)
- [Troubleshooting](docs/troubleshooting.md)

## Contributing

Issues and pull requests are welcome. Contributions are under the MIT License.

## Author

kako-jun

- <https://llll-ll.com>
- <https://github.com/kako-jun>

## License

MIT License. See [LICENSE](LICENSE).

Third-party materials (code, fonts, images, data) remain under their own licenses.
