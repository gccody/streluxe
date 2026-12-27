import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { pageView } from "../src/app/pageView";
import { Board } from "../src/components/episodes";
import { Details } from "../src/overlays/Details";
import { PlayerShell } from "../src/player/PlayerShell";
import { demoDetail } from "../worker/demo";

function render(node: React.ReactNode) {
  return parseHTML(`<html><body>${renderToStaticMarkup(node)}</body></html>`).document;
}

describe("React frontend", () => {
  const detail = demoDetail("tv", 1396)!;
  test("title details expose playable episodes and accessible actions", () => {
    const document = render(<Details item={detail} detail={detail} />);
    expect(document.querySelector("#dialog-title")?.textContent).toContain(detail.title);
    expect(document.querySelector(".episode")?.getAttribute("href")).toBe("/watch/tv/1396/1/1");
    expect(document.querySelectorAll('[data-action="rate"]')).toHaveLength(3);
    expect(document.querySelector('[data-action="toggle-list"]')?.hasAttribute("aria-label")).toBe(true);
  });
  test("long seasons paginate without changing episode numbers", () => {
    const first = { ...detail.seasons[0]!, episodeCount: 53 };
    const document = render(
      <Board
        detail={{ ...detail, seasons: [first] }}
        onViewChange={() => {}}
        view={{ season: first.seasonNumber, page: 1 }}
        mark={{ season: first.seasonNumber, episode: 52, label: "Playing" }}
      />,
    );
    expect(document.querySelectorAll(".episode")).toHaveLength(3);
    expect(document.querySelector(".episode.is-current")?.getAttribute("data-episode")).toBe("52");
    expect(document.querySelector(".episode.is-current")?.textContent).toContain("Playing");
  });
  test("search treats a query as text and renders a retry action on failure", () => {
    const query = '<img src=x onerror="alert(1)">';
    const view = pageView(
      { name: "search", query, filter: "all" },
      {
        managing: false,
        homeLoading: false,
        homeError: null,
        search: { query, loading: false, results: [], error: "Offline", notice: null },
      },
    );
    const document = render(view.children);
    expect(document.querySelector("h1")?.textContent).toContain(query);
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector('[data-action="retry-search"]')).not.toBeNull();
  });
  test("player exposes a single inline video and keeps panel content separate", () => {
    const document = render(<PlayerShell view={{ panel: <h3>Episodes</h3> }} />);
    expect(document.querySelectorAll("video")).toHaveLength(1);
    expect(document.querySelector("video")?.outerHTML).toMatch(/playsinline/i);
    expect(document.querySelector('[data-el="panel"] h3')?.textContent).toBe("Episodes");
    expect(document.querySelector('[data-do="toggle"]')?.getAttribute("aria-label")).toBe("Play");
  });
});
