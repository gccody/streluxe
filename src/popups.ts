import { icons } from "./icons";
import { gelMarkup } from "./pages";
import { deleteProfile, GELS, profiles, saveProfile, type Gel, type Profile } from "./store";
import { attrs, closeOnPress, escapeHtml, parseMarkup } from "./ui";

/** Small dialogs: editing a profile, and the list of keyboard shortcuts. */

function openPopup(title: string, body: string): HTMLDialogElement {
  const popup = parseMarkup(`
    <dialog class="popup" aria-label="${escapeHtml(title)}">
      <div class="popup-head"><h2>${escapeHtml(title)}</h2><button class="round-btn" type="button" data-close aria-label="Close" title="Close">${icons.close}</button></div>
      ${body}
    </dialog>`) as HTMLDialogElement;
  closeOnPress(popup);
  popup.addEventListener("close", () => popup.remove());
  document.body.append(popup);
  popup.showModal();
  return popup;
}

const GEL_NAMES: Record<Gel, string> = {
  amber: "Amber",
  fire: "Fire",
  pink: "Pink",
  violet: "Violet",
  blue: "Blue",
  steel: "Steel",
  moss: "Moss",
};

/** Edit a profile, or make a new one when none is given. */
export function openProfileEditor(profile: Profile | null, onDone: (saved: Profile | null) => void): void {
  const used = new Set(profiles().map((entry) => entry.gel));
  const gel = profile?.gel ?? GELS.find((entry) => !used.has(entry)) ?? "amber";
  const swatches = GELS.map(
    (entry) => `
      <label class="swatch" title="${GEL_NAMES[entry]}">
        <input ${attrs({ type: "radio", name: "gel", value: entry, checked: entry === gel })}>
        <span class="gel" data-gel="${entry}"></span><span class="visually-hidden">${GEL_NAMES[entry]}</span>
      </label>`,
  ).join("");
  const removable = profile && profiles().length > 1;
  const popup = openPopup(
    profile ? "Edit profile" : "Add profile",
    `<form class="profile-form">
      <div class="profile-form-top">
        <span class="profile-form-art">${gelMarkup({ name: profile?.name ?? "", gel })}</span>
        <label class="field"><span>Name</span><input ${attrs({ name: "name", type: "text", maxlength: 20, required: true, autocomplete: "off", value: profile?.name ?? "", autofocus: true })}></label>
      </div>
      <fieldset class="swatches"><legend>Color</legend>${swatches}</fieldset>
      <div class="actions">
        <button class="btn btn--primary" type="submit"><span>${profile ? "Save" : "Add profile"}</span></button>
        ${removable ? `<button class="btn btn--secondary" type="button" data-delete>${icons.trash}<span>Delete</span></button>` : ""}
      </div>
    </form>`,
  );
  const form = popup.querySelector("form")!;
  const nameInput = form.elements.namedItem("name") as HTMLInputElement;
  const chosen = (): Gel => new FormData(form).get("gel") as Gel;
  form.addEventListener("input", () => {
    const art = popup.querySelector(".profile-form-art")!;
    art.innerHTML = gelMarkup({ name: nameInput.value, gel: chosen() });
    nameInput.setCustomValidity("");
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!nameInput.value.trim()) {
      nameInput.setCustomValidity("Give the profile a name.");
      nameInput.reportValidity();
      return;
    }
    const saved = saveProfile({ id: profile?.id, name: nameInput.value, gel: chosen() });
    popup.close();
    onDone(saved);
  });
  const remove = popup.querySelector<HTMLButtonElement>("[data-delete]");
  remove?.addEventListener("click", () => {
    if (!profile) return;
    // Deleting takes the list and history along, so it takes a second press.
    if (!remove.dataset.sure) {
      remove.dataset.sure = "true";
      remove.classList.add("btn--danger");
      remove.querySelector("span")!.textContent = "Delete with its list and history";
      return;
    }
    deleteProfile(profile.id);
    popup.close();
    onDone(null);
  });
}

const SHORTCUTS: { heading: string; keys: [keys: string[], action: string][] }[] = [
  {
    heading: "Anywhere",
    keys: [
      [["/"], "Search"],
      [["←", "→", "↑", "↓"], "Move between titles"],
      [["Esc"], "Close"],
      [["?"], "Show this list"],
    ],
  },
  {
    heading: "While watching",
    keys: [
      [["Space"], "Play or pause"],
      [["←", "→"], "Back or forward 10 seconds"],
      [["↑", "↓"], "Volume"],
      [["M"], "Mute"],
      [["F"], "Full screen"],
      [["P"], "Picture in picture"],
      [["N"], "Next episode"],
      [["C"], "Subtitles"],
      [["E"], "Episodes"],
      [["S"], "Speed and source"],
      [["0", "9"], "Jump to 0% to 90%"],
    ],
  },
];

export function openShortcuts(): void {
  if (document.querySelector(".popup[open]")) return;
  openPopup(
    "Keyboard shortcuts",
    `<div class="shortcuts">${SHORTCUTS.map(
      ({ heading, keys }) => `
        <section><h3>${heading}</h3><dl>${keys
          .map(
            ([names, action]) =>
              `<div><dt>${names.map((name) => `<kbd>${name}</kbd>`).join(names[0] === "0" ? "–" : " ")}</dt><dd>${action}</dd></div>`,
          )
          .join("")}</dl></section>`,
    ).join("")}</div>`,
  );
}
