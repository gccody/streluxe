import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

// Browser APIs for focus, transitions and media need the element synchronously.
const roots = new WeakMap<Element, Root>();
export function renderInto(element: Element, children: ReactNode) {
  let root = roots.get(element);
  if (!root) {
    root = createRoot(element);
    roots.set(element, root);
  }
  flushSync(() => root.render(children));
}
export function dispose(element: Element) {
  roots.get(element)?.unmount();
  roots.delete(element);
}
