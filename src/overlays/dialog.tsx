import type { MediaType, TitleDetail, TitleSummary } from "../../shared/types";
import { glowFor } from "../app/ambient";
import { explain, fetchTitle, loadedTitle, RequestError } from "../core/api";
import { findTitle, remember } from "../core/catalog";
import { Icon } from "../components/Title";
import { Empty, Retry } from "../components/Page";
import { renderInto } from "../components/render";
import { Details } from "./Details";

/** Everything about one title, in a dialog over the page. */

export interface TitleDialog {
  show(mediaType: MediaType, id: number, options?: { animate?: boolean }): void;
  hide(): void;
  isOpen(): boolean;
  shows(mediaType: MediaType, id: number): boolean;
  /** The artwork at the top, for transitions into and out of the dialog. */
  art(): HTMLElement | null;
  /** Whether the title turned out not to exist. */
  isMissing(): boolean;
  /** Redraw what depends on watch progress. */
  refresh(): void;
  retry(): void;
}

export function createDialog(
  root: HTMLElement,
  options: {
    /** The details of the title have arrived, or won't. */
    onSettled: () => void;
  },
): TitleDialog {
  let current: { mediaType: MediaType; id: number } | null = null;
  let missing = false;

  let turn = 0;

  const dialogEl = (): HTMLElement | null => root.querySelector<HTMLElement>(".dialog");
  const detailNow = (): TitleDetail | null => current && loadedTitle(current.mediaType, current.id);

  /** Light the dialog from its own artwork, like the page behind it. */
  function light(item: TitleSummary): void {
    const dialog = dialogEl();
    void glowFor(item.backdropPath ?? item.posterPath).then((glow) => {
      dialog?.style.setProperty("--glow", glow);
      dialog?.classList.add("is-lit");
    });
  }

  function render(item?: TitleSummary | null, detail?: TitleDetail | null, error?: unknown) {
    const failed = error !== undefined;
    const label = failed ? "Something went wrong" : item ? undefined : "Loading";
    renderInto(
      root,
      <div key={turn} className="dialog-scroll" data-action="dialog-backdrop">
        <div
          className={failed ? "dialog dialog--error" : "dialog"}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          aria-label={label}
          aria-labelledby={item ? "dialog-title" : undefined}
          aria-busy={!failed && !detail}
        >
          <div className="dialog-close">
            <button type="button" data-action="close-dialog" aria-label="Close" title="Close">
              <Icon name="close" />
            </button>
          </div>
          {failed ? (
            missing ? (
              <Empty title="This title isn’t in the catalog" text={explain(error)}>
                <a className="btn btn--primary" href="/search">
                  <span>Search</span>
                </a>
              </Empty>
            ) : (
              <Retry title="Couldn’t load this title" text={explain(error)} action="retry-dialog" />
            )
          ) : item ? (
            <Details item={item} detail={detail ?? null} />
          ) : (
            <>
              <div className="dialog-hero">
                <div className="dialog-art skeleton" />
              </div>
              <div className="dialog-body" aria-hidden="true">
                <div className="skeleton skeleton-line skeleton-line--md" />
                <div className="skeleton skeleton-line skeleton-line--block" />
              </div>
            </>
          )}
        </div>
      </div>,
    );
    if (item) light(item);
  }
  function show(mediaType: MediaType, id: number, { animate = false } = {}): void {
    const now = ++turn;
    current = { mediaType, id };
    missing = false;
    const detail = loadedTitle(mediaType, id);
    const item = detail ?? findTitle(mediaType, id);
    render(item, detail);
    root.firstElementChild?.classList.toggle("is-entering", animate);
    dialogEl()?.focus({ preventScroll: true });
    if (detail) { remember(detail.recommendations ?? []); return; }
    fetchTitle(mediaType, id)
      .then((loaded) => {
        remember([...(loaded.recommendations ?? []), loaded]);
        if (now === turn) render(loaded, loaded);
      })
      .catch((error: unknown) => {
        if (now !== turn) return;
        missing = error instanceof RequestError && error.status === 404;
        render(null, null, error);
        dialogEl()?.focus({ preventScroll: true });
      })
      .finally(() => {
        if (now === turn) options.onSettled();
      });
  }

  return {
    show,
    hide() {
      turn++;
      current = null;
      renderInto(root, null);
    },
    isOpen: () => current !== null,
    isMissing: () => current !== null && missing,
    shows: (mediaType, id) => current?.mediaType === mediaType && current.id === id,
    art: () => root.querySelector<HTMLElement>(".dialog-art"),
    refresh() {
      const detail = detailNow();
      if (!detail || !root.querySelector(".dialog-copy")) return;
      render(detail, detail);
    },
    retry() {
      if (current) show(current.mediaType, current.id);
    },
  };
}
