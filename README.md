# Alternate Player for Twitch.tv

A Chrome/Chromium browser extension that replaces the native Twitch player with a custom HLS-based player, giving you full control over buffering, stream quality, chat layout, and playback.

## Background

This project is based on the original **Alternate Player for Twitch.tv** extension. After Chrome and Chromium migrated to **Manifest V3**, the original extension stopped working. MV3 introduced breaking changes to the extension APIs, particularly around request header modification (replacing `webRequest` with `declarativeNetRequest`) and content security policy restrictions that blocked inline script injection.

I found the original source code online and took over maintenance, updating the extension to be fully MV3-compatible and restoring functionality that had broken during the transition.

## What it does

When you visit a Twitch channel page, the extension detects whether the channel is live and redirects you to its own player page instead of the standard Twitch player. This player:

- Fetches the HLS stream directly from Twitch's CDN
- Lets you pick your stream quality and variant manually
- Gives you detailed buffering and playback statistics
- Integrates Twitch chat with configurable layout options
- Supports auto-redirect, which can be toggled by right-clicking the extension button in the nav bar

## Features

- **Custom HLS player**: direct stream fetching with configurable buffering presets, including start playback threshold, buffer size, and concurrent segment downloads
- **Split streams**: watch 2–4 Twitch channels in one tab with a 2×2 grid
- **Resizable split layout**: drag the dividers to resize the video panes or the shared chat panel; sizes are remembered
- **Shared split chat**: one chat panel with a dropdown to choose which stream’s chat is displayed
- **Per-stream audio**: select a tile without changing audio; each tile has its own mute control
- **Live split management**: add channels or remove tiles without reloading; removing down to one stream returns to the normal player
- **Tile-scoped raids**: a raid replaces only the affected stream instead of the whole split view
- **Split URLs**: open multiple channels directly with `?channel=alpha,beta,gamma`
- **Chat integration**: floating or panel chat with configurable position, size, and behaviour; links open in new tabs
- **Raid following**: optional setting that switches the player to the raid destination; raids are detected from the loaded Twitch chat panel
- **FFZ (FrankerFaceZ) support**: automatically injects FFZ into the chat frame when the FFZ extension is installed
- **BTTV (BetterTTV) support**: injected into the chat when installed. With both BTTV and FFZ installed, the “Chat extension” setting picks which one (FFZ by default); only one is injected
- **Volume boost**: optional setting to raise the volume above 100% (up to 200%) for quiet streams
- **Theming**: multiple built-in colour presets for the player UI
- **Statistics overlay**: detailed real-time stats including video/audio codec, bitrate, segment info, buffer health, stream delay, and dropped frames
- **Settings import/export**: save and restore your configuration
- **Auto-redirect toggle**: right-click the HTML5 button in the Twitch nav bar to enable or disable auto-redirect per session
- **Mobile Twitch support**: works on `m.twitch.tv` as well

## Using split view

Click the split button in the player toolbar, then enter one or more Twitch channel names separated by commas. Up to four streams are supported. Three streams use the 2×2 grid with one empty cell. Use the `+` button to add more channels and the `×` on a tile to remove it; removing down to one stream returns to the normal player.

The chat dropdown selects which stream’s chat is shown. Selecting a tile changes the chat and active highlight but does not change audio. Initially the selected tile is unmuted and the others are muted; after that, each tile’s mute button is independent. A raid replaces only the affected tile.

Drag the divider between streams to change the column or row split, and drag the divider next to the chat panel to resize chat. Double-click a divider to reset it. The layout is saved for the next split view.

## Credits

- Original extension by Alexander Choporov (CoolCmd), 2016-2023.
- Maintained and rebuilt for Manifest V3 by Salim Hussaini (SummaDiaboli), since 2025.

## Installation (developer mode)

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select the repository folder

## Development

There is no build step: Chrome loads the files in this repository as they are. Node is needed only for the checks.

