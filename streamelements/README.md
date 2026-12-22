# Optional StreamElements setup

**Start with the [OBS setup guide](../README.md) for the recommended setup.** It adds the widget directly as an OBS Browser source, with account and appearance settings controlled from the local preview page.

Use the instructions below only if you want the widget inside a StreamElements overlay.

## Before you start

Follow steps 1–3 in the [main guide](../README.md) to install Node.js, start the League Widget Bridge and save your Riot key through the preview page in your regular browser. Keep the bridge running on the same PC as OBS.

StreamElements has its own widget settings. The account and appearance saved in the local preview page are used by the direct OBS overlay; they do not change your StreamElements widget settings.

## Add the custom widget

1. Open your overlay in the StreamElements overlay editor.
2. Add a **Custom Widget**, select it, then click **Open Editor**.
3. Copy the contents of each file below into the matching editor tab:

   | Editor tab | Project file |
   | --- | --- |
   | HTML | [widget.html](widget.html) |
   | CSS | [widget.css](widget.css) |
   | JS | [widget.js](widget.js) |
   | FIELDS | [fields.json](fields.json) |

4. Save, then use the widget's settings panel to enter your full **Account name**, including `#tag`, and choose the **Region**. Set the **Background colour** and **Font** there too.
5. Leave **Riot bridge URL** at `http://127.0.0.1:8787`. Leave **Riot API key** blank to use the key in the bridge's `.env` file.
6. Allow local-network access if your browser prompts for it. Set the widget area to **590 × 290** to leave room for the shadow.
7. Copy the StreamElements overlay URL and add it to an OBS **Browser** source. Use your StreamElements overlay's canvas dimensions for this source, rather than the individual widget's dimensions.

This route uses the **StreamElements overlay URL** in OBS. The direct route in the main guide uses `http://127.0.0.1:8787/overlay`. Choose the route that matches your setup.

See [StreamElements' custom-widget instructions](https://docs.streamelements.com/overlays/first-custom-widget) for editor details.

## Controls and progress

- **Refresh now (keep current block):** immediately requests fresh data without clearing the three slots. The tray icon's **Refresh data** command also reaches connected widgets.
- **Start new block (clear these 3 slots):** counts games started from the moment you click. Use it before queuing if you played earlier today.
- **Default block:** the first three valid Solo/Duo games started today, using Europe/London time. Remakes are excluded and normal surrender losses count.
- **Saved progress:** separate per account and region, using the StreamElements store. The editor and overlay share block changes through store events. Your desktop browser preview and the direct OBS route have separate browser storage.

The display updates every minute. Riot can take time to publish a result, and manual updates still respect its rate limits. The on-stream update/status line stays hidden; use the editor controls, local preview or tray menu to manage the widget.

## Keys and troubleshooting

Manage the bridge's Riot key through the local preview in your regular browser: paste a replacement into **Riot API key** and press **Enter**, or click **Update key**. Riot checks the key before it is saved locally in `.env`, and connected widgets refresh while keeping their current block. Leave the StreamElements widget key blank so it uses the bridge key. A key entered in StreamElements overrides the bridge key; its masked field does not make it secret. The widget does not display the key or save it to the shared StreamElements store.

If Riot rejects a development key, replace it through the local preview; these keys expire every 24 hours. No restart is required when applying a key there. A rejected replacement leaves the saved key unchanged. For connection, account and launcher issues, see [the main troubleshooting table](../README.md#if-something-is-wrong).

An existing installation needs updated HTML, CSS and JS copied into the corresponding editor tabs after a design update. Recopy FIELDS when settings or controls change.

## Development

The source files live in this folder for both display routes. See [the design notes](../DESIGN-REWORK.md) for layout decisions, browser checks and the gameplay review. Backend checks run from the project folder with `node --test tests/*.test.mjs`.

This widget is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
