# League block widget for StreamElements

The compact widget shows your Riot ID with its account profile icon immediately to the right, Solo/Duo rank and LP, and three chronological champion slots with WIN/LOSS labels. The avatar is a 32px square with rounded corners and updates with the account data. It refreshes every minute, excludes remakes, and preserves completed results during outages.

## Start the Riot bridge

Riot does not allow direct browser API calls. This project includes a small Node.js bridge that listens only on your streaming PC at `http://127.0.0.1:8787`. It has no npm dependencies and needs Node.js 22 or newer.

From the project folder, run:

```powershell
.\start-widget.ps1
```

For a desktop launcher, double-click **Start League Bridge.vbs** instead. It starts the bridge hidden and adds a **League Widget Bridge** icon to the Windows system tray beside the clock; check the hidden-icons arrow if needed. Stop any terminal-launched bridge with Ctrl+C first. Right-click the icon for:

- **Refresh data:** requests a refresh in all connected widgets within about three seconds, preserving block progress and respecting Riot rate limits. Existing StreamElements installations need the updated `widget.js` copied into their JS tab once.
- **Open preview:** opens the local settings and preview page. Double-clicking the tray icon also opens it.
- **Quit:** closes the tray application and stops the bridge it launched.

No terminal window needs to stay open with the tray launcher. Node.js 22+ is still required. The launcher uses a process-only PowerShell execution-policy bypass; it does not change your system policy. If Windows Script Host is disabled by your organisation, use `node .\server\server.mjs` in a terminal.

Keep it running while streaming. Open [the local preview](http://127.0.0.1:8787) to check the account and settings. The clean [local overlay](http://127.0.0.1:8787/overlay) also works as an OBS browser source on this PC.

Set `RIOT_API_KEY` in your local `.env` file or enter it in the StreamElements API key field. A non-empty widget field overrides the bridge key; leave it blank to use `.env`. Restart the bridge after updating `.env`.

## Install in StreamElements

Add a Custom Widget in the StreamElements overlay editor. Copy each file into its matching editor tab:

| Editor tab | File |
| --- | --- |
| HTML | `widget.html` |
| CSS | `widget.css` |
| JS | `widget.js` |
| FIELDS | `fields.json` |

Save the widget. The settings panel provides:

- **Account name:** the full Riot ID, such as `jonnyplayslive#euw`.
- **Riot API key:** blank by default, with a masked input.
- **Region:** EUW by default; independent of the account's #tag.
- **Background colour:** `#101722` by default. Text colours adapt to light backgrounds.
- **Font:** the StreamElements Google Font picker, defaulting to Inter.

Leave **Riot bridge URL** at `http://127.0.0.1:8787` unless you changed its port. If the browser asks, allow StreamElements to access your local network. OBS and the bridge must run on the same PC; a preview opened on a different device cannot reach this bridge.

Use a **590 × 290** widget/browser-source area to leave room for the shadow. The box itself is up to 530px wide, with equal 18px corner radii and a subtle shadow cast toward the bottom right. It reflows at narrow widths. Changing settings reloads the widget and applies the new values through `onWidgetLoad`.

## Block and refresh controls

- **Default block:** the first three non-remake Ranked Solo/Duo games started today, using Europe/London time. A fourth game does not replace game one. At the next London day boundary, the block resets automatically.
- **Start new block:** clears these slots and counts the first three valid games started from the moment you click. Use this before queuing if you played earlier that day. This changes only the widget's block, not your Riot match history.
- **Refresh now:** immediately requests rank and match history without clearing the block. Use StreamElements settings, the local preview controls, or the bridge tray menu. A refresh can cancel and replace a stuck request. The overlay hides its update/status line and refresh button for a cleaner stream display.
- **Automatic updates:** every 60 seconds. Riot may take time to publish a finished match. Rate limits respect Riot's `Retry-After`; manual refresh cannot bypass them. Rejected keys pause polling until settings change or you manually retry.
- **Saved progress:** separate per Riot ID and region. StreamElements uses its persistent store; the local preview uses browser local storage. Settings refreshes and OBS scene changes preserve the current block. The local preview's storage and StreamElements storage are independent.
- **Editor-to-overlay controls:** refresh signals and block-start changes are shared across widgets on the same StreamElements channel and account using store update events. Never store the API key there.

Remakes are identified by any participant having `gameEndedInEarlySurrender === true`. They do not consume a slot or affect the block's W/L tally. Normal surrender losses count. Champion portraits use Riot's Data Dragon; missing portraits fall back to a champion initial without hiding the result.

## Troubleshooting

- **Bridge unreachable:** run `start-widget.ps1`, check `http://127.0.0.1:8787/health`, and allow local-network requests if prompted. If your broadcasting browser blocks access to localhost, use the clean local overlay URL as its browser source. No browser security settings need to be disabled.
- **Key rejected:** development keys expire every 24 hours. Replace the key in widget settings, or update `.env`, restart the bridge, and press Refresh.
- **Account not found:** check the complete `name#tag` and selected server. The #tag does not select the server.
- **No games:** only queue 420 (Ranked Solo/Duo) games started since the block's start are counted. Flex, ARAM, and remakes are excluded.
- **Last results remain after an error:** this is intentional. Refresh retries without wiping the block. The overlay's status line is hidden.
- **Port already in use:** the bridge may already be running. To choose another port, set `$env:PORT = '8788'` before starting it, and update the widget's bridge URL to match.

## API key handling

For this local setup, keeping the key in `.env` and leaving the widget's key field blank keeps it out of the overlay entirely. `.env` and generated account data are excluded from git, and the bridge never serves these files or echoes keys in responses.

If you use the password field, it masks the editor display but does **not** make a browser-side key secret. Anyone with access to the overlay or its configuration may be able to retrieve it. Keep overlay access private. The widget sends it only to the configured bridge, and does not log, render, or copy it into the shared StreamElements store. Avoid third-party public CORS proxies.

Development Riot keys expire after 24 hours. Never include a real key in these source files or a shared preset.

References: [StreamElements fields](https://docs.streamelements.com/overlays/widget-structure), [Riot key security](https://developer.riotgames.com/docs/lol#security).

## Validation

```powershell
node --test tests/*.test.mjs
.\tests\fetch-account.Tests.ps1
```

The optional `scripts/check-widget.mjs` browser check needs Playwright. It tests manual/automatic refresh, saved progress, outages, stuck requests, rate limits, account switching, narrow layouts, equal corner radii and London daylight-saving boundaries. Use `PLAYWRIGHT_MODULE` and `BROWSER_PATH` to point it at an existing bundled Playwright/browser installation.

This widget is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
