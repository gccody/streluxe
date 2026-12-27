import { Icon } from "../components/Title";
import { modal } from "./modal";
/** Plays a trailer on its own, with the page behind it dimmed. */

let open: HTMLDialogElement | null = null;

export function closeTrailer(): void {
  open?.close();
}

export function openTrailer(key: string, title: string): void {
  closeTrailer();
  const id = encodeURIComponent(key);
  const params = "autoplay=1&rel=0&playsinline=1&modestbranding=1";
  const dialog = modal(
    "trailer",
    "Trailer for " + title,
    <>
      <div className="trailer-head">
        <h2>{title}</h2>
        <button className="round-btn" type="button" data-close aria-label="Close trailer" title="Close">
          <Icon name="close" />
        </button>
      </div>
      <div className="trailer-frame">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${id}?${params}`}
          title={"Trailer for " + title}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <p className="trailer-foot">
        Not playing?{" "}
        <a
          className="text-link"
          href={"https://www.youtube.com/watch?v=" + id}
          target="_blank"
          rel="noopener noreferrer"
        >
          Watch it on YouTube
        </a>
      </p>
    </>,
  );
  dialog.addEventListener("close", () => {
    if (open === dialog) open = null;
  });
  open = dialog;
}
