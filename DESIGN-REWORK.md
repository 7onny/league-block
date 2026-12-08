# Widget design rework

This branch implements `WIDGET-DESIGN-GUIDE.md` at the requested 530px box width. The account avatar, live API connection, saved blocks, remake exclusion, manual refresh and tray controls remain part of the widget.

## Visual changes

| Guide step | Implemented result |
| --- | --- |
| Hierarchy | A 24px semibold W/L record leads the summary. Account name is 18px; results and rank are 14px. |
| Header | Account and avatar stay together on the left; rank and LP align on the right. The tag and region are quieter, and “Today’s block” uses tighter lettering. |
| Typography | Champion names are 12px and supporting text is at least 11px. Consistent line heights and two principal weights reduce competing treatments. |
| Outcomes | 48px square portraits sit in cards with a 64px body. Explicit WIN/LOSS labels lead the text, supported by subtle mint/rose fills. |
| Progression | Every card has a consistent 01/02/03 marker. Only the next unplayed slot has the cool outline and “Next game” label. |
| Spacing/surface | 4/8/16/24px spacing, aligned section edges, equal card widths, the existing navy foundation and 18px corners, and a softer bottom-right shadow. |
| Compact view | Below 400px of actual box width, three portrait-led tiles preserve 14px result labels. Rank remains in the same header arrangement; secondary metadata and visible champion names are hidden. |
| Motion | New results reveal once with a 220ms fade and 4px upward movement. Existing cards are retained in place, and restored results do not animate. Reduced-motion preferences disable the reveal. Completion is a still label and small check. |
| Stream review | Reviewed the user-supplied 1920×1080 gameplay frame over bright terrain and dark brush, plus an encoded and decoded 1280×720 recording. The 530px box fits bottom-left beside the existing HUD in that frame. |

## Validation and review

The design browser check covers 13 captured states/layouts: empty, one result, mixed partial, completed, all wins, all losses, long names/missing portraits, light and grey backgrounds, and 320/375/400/440px browser-source widths. It also checks a narrow widget inside a 1920px viewport, so compact behaviour is driven by the container rather than only the page.

There are 164 computed text-contrast checks across the selected surfaces; the measured minimum is **4.62:1**. The target is at least 4.5:1 for normal text, using the [W3C contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html). This check uses opaque surfaces; a user-selected transparent background also depends on the gameplay beneath it.

Review files are generated locally under `output/design-review/`:

- `index.html`: visual gallery and the 720p recording.
- `gameplay-widget-detail.png`: the 530px widget over the supplied gameplay frame.
- `gameplay-bright-1080.png` and `gameplay-dark-1080.png`: full-frame context.
- `gameplay-preview-720p.webm` and `gameplay-playback-720p.png`: the recorded playback and a frame decoded from it.
- `report.json`: captured cases, contrast results and video dimensions.

The displayed review match results are fixtures. This review uses a supplied stream frame, rather than connecting to or changing a live OBS scene. The source frame, generated images/video and recording helpers are excluded from git.

## Reproduce

Run the existing backend and fetch-script regression checks:

```powershell
node --test tests/*.test.mjs
.\tests\fetch-account.Tests.ps1
```

For the browser checks, set `PLAYWRIGHT_MODULE` to an installed Playwright module and `BROWSER_PATH` to a Chromium-compatible browser executable if the bundled browser is not installed. Then run:

```powershell
node scripts/check-widget.mjs
```

For the complete visual review, provide a gameplay frame and FFmpeg helper, and set `PLAYWRIGHT_BROWSERS_PATH` to the cache containing that helper if needed:

```powershell
$env:GAMEPLAY_FRAME = 'C:\path\to\gameplay.png'
$env:FFMPEG_PATH = 'C:\path\to\ffmpeg-win64.exe'
node scripts/check-design.mjs
```

No recording or browser tooling is required to run the widget itself. Existing StreamElements installations need the updated HTML, CSS and JS copied into their corresponding editor tabs; the field definitions and backend API are unchanged by this rework.
