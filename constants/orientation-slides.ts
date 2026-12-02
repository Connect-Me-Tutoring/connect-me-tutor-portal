/** Approved, non-hidden slides from the Connect Me orientation deck. */
const SLIDE_COUNT = 20;
/** Bump when the deck is replaced in storage so browsers skip cached redirects. */
const SLIDE_DECK_VERSION = 3;

export const ORIENTATION_SLIDES = Array.from({ length: SLIDE_COUNT }, (_, index) => {
  const filename = `slide-${String(index + 1).padStart(2, "0")}.webp`;

  return `/api/orientation/slides/${filename}?v=${SLIDE_DECK_VERSION}`;
});
