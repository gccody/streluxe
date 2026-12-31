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
  banner.hidden = !message;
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

export const client = "web";
// Separate tabs can both be offline. A write in one must never clear another's queue.
export function journalKeys(prefix:string) {
  return Object.keys(localStorage).filter(k=>k.startsWith("streluxe:"+prefix+":")).map(k=>k.slice("streluxe:".length));
}
export function writerID() { return crypto.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36).slice(2); }
export function deviceRead(key: string) { return localStorage.getItem("streluxe:" + key); }
export function deviceWrite(key: string, value: string | null) {
  if (value === null) localStorage.removeItem("streluxe:" + key);
  else localStorage.setItem("streluxe:" + key, value);
}
export function onReconnect(listener: () => void) {
  window.addEventListener("online", listener);
  return () => window.removeEventListener("online", listener);
}

export function deviceLanguage(): string {
  return navigator.language || "en";
}
