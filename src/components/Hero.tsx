import type { TitleSummary } from "../../shared/types";
import { lightPage } from "../app/ambient";
import { fetchTitle } from "../core/api";
import { useEffect, useRef, useState } from "react";
import { rankOf } from "../core/catalog";
import { keyOf } from "./Cards";
import { Actions, artStyle, Icon, Metadata, TitleArt } from "./Title";
import { imgUrl } from "./ui";

const SWIPE = 44;
const phone = window.matchMedia("(max-width: 720px)");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function backdropSet(path: string): string {
  return `${imgUrl(path, "w1280")} 1280w, ${imgUrl(path, "w1920_and_h1080_multi_faces")} 1920w, ${imgUrl(path, "original")} 3840w`;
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

const skeleton = (
  <div className="hero-slide hero-skeleton has-poster" aria-hidden="true">
    <div className="hero-bg"></div>
    <div className="hero-content">
      <div className="title-art skeleton"></div>
      <div className="meta">
        <div className="skeleton skeleton-line skeleton-line--md"></div>
      </div>
      <div className="hero-overview">
        <div className="skeleton skeleton-line"></div>
      </div>
      <div className="actions hero-actions">
        <div className="skeleton skeleton-line skeleton-line--btn"></div>
      </div>
    </div>
  </div>
);

export function Hero({ items }: { items?: TitleSummary[] | null }) {
  if (!items?.length)
    return (
      <section id="hero" className="hero" aria-label="Featured titles" hidden={!items}>
        {items && <div className="hero-slides">{skeleton}</div>}
      </section>
    );
  return <Slideshow key={items.map(keyOf).join()} items={items} />;
}

function Slideshow({ items }: { items: TitleSummary[] }) {
  const root = useRef<HTMLElement>(null);
  const swipe = useRef<Touch | null>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [away, setAway] = useState(false);
  const [slides, setSlides] = useState<TitleSummary[]>([]);
  const [active, setActive] = useState("");
  const selected = items[index]!;
  const step = (direction: number) => setIndex((i) => (i + direction + items.length) % items.length);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setAway(entry!.intersectionRatio < 0.35), {
      threshold: [0, 0.35],
    });
    observer.observe(root.current!);
    return () => observer.disconnect();
  }, []);

  // Keep the current artwork until the incoming picture is decoded.
  useEffect(() => {
    if (active === keyOf(selected)) return;
    let cancelled = false;
    if (selected.logoPath === undefined) prepare(selected);
    void withLogo(selected).then((item) => {
      if (!cancelled)
        setSlides((previous) => [
          ...previous.filter((old) => keyOf(old) === active && active !== keyOf(item)),
          item,
        ]);
    });
    return () => {
      cancelled = true;
    };
  }, [selected, active]);

  useEffect(() => {
    const next = slides.at(-1);
    if (!next || keyOf(next) !== keyOf(selected) || active === keyOf(next)) return;
    let cancelled = false;
    void imageReady(root.current!.querySelector(".is-waiting .hero-img")).then(() => {
      if (cancelled) return;
      setActive(keyOf(next));
      prepare(items[(index + 1) % items.length]);
    });
    return () => {
      cancelled = true;
    };
  }, [slides, selected, index, items, active]);

  useEffect(() => {
    if (!active) return;
    const item = items.find((item) => keyOf(item) === active)!;
    function light() {
      lightPage(
        phone.matches ? (item.posterPath ?? item.backdropPath) : (item.backdropPath ?? item.posterPath),
      );
    }
    light();
    phone.addEventListener("change", light);
    const timer = window.setTimeout(
      () =>
        setSlides((previous) =>
          previous.filter((slide) => keyOf(slide) === active || keyOf(slide) === keyOf(selected)),
        ),
      reducedMotion.matches ? 0 : 950,
    );
    return () => {
      phone.removeEventListener("change", light);
      window.clearTimeout(timer);
    };
  }, [active, items, selected]);

  return (
    <section
      ref={root}
      id="hero"
      className={`hero${paused ? " is-paused" : ""}${away ? " is-away" : ""}`}
      aria-label="Featured titles"
      onAnimationEnd={(event) => {
        if (event.animationName === "hero-progress" && !reducedMotion.matches) step(1);
      }}
      onTouchStart={(event) => {
        swipe.current = event.touches.length === 1 ? (event.touches[0] as Touch) : null;
      }}
      onTouchEnd={(event) => {
        const from = swipe.current;
        swipe.current = null;
        const to = event.changedTouches[0];
        if (!from || !to) return;
        const x = to.clientX - from.clientX;
        if (Math.abs(x) > SWIPE && Math.abs(x) > Math.abs(to.clientY - from.clientY) * 1.5)
          step(x < 0 ? 1 : -1);
      }}
    >
      <div className="hero-slides">
        {!active && skeleton}
        {slides.map((item) => {
          const id = keyOf(item);
          const backdrop = item.backdropPath ?? item.posterPath;
          const status = id === active ? "" : id === keyOf(selected) ? " is-waiting" : " is-leaving";
          return (
            <article
              key={id}
              inert={!!status}
              className={`hero-slide${item.posterPath ? " has-poster" : ""}${status}`}
            >
              <div className="hero-bg art" style={artStyle(item)}>
                {backdrop && (
                  <picture>
                    {item.posterPath && (
                      <source media="(max-width: 720px)" srcSet={imgUrl(item.posterPath, "w780")} />
                    )}
                    <img
                      className="hero-img"
                      src={imgUrl(backdrop, "w1280")}
                      srcSet={backdropSet(backdrop)}
                      sizes="100vw"
                      alt=""
                      decoding="async"
                      fetchPriority="high"
                      draggable={false}
                    />
                  </picture>
                )}
                <div className="hero-shade" />
              </div>
              <div className="hero-content">
                <TitleArt item={item} />
                <Metadata item={item} rank={rankOf(item.mediaType, item.id)} hero />
                <p className="hero-overview">{item.overview}</p>
                <Actions item={item} hero />
              </div>
            </article>
          );
        })}
      </div>
      <div className="hero-picker" role="group" aria-label="Featured titles" hidden={items.length < 2}>
        {items.map((item, i) => {
          const current = i === index;
          const path = item.backdropPath ?? item.posterPath;
          const label = !current
            ? "Show " + item.title
            : reducedMotion.matches
              ? item.title
              : (paused ? "Continue" : "Pause") + " slideshow";
          return (
            <button
              key={keyOf(item)}
              className={current ? "hero-pick is-active" : "hero-pick"}
              type="button"
              data-index={i}
              aria-current={current}
              aria-label={label}
              title={label}
              onClick={() => {
                if (!current) setIndex(i);
                else if (!reducedMotion.matches) setPaused(!paused);
              }}
            >
              <span className="hero-pick-art art" style={artStyle(item)}>
                {path && <img src={imgUrl(path, "w300")} alt="" decoding="async" draggable={false} />}
                <span className="hero-pick-state">
                  {current && !reducedMotion.matches && <Icon name={paused ? "play" : "pause"} />}
                </span>
              </span>
              <span className="hero-pick-bar">
                <span />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