```sh
npm install
npm run verify   # type check (tsc), lint (ESLint, Prettier for HTML and CSS) and the tests
```

After changing code, reload the extension on `chrome://extensions`.

## How the code is organised

| Path | What it is |
|---|---|
| `manifest.json`, `rules.json` | The extension. `rules.json` makes the player's requests to Twitch's servers look like they come from twitch.tv, and lets the chat frame load in the player |
| `player.html`, `player.css`, `player.svg` | The player page |
| `report.html`, `report.css` | The page shown when the player stops with an error |
| `src/entries/` | What Chrome starts: `player.js` (the player page), `background.js` (service worker), `content.js` (twitch.tv pages), `gqltoken.js` (runs inside Twitch's page to pick up its request token), `autoclaim.js` (clicks the channel points bonus in Twitch's chat) |
| `src/content/` | The twitch.tv side: sends channel pages to the player, follows raids, keeps the chat theme in step |
| `src/player/` | The player: one file per part (`playback.js`, `variants.js`, `twitch.js`, `controls.js`, `split.js`…) |
| `src/player/split/`, `controls/`, `twitch/` | Pieces of the larger player files: split view, the control panel, the Twitch client |
| `src/shared/` | Used by both the player and the twitch.tv side: settings, log, translated messages, storage, helpers |
| `worker/` | Converts Twitch's older MPEG-TS video segments for the browser. Newer (fMP4) segments go straight to the browser |
| `vendor/` | BetterTTV and FrankerFaceZ, put into the chat frame when those extensions are installed |
| `_locales/` | Text in English, Russian, French, Spanish and German |
| `tests/` | The tests (`node --test`) |

### Modules

- Everything under `src/` is an ES module with JSDoc types, checked by `tsc` (`tsconfig.*.json`).
- Content scripts cannot be modules, so `src/entries/content.js` only imports `content-main.js`.
- Each player part exports a factory, such as `createPlayback()` in `playback.js`.
- `src/entries/player.js` creates every part once, in order, and hands each to `src/player/app.js` with `provide()`.
- A part uses another by importing it from `app.js`, under its file's name: `import { playback, variants } from './app.js'`.
- Those imports are live, so a part may use one created after it, as long as it does so after startup.
- Code that needs no shared state is a plain exported function. Examples: the playlist parser in `hlsParser.js`, or `codecs.js`.

To add a part:
1. Write `createX()` in `src/player/x.js`.
2. Add `x` to `app.js`: the `export let`, the `provide()` case and `moduleNames`.
3. Create it in `src/entries/player.js`.
4. Add it to the table in `tests/factories.test.mjs`.

### Tests

- The tests run the real modules in a fake browser (`node:vm`).
- `loadModule(context, file)` in `tests/kit/modules.mjs` loads a file and what it imports.
- Any name the test puts on the context replaces that export. For example, a fake `settings`, or a fake `playback` handed to `app.js`.
- `tests/harness.mjs` builds a context with the shared modules and a fake `chrome`.
- Style tests keep the cleanup from slipping back: no Russian names outside the settings migration and the worker, no `// @ts-nocheck`, no Hungarian prefixes or `name2` names. ESLint requires strict equality outside the worker.

### Releases

Users install from this repository. Once a day the player compares its version with `manifest.json` on `main` and offers the update. For a change users should hear about:

1. Bump `version` in `manifest.json` (`YYYY.M.D`, with a fourth part for a second release that day).
2. Add the version at the front of `_newsModule` in `src/player/news.js`, with a new message in all five locales.
3. Write the text in plain words about what viewers notice. A test checks that the version and the news entry match.

### The original code

The original extension used Russian names throughout.
- They are gone everywhere except two places: `worker/worker.js` and the settings migration in `src/shared/settings.js`. That migration reads settings saved under the old names.
- `src/player/workerAdapter.js` translates the worker's messages into English names.
