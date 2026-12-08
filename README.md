# League stream block widget

A compact StreamElements/OBS overlay showing an account's Solo/Duo rank and a block of three games, with champion portraits, wins and losses. Remakes do not count.

Double-click `Start League Bridge.vbs` with Node.js 22+ installed to start the local Riot bridge with an icon in the Windows notification area beside the clock (possibly inside the hidden-icons arrow). Right-click it for **Refresh data**, **Open preview**, and **Quit**. Double-click the icon to open the preview. Quit stops both the icon and its bridge process.

If a bridge is already running in a terminal, stop it with Ctrl+C before using the launcher. The launcher runs without a terminal window and does not change your saved PowerShell execution policy. Alternatively, run `node server/server.mjs` in a terminal.

See [StreamElements setup and controls](streamelements/README.md) for installation, API key settings, manual refresh and block resets. Copy the four widget files from `streamelements/` into the matching HTML, CSS, JS and FIELDS editor tabs.

The source has no npm dependencies. Use `node --test tests/*.test.mjs` to run backend tests.
