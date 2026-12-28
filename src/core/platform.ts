/**
 * Everything the shared client code needs from the device it runs on. The mobile app
 * replaces this file with its own (see mobile/metro.config.js); keep the two alike.
 */

export function request(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(path, init);
}

export function online(): boolean {
  return navigator.onLine;
}

/** The session ended, or belongs to someone else now: start over. */
export function restart(): void {
  location.reload();
}

/** The viewer came back after being away, so another device may have made changes. */
export function onReturn(refresh: () => void, signal?: AbortSignal): void {
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  }, { signal });
  window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  }, { signal });
}

export function warnSync(message: string): void {
  const banner = document.getElementById("sync-warning")!;
  banner.hidden = false;
  banner.textContent = message;
}

/** Changes made in another tab. */
export function onStorage(changed: (key: string | null) => void): void {
  if (typeof window === "undefined") return;
  window.addEventListener("storage", event => changed(event.key));
}

export function signedOut(): void {
  location.replace("/");
}
