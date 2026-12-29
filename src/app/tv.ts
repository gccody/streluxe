const key = "streluxe:tv";
export function tvMode() {
  return document.documentElement.classList.contains("tv");
}
export function setTV(on: boolean) {
  document.documentElement.classList.toggle("tv", on);
  try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* device storage disabled */ }
}

const selector = 'a[href],button,input,select,summary,[tabindex="0"]';
const visible = (el: HTMLElement) => !el.matches(":disabled,[tabindex='-1'],.skip-link") &&
  !el.closest("[inert],[hidden],[aria-hidden=true],.is-hidden") && !!el.getClientRects().length &&
  getComputedStyle(el).visibility !== "hidden";

// Some TV browsers send only the legacy LG/Samsung remote key code.
const mediaKeys: Record<number, string> = {
  415: "MediaPlay", 19: "MediaPause", 10252: "MediaPlayPause", 413: "MediaStop",
  412: "MediaRewind", 417: "MediaFastForward", 10233: "MediaTrackNext", 10221: "Caption",
};

export function mediaAction(key: string, code: number, paused: boolean) {
  switch (!key || key === "Unidentified" ? mediaKeys[code] : key) {
    case "MediaPlay": return paused ? "toggle" : null;
    case "MediaPause": return paused ? null : "toggle";
    case "MediaPlayPause": return "toggle";
    case "MediaStop": return "exit";
    case "MediaRewind": return "back";
    case "MediaFastForward": return "forward";
    case "MediaTrackNext": return "next";
    case "Caption": return "languages";
    default: return undefined;
  }
}

function move(scope: HTMLElement, direction: string) {
  const controls = Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(visible);
  const from = document.activeElement as HTMLElement;
  let next: HTMLElement | undefined;
  if (!controls.includes(from)) {
    next = controls.find(el => el.matches('[data-do="skip-marker"],.player-card [data-do="next"]')) ??
      controls.find(el => el.matches('[data-do="toggle"],.main-nav [aria-current],.gate-tile')) ?? controls[0];
  } else {
    const origin = from.getBoundingClientRect();
    const horizontal = direction === "ArrowRight" || direction === "ArrowLeft";
    const sign = direction === "ArrowRight" || direction === "ArrowDown" ? 1 : -1;
    let best = Infinity;
    for (const el of controls) {
      const rect = el.getBoundingClientRect();
      const dx = rect.x + rect.width/2 - origin.x - origin.width/2;
      const dy = rect.y + rect.height/2 - origin.y - origin.height/2;
      const ahead = (horizontal ? dx : dy) * sign;
      if (ahead < 3) continue;
      if (!horizontal && (rect.right < 0 || rect.left > innerWidth)) continue;
      const across = Math.abs(horizontal ? dy : dx);
      const score = ahead + across * 2.5;
      if (score < best) { best = score; next = el; }
    }
  }
  if (next) {
    next.focus({ preventScroll:true });
    next.scrollIntoView({ block:next.closest("header") ? "nearest" : "center", inline:"nearest" });
  }
}

export function installRemote(back: () => void) {
  const param = new URLSearchParams(location.search).get("tv");
  try { setTV((param ?? localStorage.getItem(key)) === "1"); } catch { setTV(param === "1"); }
  document.addEventListener("keydown", event => {
    if (!tvMode() || event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    const player = document.querySelector<HTMLElement>(".player");
    const dialog = document.querySelector<HTMLElement>("dialog[open]");
    const profileMenu = document.getElementById("profile-menu");
    const menu = profileMenu?.getClientRects().length ? profileMenu : null;
    const edit = target.matches("input:not([type=checkbox],[type=range]),textarea");
    if (player && !edit && (!dialog || dialog.matches(".cast-dialog"))) {
      const paused = dialog ? dialog.querySelector('[data-do="cast-toggle"]')?.getAttribute("data-paused") === "true"
        : player.querySelector("video")?.paused ?? true;
      const action = mediaAction(event.key, event.keyCode, paused);
      if (action !== undefined) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!action || (event.repeat && action !== "back" && action !== "forward")) return;
        player.dispatchEvent(new Event("pointermove", { bubbles: true }));
        const command = !dialog ? action : action === "exit" ? "stop-cast" : "cast-" + action;
        (dialog ?? player).querySelector<HTMLElement>(`[data-do="${command}"]:not([hidden])`)?.click();
        return;
      }
    }
    const cancel = ["BrowserBack","GoBack","Back","Escape"].includes(event.key) ||
      (!edit && event.key === "Backspace") || [461,10009].includes(event.keyCode);
    if (cancel) {
      if (event.key === "Escape" && (dialog || player || menu || edit)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (dialog instanceof HTMLDialogElement) dialog.close();
      else if (menu) menu.hidePopover();
      else if (player) (player.querySelector<HTMLElement>('.player-panel:not([hidden]) [data-do="close-panel"]')
        ?? player.querySelector<HTMLElement>('[data-do="exit"]'))?.click();
      else if (edit) target.blur();
      else back();
      return;
    }
    if (edit && !["ArrowUp","ArrowDown"].includes(event.key)) return;
    const scope = dialog ?? menu ?? player?.querySelector<HTMLElement>(".player-panel:not([hidden]),.player-end:not([hidden])")
      ?? player ?? document.querySelector<HTMLElement>("#dialog-root > .dialog-scroll") ?? document.body;
    const ok = ["Enter","Select","OK"].includes(event.key);
    if (ok && event.repeat) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (ok && player && !dialog && !target.closest(".player-skip,.player-card") &&
        (target === player || !player.classList.contains("is-awake") && scope === player)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      player.querySelector<HTMLElement>('[data-do="toggle"]')?.click();
    } else if (ok && (target.matches("input[type=checkbox]") || event.key !== "Enter")) {
      event.preventDefault();
      target.click();
    } else if (event.key.startsWith("Arrow")) {
      if (target instanceof HTMLSelectElement &&
        ((event.key === "ArrowUp" && target.selectedIndex > 0) ||
         (event.key === "ArrowDown" && target.selectedIndex < target.options.length - 1))) return;
      if (target.matches("input[type=range]") && ["ArrowLeft","ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      player?.dispatchEvent(new Event("pointermove", { bubbles:true }));
      move(scope,event.key);
    }
  },true);
}
