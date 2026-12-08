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

## Installation (developer mode)

1. Clone or download this repository
2. Open Chrome and go to `chrome://extensions`
3. Enable **Developer mode** (top right)
4. Click **Load unpacked** and select the repository folder

## File overview

| File | Purpose |
|---|---|
| `src/entries/background.js` | MV3 service worker that detects FFZ/BTTV extensions and injects them into chat |
| `src/entries/content.js` | Content script entry point for twitch.tv page integration |
| `src/content/*.js` | Page state, Twitch chat theme sync, navigation, and raid detection split from the content script |
| `src/shared/*.js` | Shared utilities: namespace, messages, logging, settings, i18n, GQL helpers |
| `src/player/*.js` | Player features split from the main player script |
| `src/player/split.js` | Split-view controller for multi-stream tiles, chat selection, audio, and raid routing |
| `src/entries/player.js` | Custom HLS player entry point, UI, and buffering engine |
| `player.html` | Player page shell |
| `src/entries/gqltoken.js` | Intercepts Twitch GQL integrity tokens for authenticated stream requests |
| `src/entries/autoclaim.js` | Auto-claims Twitch bonus drops |
| `vendor/betterttv.js` | BTTV integration script injected into the chat frame |
| `vendor/avalon.js` | Bundled FFZ script injected into the chat frame |
| `vendor/pointerevent.js` | PointerEvent fallback for older browsers |
| `worker/worker.js` | Web worker for HLS segment processing |
| `worker/asmjs.js` | Fallback segment-processing implementation used by the worker |
| `worker/recycler.js` | Web worker that discards transferable buffers |
| `worker/wasm.wasm` | WebAssembly module for stream processing |
| `rules.json` | declarativeNetRequest rules for header spoofing and chat iframe CSP removal |

## Notes

- The codebase uses Russian-language identifiers (Cyrillic variable and function names), inherited from the original source and preserved intentionally
- The extension requires the `management` permission to detect whether FFZ/BTTV are installed so it can inject the right scripts without conflicts