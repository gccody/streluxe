import type { ReactNode } from "react";
import { renderInto, dispose } from "../components/render";
export function modal(className: string, label: string, children: ReactNode) {
  const dialog = document.createElement("dialog");
  dialog.className = className;
  dialog.setAttribute("aria-label", label);
  document.body.append(dialog);
  renderInto(dialog, children);
  closeOnPress(dialog);
  dialog.addEventListener(
    "close",
    () => {
      dispose(dialog);
      dialog.remove();
    },
    { once: true },
  );
  dialog.showModal();
  dialog.querySelector<HTMLInputElement>("input[name=name]")?.focus();
  return dialog;
}
/** Close a native dialog with its buttons, or by pressing beside it. */
function closeOnPress(dialog: HTMLDialogElement): void {
  const beside = ({ target, clientX: x, clientY: y }: MouseEvent): boolean => {
    const box = dialog.getBoundingClientRect();
    return target === dialog && (x < box.left || x > box.right || y < box.top || y > box.bottom);
  };
  // Selecting text and letting go outside also ends in a click there.
  let pressed = false;
  dialog.addEventListener("pointerdown", (event) => {
    pressed = beside(event);
  });
  dialog.addEventListener("click", (event) => {
    const button = (event.target as Element).closest("[data-close]");
    if (button || (pressed && beside(event))) dialog.close();
  });
}
