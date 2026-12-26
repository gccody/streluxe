import type { TitleSummary } from "../shared/types";
import { lightPage } from "./ambient";
import { fetchTitle } from "./api";
import { thumbnail } from "./cards";
import { rankOf } from "./catalog";
import { icons } from "./icons";
import { titleKey } from "./store";
import {
  detailsLink,
  escapeHtml,
  imgUrl,
  listButtonMarkup,
  mediaLabel,
  parseMarkup,
  playButtonMarkup,
  rankMarkup,
  ratingMarkup,
  tint,
  titleArtMarkup,
} from "./ui";

/** The full-width slideshow of featured titles at the top of a page. */

const SWIPE = 44;
const phone = window.matchMedia("(max-width: 720px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

export interface Hero {
  /** Keep its place while it isn't known yet which titles there are. */
  reserve(): void;
  /** Show these titles; does nothing if they are already up. */
  show(items: TitleSummary[]): void;
  hide(): void;
  /** Redraw the buttons of the current slide after progress or lists changed. */
  refresh(): void;
}

function backdropSet(path: string): string {
  return `${imgUrl(path, "w1280")} 1280w, ${imgUrl(path, "w1920_and_h1080_multi_faces")} 1920w, ${imgUrl(path, "original")} 3840w`;
}

function actionsMarkup(item: TitleSummary): string {
  return `
    <div class="actions hero-actions">
      ${playButtonMarkup(item)}
      ${detailsLink(item, `${icons.info}<span>More Info</span>`, { class: "btn btn--secondary" })}
      ${listButtonMarkup(item, "icon")}
    </div>`;
}

function slideMarkup(item: TitleSummary): string {
  const backdrop = item.backdropPath ?? item.posterPath;
  const poster = item.posterPath
    ? `<source media="(max-width: 720px)" srcset="${escapeHtml(imgUrl(item.posterPath, "w780"))}">`
    : "";
  const image = backdrop
    ? `<picture>${poster}<img class="hero-img" src="${escapeHtml(imgUrl(backdrop, "w1280"))}" srcset="${escapeHtml(backdropSet(backdrop))}" sizes="100vw" alt="" decoding="async" fetchpriority="high" draggable="false"></picture>`
    : "";
  const genres = item.genres.slice(0, 3).join(", ");
  return `
    <article class="hero-slide${item.posterPath ? " has-poster" : ""}">
      <div class="hero-bg art" style="${tint(item)}">${image}<div class="hero-shade"></div></div>
      <div class="hero-content">
        ${titleArtMarkup(item, "h2")}
        <div class="meta">
          ${rankMarkup(rankOf(item.mediaType, item.id), true)}
          ${ratingMarkup(item)}
          ${item.year ? `<span>${escapeHtml(item.year)}</span>` : ""}
          <span>${mediaLabel(item.mediaType)}</span>
          ${genres ? `<span class="meta-genres">${escapeHtml(genres)}</span>` : ""}
        </div>
        <p class="hero-overview">${escapeHtml(item.overview)}</p>
        ${actionsMarkup(item)}
      </div>
    </article>`;
}

/** Made of the parts of a slide and as high as one, so nothing below moves when the first arrives. */
const SKELETON = `
  <div class="hero-slide hero-skeleton has-poster" aria-hidden="true">
    <div class="hero-bg"></div>
    <div class="hero-content">
      <div class="title-art skeleton"></div>
      <div class="meta"><div class="skeleton skeleton-line skeleton-line--md"></div></div>
      <div class="hero-overview"><div class="skeleton skeleton-line"></div></div>
      <div class="actions hero-actions"><div class="skeleton skeleton-line skeleton-line--btn"></div></div>
    </div>
  </div>`;

function pickMarkup(item: TitleSummary, index: number): string {
  const path = item.backdropPath ?? item.posterPath;
  return `<button class="hero-pick" type="button" data-index="${index}"><span class="hero-pick-art art" style="${tint(item)}">${path ? thumbnail(path) : ""}<span class="hero-pick-state"></span></span><span class="hero-pick-bar"><span></span></span></button>`;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Wait for an image to be paintable, but never hold up the slide for long. */
function imageReady(img: HTMLImageElement | null): Promise<unknown> {
  return img ? Promise.race([img.decode().catch(() => {}), wait(1800)]) : Promise.resolve();
}

/** Only the home page's titles arrive with their logo; look up the others. */
async function withLogo(item: TitleSummary): Promise<TitleSummary> {
  if (item.logoPath !== undefined) return item;
  const detail = await Promise.race([
    fetchTitle(item.mediaType, item.id).catch(() => null),
    wait(1500).then(() => null),
  ]);
  return detail?.logoPath ? { ...item, logoPath: detail.logoPath } : item;
}

export function createHero(root: HTMLElement): Hero {
  root.innerHTML = `<div class="hero-slides"></div><div class="hero-picker" role="group" aria-label="Featured titles"></div>`;
  const slides = root.querySelector<HTMLElement>(".hero-slides")!;
  const picker = root.querySelector<HTMLElement>(".hero-picker")!;
  let items: TitleSummary[] = [];
  let shown = "";
  let index = 0;
  let turn = 0;
  let paused = false;

  /** The thumbnail of the title that is up also stops the slideshow, and starts it again. */
  function paintPicks(): void {
    root.classList.toggle("is-paused", paused);
    for (const [at, pick] of picker.querySelectorAll<HTMLElement>(".hero-pick").entries()) {
      const active = at === index;
      const title = items[at]!.title;
      const label = !active
        ? `Show ${title}`
        : reducedMotion.matches
          ? title
          : `${paused ? "Continue" : "Pause"} slideshow`;
      pick.classList.toggle("is-active", active);
      pick.setAttribute("aria-label", label);
      pick.setAttribute("aria-current", String(active));
      pick.title = label;
      pick.querySelector(".hero-pick-state")!.innerHTML =
        active && !reducedMotion.matches ? (paused ? icons.play : icons.pause) : "";
    }
  }

  /** Phones show the poster in the hero, larger screens the backdrop. */
  function light(): void {
    const item = items[index];
    if (!item) return;
    const { backdropPath, posterPath } = item;
    lightPage(phone.matches ? (posterPath ?? backdropPath) : (backdropPath ?? posterPath));
  }

  /** Have a title's logo and picture in the cache before it's their turn. */
  function prepare(item: TitleSummary | undefined): void {
    if (!item) return;
    void withLogo(item);
    const image = new Image();
    if (phone.matches && item.posterPath) {
      image.src = imgUrl(item.posterPath, "w780");
    } else if (item.backdropPath) {
      image.sizes = "100vw";
      image.srcset = backdropSet(item.backdropPath);
    }
  }

  async function go(to: number): Promise<void> {
    const summary = items[to];
    if (!summary) return;
    const now = ++turn;
    index = to;
    paintPicks();
    // The picture shouldn't have to wait for the logo to be looked up.
    if (summary.logoPath === undefined) prepare(summary);
    const item = await withLogo(summary);
    if (now !== turn) return;
    items[to] = item;
    const slide = parseMarkup(slideMarkup(item));
    // The browser only picks a <picture> source once the slide is in the page.
    slide.classList.add("is-waiting");
    slide.inert = true;
    const previous = Array.from(slides.children) as HTMLElement[];
    slides.append(slide);
    await imageReady(slide.querySelector<HTMLImageElement>(".hero-img"));
    if (now !== turn) {
      slide.remove();
      return;
    }
    slide.classList.remove("is-waiting");
    slide.inert = false;
    if (!root.hidden) light();
    for (const old of previous) {
      old.inert = true;
      old.classList.add("is-leaving");
      window.setTimeout(() => old.remove(), reducedMotion.matches ? 0 : 950);
    }
    prepare(items[(to + 1) % items.length]);
  }

  function step(direction: number): void {
    if (items.length > 1) void go((index + direction + items.length) % items.length);
  }

  root.addEventListener("click", (event) => {
    const pick = (event.target as Element).closest<HTMLElement>(".hero-pick");
    if (!pick) return;
    const picked = Number(pick.dataset.index);
    if (picked !== index) {
      void go(picked);
    } else if (!reducedMotion.matches) {
      paused = !paused;
      paintPicks();
    }
  });

  // The progress bar under the active thumbnail is the timer. CSS pauses it while
  // the hero is hovered, focused, covered or scrolled away.
  root.addEventListener("animationend", (event) => {
    if (event.animationName === "hero-progress" && !root.hidden && !reducedMotion.matches) step(1);
  });
  new IntersectionObserver(
    ([entry]) => root.classList.toggle("is-away", entry!.intersectionRatio < 0.35),
    { threshold: [0, 0.35] },
  ).observe(root);

  let swipeFrom: { x: number; y: number } | null = null;
  root.addEventListener(
    "touchstart",
    (event) => {
      const touch = event.touches.length === 1 ? event.touches[0]! : null;
      swipeFrom = touch && { x: touch.clientX, y: touch.clientY };
    },
    { passive: true },
  );
  root.addEventListener(
    "touchend",
    (event) => {
      const touch = event.changedTouches[0];
      if (!swipeFrom || !touch) return;
      const x = touch.clientX - swipeFrom.x;
      const y = touch.clientY - swipeFrom.y;
      swipeFrom = null;
      if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(y) * 1.5) step(x < 0 ? 1 : -1);
    },
    { passive: true },
  );
  phone.addEventListener("change", () => {
    if (!root.hidden) light();
  });

  function refresh(): void {
    const item = items[index];
    const actions = slides.querySelector(".hero-slide:not(.is-leaving, .is-waiting) .hero-actions");
    if (item && actions) actions.replaceWith(parseMarkup(actionsMarkup(item)));
  }

  function reserve(): void {
    root.hidden = false;
    if (!slides.querySelector(".hero-skeleton")) slides.innerHTML = SKELETON;
  }

  return {
    reserve,
    show(next) {
      root.hidden = false;
      const key = next.map((item) => titleKey(item.mediaType, item.id)).join();
      if (key === shown) {
        light();
        refresh();
        return;
      }
      shown = key;
      items = [...next];
      reserve();
      picker.innerHTML = items.map(pickMarkup).join("");
      picker.hidden = items.length < 2;
      void go(0);
    },
    hide() {
      root.hidden = true;
    },
    refresh,
  };
}
