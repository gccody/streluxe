/** Arrow keys move between cards the way they lie on screen, like a TV remote. */

const CARDS = ".card[href], .card-link, .similar-link";

const center = (box: DOMRect): number => box.left + box.width / 2;

function closestTo(x: number, cards: HTMLElement[]): HTMLElement | null {
  let best: HTMLElement | null = null;
  let distance = Infinity;
  for (const card of cards) {
    const away = Math.abs(center(card.getBoundingClientRect()) - x);
    if (away < distance) {
      best = card;
      distance = away;
    }
  }
  return best;
}

/** The nearest line of cards above or below, and the card in it closest to where we were. */
function verticalNeighbour(from: DOMRect, cards: HTMLElement[], down: boolean): HTMLElement | null {
  let line = Infinity;
  let candidates: HTMLElement[] = [];
  for (const card of cards) {
    const box = card.getBoundingClientRect();
    const gap = down ? box.top - from.bottom : from.top - box.bottom;
    if (gap < -8 || gap > line + 8) continue;
    if (gap < line - 8) candidates = [];
    line = Math.min(line, gap);
    candidates.push(card);
  }
  // Only what is actually on screen: rows scroll sideways independently.
  const visible = candidates.filter((card) => {
    const box = card.getBoundingClientRect();
    return box.right > 0 && box.left < innerWidth;
  });
  return closestTo(center(from), visible.length ? visible : candidates);
}

/** Moves focus for an arrow key; says whether it did. */
export function moveFocus(key: string, scope: HTMLElement): boolean {
  const active = document.activeElement as HTMLElement | null;
  if (!active || !scope.contains(active)) return false;
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  const cards = Array.from(scope.querySelectorAll<HTMLElement>(CARDS));
  let next: HTMLElement | null = null;
  if (vertical) {
    if (!active.matches(CARDS) && !active.closest(".hero-content")) return false;
    next = verticalNeighbour(active.getBoundingClientRect(), cards, key === "ArrowDown");
    // Above the first row are the hero's buttons.
    if (!next && key === "ArrowUp") {
      next = scope.querySelector<HTMLElement>("#hero:not([hidden]) .hero-slide:not([inert]) .btn--primary");
    }
  } else if (active.matches(CARDS)) {
    const line = Array.from(
      active.closest(".row-track, .grid, .similar-grid")?.querySelectorAll<HTMLElement>(CARDS) ?? [],
    );
    next = line[line.indexOf(active) + (key === "ArrowRight" ? 1 : -1)] ?? null;
  }
  if (!next || next === active) return false;
  next.focus({ preventScroll: true });
  next.scrollIntoView({
    block: next.closest(".hero") ? "end" : vertical ? "center" : "nearest",
    inline: "nearest",
    behavior: "smooth",
  });
  return true;
}
