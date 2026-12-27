/**
 * Cutting a body by its TEXT only (long snaps in lists, X-like): pictures, video facades and embeds
 * never count towards the cut and are never sliced.
 *
 * A body is a list of top-level blocks, each measured as `text` (its height without the media in
 * it) and `media` (whether it holds any). The plan keeps blocks until `budget` pixels of text are
 * shown; the block that crosses the budget is clipped to what is left, unless it holds media (then
 * it shows whole, a little more text rather than a sliced picture). After the cut, blocks of media
 * alone stay visible (a snap's pictures show under its cut text); every other block is hidden
 * until the reader opens it. Nothing is cut unless the text runs past the budget by more than
 * `slack` (one more line is not worth a "Show more").
 */
export type ClampBlock = { text: number; media: boolean };
export type BlockPlan = { kind: "show" } | { kind: "clip"; height: number } | { kind: "hide" };

export function planTextClamp(blocks: readonly ClampBlock[], budget: number, slack = 0): BlockPlan[] | null {
  const total = blocks.reduce((sum, block) => sum + block.text, 0);
  if (total <= budget + slack) return null;
  let shown = 0;
  let cut = false;
  return blocks.map((block): BlockPlan => {
    const mediaOnly = block.media && block.text === 0;
    if (cut) return mediaOnly ? { kind: "show" } : { kind: "hide" };
    if (shown + block.text <= budget) {
      shown += block.text;
      return { kind: "show" };
    }
    cut = true;
    const left = budget - shown;
    shown = budget;
    if (block.media) return { kind: "show" };
    return left > 0 ? { kind: "clip", height: left } : { kind: "hide" };
  });
}
