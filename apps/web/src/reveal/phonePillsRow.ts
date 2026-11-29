/**
 * flight-pills-width-one (UIUX-phone3d-READY.md P2, DECIDED-BY-LEAD at the lead's line stamped 06:24 on 29 Nov): the
 * phone's pill row stands from left 24 to the window's edge less 24, its two pills 10 apart, and fits within 1 px (the
 * pills' own sub-pixel widths: the sample night's row at 390 is 0.3 px over and stands whole). Where it does not fit,
 * the row stacks by the records' own rule, "side-by-side things stack" (the row first, the stack second).
 */
export const PHONE_PILLS_GAP_PX = 10;
export const PHONE_PILLS_FIT_SLACK_PX = 1;

/** Whether the craft pill and the photo-view pill stand side by side in a row of this width. */
export function phonePillsFit(rowWidthPx: number, craftPillPx: number, viewPillPx: number): boolean {
  return craftPillPx + PHONE_PILLS_GAP_PX + viewPillPx <= rowWidthPx + PHONE_PILLS_FIT_SLACK_PX;
}
