# League block widget for OBS

Show your League account, avatar, Solo/Duo rank and a three-game block on stream. Each finished game gets a champion picture and a WIN or LOSS label. Remakes do not count.

**The main setup is an OBS Browser source.** A small background app called the **League Widget Bridge** gets the data from Riot while you stream. Your normal web browser is where you change the widget's settings.

## 1. Get ready — first time only

You need a Windows PC with [OBS Studio](https://obsproject.com/download), an internet connection and the widget project folder saved on that PC.

1. Install the **LTS Windows installer** from [Node.js](https://nodejs.org/en/download) if you do not already have Node.js 22 or newer. Use the installer's default options.
2. If you downloaded this project as a ZIP, extract it first. Keep the extracted folder somewhere you can find it; the launcher needs the other files in that folder.
3. Sign in to the [Riot Developer Portal](https://developer.riotgames.com/) and copy your development API key from the dashboard. This key lets the widget read your account data.

## 2. Start the bridge and save your Riot key

1. Double-click **Start League Bridge.vbs** in the project folder.
2. Right-click its tray icon and choose **Open preview** to open the settings page in your regular web browser.
3. Paste your key into **Riot API key** and press **Enter**, or click **Update key**. The bridge checks the key with Riot, saves it locally in `.env`, and refreshes the preview and connected OBS sources. The field clears after a successful save. Keep your actual key private.

Riot's development keys expire every **24 hours**. Each day, open the preview in your browser, paste a fresh key and press **Enter**. Wait for **API key updated**; OBS picks it up within a few seconds, even if its old key had expired. Your game block is kept and no bridge restart is needed. If Riot rejects the replacement, the saved key is kept and the page explains what to do. [Riot's key guide](https://developer.riotgames.com/docs/portal#api-keys).

## 3. Choose your account and appearance

1. In the same [settings and preview page](http://127.0.0.1:8787/), enter your **Account name**, including the `#tag`, such as `jonnyplayslive#euw`. Select the account's **Region**; EUW is the default.
2. Choose a **Background colour** and **Font**.
3. Click **Apply settings**. You should see a saved-settings message and your account's name, avatar and rank in the preview. Empty game slots are normal if you have not played today.

Account, region, colour and font are saved automatically when you click **Apply settings**. OBS picks up these changes within a few seconds, including after you restart the bridge.

## 4. Add the widget to OBS — first time only

1. Open OBS and select the scene where you want the widget.
2. In **Sources**, click **+**, choose **Browser**, then create a source named **League Block**.
3. Set these properties:

   | OBS property | Value |
   | --- | --- |
   | Local file | Off / unchecked |
   | URL | `http://127.0.0.1:8787/overlay` |
   | Width | `590` |
   | Height | `290` |
   | Shutdown source when not visible | Off / unchecked |
   | Refresh browser source when scene becomes active | Off / unchecked |

4. Leave **Custom CSS** at its default and click **OK**.
5. In the Sources list, place **League Block** above your game capture so it is visible. Drag the widget into an open area of your scene, keeping the game HUD clear.

The box is 530px wide; the extra space leaves room for its shadow. Use the fixed `/overlay` URL above in OBS. The shorter address without `/overlay` is the settings page and would put the controls on stream. These [OBS properties are described in the Browser Source guide](https://obsproject.com/kb/browser-source).

## Before each stream

1. Double-click **Start League Bridge.vbs** if its tray icon is not already running.
2. Check that the widget in OBS shows the correct account and rank.
3. Play your games. Results update about once a minute after Riot publishes them.
4. If the display seems stuck, right-click the tray icon and choose **Refresh data**. This refreshes OBS without clearing the block.

You can close the settings tab and keep streaming. Leave the tray app running for updates. After the stream, choose **Quit** from its tray menu to stop it.

### How a block works

By default, the widget counts the **first three Ranked Solo/Duo games started today**, using Europe/London time. Remakes are skipped; normal surrender losses count. A fourth game does not replace the first one. The block resets for the next London day.

### Block resets

The block resets automatically at the next London day. **Start new block (this browser)** currently resets only the browser where it is clicked; manual block resets are not shared between the desktop preview and OBS.

### Switch account or change the look

Open the settings page from the tray icon, change the account, region, background or font, and click **Apply settings**. Keep the same OBS source and URL. Account settings are shared with OBS; each account and region has its own saved block.

Use the preview page in your regular browser for account, appearance and API key changes. Keep OBS on `/overlay`; you do not need **Interact** or to switch its URL to the settings page.

## If something is wrong

| What you see | What to do |
| --- | --- |
| The settings page will not open | Start **Start League Bridge.vbs**. The bridge and OBS need to run on the same PC. |
| The launcher says Node.js is missing | Install the Node.js LTS Windows installer, then reopen the launcher. |
| “A bridge is already running” | Use its existing tray icon. If you started it in a terminal, stop that copy with **Ctrl+C** before using the launcher. |
| The API key is rejected, or rank never loads | Open the preview in your regular browser, paste a fresh Riot key and press **Enter**. Wait for **API key updated**. The preview and OBS refresh using it without clearing the block. |
| The account cannot be found | Check the full `name#tag` and the selected region. The #tag does not select the region. |
| OBS shows settings controls | Change the Browser source URL to `http://127.0.0.1:8787/overlay`. |
| The widget is hidden or cropped | Check the source is visible and above the game capture. Set its size to **590 × 290** and leave room for the shadow. |
| A finished game has not appeared | Use **Refresh data** from the tray menu. Riot may take time to publish results. Only Solo/Duo games started during this block count. |
| OBS keeps showing an older design | Open the Browser source's **Properties** and click **Refresh cache of current page**. |

## Optional: StreamElements and development

[StreamElements installation](streamelements/README.md) is available if you prefer to manage the widget there. The OBS setup above uses the local Browser source directly.

For development, see [the design notes and browser checks](DESIGN-REWORK.md). The app has no npm dependencies. Backend checks run with `node --test tests/*.test.mjs`.

After installing an updated version of the app, quit and reopen the bridge once to load its new code, then reload the preview. Replacing the daily API key through the preview does not require restarting it. `scripts/check-key-update.mjs` tests Enter submission with an independent OBS-style browser context, including expired-key recovery, rate limits and preservation of block progress. It uses Playwright in the same way as the other browser checks.

If the Windows launcher is unavailable, open a terminal in the project folder and run `node server/server.mjs`. Keep that terminal open while using the widget; **Ctrl+C** stops it.

This widget is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
