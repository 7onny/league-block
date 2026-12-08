# Widget design improvement guide

I reviewed the current dark, light, and narrow previews alongside the widget styles. **The foundation is clean. The biggest improvement would be making the block’s results more prominent and easier to read during a stream.** At present, the account name attracts more attention than the session outcome.

I would improve it in this order:

## 1. Establish a clearer visual hierarchy

Make the viewer notice the block record first, individual game results second, and account details third.

Keep the existing three sections: account header, game cards, and summary footer. Increase the footer’s **1W / 1L** to around **22–24px**, while reducing the account name slightly to **17–18px**. This gives the widget a stronger focal point without adding content.

## 2. Simplify the header

Keep the avatar beside the account name and group rank with LP on the right. Align both groups consistently.

Reduce the visual weight of the region badge and Riot tag. Change the widely spaced “TODAY’S BLOCK” lettering to a tighter treatment. These details should support the identity without competing with the results.

## 3. Make the typography readable at stream size

The current WIN/LOSS labels are **10px**, and champion names are **11px**. Those are the first elements I would enlarge.

Suggested starting sizes at the current 530px card width:

| Element | Suggested size |
|---|---|
| Block record | 22–24px, semibold |
| Account name | 17–18px, semibold |
| Rank and game result | 14px, semibold |
| Champion name | 12–13px |
| Supporting labels | 11–12px |

Use fewer text treatments, with consistent weights and line heights.

## 4. Make each game’s outcome unmistakable

Currently, a small coloured word carries almost all the result information.

Give completed cards a subtle mint or rose tint, or a thin coloured edge. Keep the explicit **WIN / LOSS** labels and make them more prominent than champion names.

Try a **48px square portrait** inside a slightly taller, roughly **64px card**. This gives champion artwork a consistent crop and the text more breathing room.

## 5. Give the pending slots a clear progression

“Up next” currently looks almost as quiet as an ordinary empty slot.

Give the next slot a slightly stronger outline and the label **Next game**. Keep later slots subdued. Use discreet, consistently positioned game numbers across all three cards so the sequence remains clear after games finish.

Reserve that emphasis for the next slot; it should not imply that a match is currently underway.

## 6. Refine spacing and surface styling

Standardise spacing around a **4 / 8 / 16 / 24px** rhythm. Align the header, cards, and footer to the same left and right edges, with equal gaps between cards.

Keep the dark navy foundation and existing rounded shape. Soften the broad drop shadow slightly and test it over gameplay—the saved previews show it against white, where it appears particularly strong.

Use one restrained cool accent for the next-game state, leaving mint and rose to communicate results.

## 7. Create a deliberate compact layout

In the narrow preview, the rank drops into a separate row and Orianna becomes “Ori…”. That weakens the composition.

Below roughly **400px**, switch to three portrait-led tiles with prominent result labels. Simplify secondary metadata and give account and rank a defined arrangement. Preserve the result text before sacrificing space to champion names.

Treat this as a designed compact version, with its own layout rules.

## 8. Add engagement through meaningful transitions

When a result arrives, reveal that card with a short **180–240ms fade and slight upward movement**. Update the record at the same time.

Play the transition once per new result. For the third game, show a restrained **Block complete** treatment. Keep the finished state still so attention returns to the gameplay.

## 9. Validate the design inside the actual stream

Review it over bright and dark gameplay, at its intended OBS size, and in a 720p playback preview. Check empty, partial, and completed blocks; all wins; all losses; long names; and missing portraits.

Aim for at least **4.5:1 contrast for normal text**, following [W3C’s contrast guidance](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum/). The current dark palette already has useful contrast; text size and visual emphasis deserve the first attention.

**My first pass would focus on three changes: enlarge the block record, strengthen the game-result cards, and resolve the compact layout.** Those would deliver the largest improvement while preserving the widget’s restrained style.
