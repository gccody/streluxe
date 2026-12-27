/**
 * Page changes as view transitions, so that a title's artwork travels from the
 * card into the dialog or the player instead of one picture replacing another.
 * Browsers without them, and people who prefer less motion, get the change at once.
 */

const SHARED = "shared-art";
/** A browser too busy to start sooner should make the change without one. */
const PATIENCE = 400;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let latest = 0;

/** "swap" goes from one title's dialog to another's. */
export type TransitionKind = "open" | "swap" | "close" | "play" | "page";

function onScreen(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
}

export function transition(
  kind: TransitionKind,
  update: () => void,
  art: {
    /** Artwork on screen now... */
    from?: HTMLElement | null;
    /** ...and, once `update` has run, the artwork it turns into. */
    to?: () => HTMLElement | null | undefined;
  } = {},
): void {
  if (!document.startViewTransition || reducedMotion.matches || document.hidden) {
    update();
    return;
  }
  const turn = ++latest;
  const from = art.from && onScreen(art.from) ? art.from : null;
  let to: HTMLElement | null = null;
  if (from) from.style.viewTransitionName = SHARED;
  document.documentElement.dataset.transition = kind;
  const late = window.setTimeout(() => running.skipTransition(), PATIENCE);
  const running = document.startViewTransition(() => {
    window.clearTimeout(late);
    if (from) from.style.viewTransitionName = "";
    update();
    const target = from ? (art.to?.() ?? null) : null;
    if (target && onScreen(target)) {
      to = target;
      to.style.viewTransitionName = SHARED;
    }
  });
  // A transition that is overtaken by the next one rejects; that's expected.
  running.ready.catch(() => {});
  void running.finished
    .catch(() => {})
    .then(() => {
      if (to) to.style.viewTransitionName = "";
      if (turn === latest) delete document.documentElement.dataset.transition;
    });
}
