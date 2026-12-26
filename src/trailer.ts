import { icons } from "./icons";
import { closeOnPress, escapeHtml, parseMarkup } from "./ui";

/** Plays a trailer on its own, with the page behind it dimmed. */

let open: HTMLDialogElement | null = null;

export function closeTrailer(): void {
  open?.close();
}

export function openTrailer(key: string, title: string): void {
  closeTrailer();
  const id = encodeURIComponent(key);
  const params = "autoplay=1&rel=0&playsinline=1&modestbranding=1";
  const dialog = parseMarkup(`
    <dialog class="trailer" aria-label="Trailer for ${escapeHtml(title)}">
      <div class="trailer-head">
        <h2>${escapeHtml(title)}</h2>
        <button class="round-btn" type="button" data-close aria-label="Close trailer" title="Close">${icons.close}</button>
      </div>
      <div class="trailer-frame">
        <iframe src="https://www.youtube-nocookie.com/embed/${id}?${params}" title="Trailer for ${escapeHtml(title)}"
          allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen
          referrerpolicy="strict-origin-when-cross-origin"></iframe>
      </div>
      <p class="trailer-foot">Not playing? <a class="text-link" href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener noreferrer">Watch it on YouTube</a></p>
    </dialog>`) as HTMLDialogElement;
  closeOnPress(dialog);
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (open === dialog) open = null;
  });
  document.body.append(dialog);
  dialog.showModal();
  open = dialog;
}
