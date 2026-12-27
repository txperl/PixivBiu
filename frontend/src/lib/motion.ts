// JS-side motion timings. CSS durations and easings live in styles/globals.css
// (`ease-standard`, `ease-emphasized`, `ease-spring`); durations stay on the
// 100 (popups) / 150 (hover, color) / 200 (state, overlays) / 300 (morph,
// image reveal) scale, plus 400 for the `ease-spring-soft` travel spring.

/** Image fade-in after decode; matches PximgImage's `duration-300`. */
export const IMAGE_REVEAL_MS = 300;

/** Make room for a confirmed comment or close the gap after deletion. */
export const COMMENT_ROW_MS = 300;

/** Hover intent before a card preview opens, so passing over the trigger doesn't. */
export const PREVIEW_OPEN_DELAY_MS = 120;

/** After a preview closes, the next one opens at once within this window. */
export const PREVIEW_WARM_MS = 400;
