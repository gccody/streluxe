import { useSyncExternalStore } from "react";
import { subscribe } from "#web/core/store";

let version = 0;
subscribe(() => void version++);

/** Draw again whenever something the viewer has saved changes, here or on another device. */
export function useStore<T>(read: () => T): T {
  useSyncExternalStore(subscribe, () => version);
  return read();
}
