import { reloadAppAsync } from "expo";
import * as Network from "expo-network";
import { AppState } from "react-native";
import { saveSession, session } from "./session";

/** The app's own version of ../../../src/core/platform.ts, which Metro puts in its place. */

let connected = true;
const reconnections = new Set<() => void>();
void Network.getNetworkStateAsync().then(({ isConnected }) => (connected = isConnected !== false));
Network.addNetworkStateListener(({ isConnected }) => {
  const before = connected;
  connected = isConnected !== false;
  if (connected && !before) for (const listener of reconnections) listener();
});

export function onReconnect(listener: () => void): () => void {
  reconnections.add(listener);
  return () => void reconnections.delete(listener);
}

export function online(): boolean {
  return connected;
}

export function request(path: string, init: RequestInit = {}): Promise<Response> {
  const { server, cookie } = session() ?? {};
  if (!server) return Promise.reject(new Error("No server"));
  const headers = new Headers(init.headers);
  // The server only takes changes from its own site; this app belongs to it.
  if (init.method === "POST") headers.set("Origin", server);
  if (cookie) headers.set("Cookie", cookie);
  // The session is kept here and in the keychain, not in the system's cookie jar.
  return fetch(server + path, { ...init, headers, credentials: "omit" });
}

/** Start over without the session: everything in memory belonged to it. */
export function restart(): void {
  const { server = "" } = session() ?? {};
  void saveSession({ server, cookie: null }).finally(() => reloadAppAsync("Session ended"));
}

export const signedOut = restart;

/** Signs out even when the site doesn't answer: it may have moved, or be gone for good. */
export async function leave(): Promise<void> {
  const patience = new AbortController();
  const timer = setTimeout(() => patience.abort(), 3000);
  try {
    const { signal } = patience;
    const { id } = await (await request("/api/account/me", { signal })).json() as { id: string };
    await request("/api/account/logout", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ account: id }), signal,
    });
  } catch {
    // The session here goes all the same.
  }
  clearTimeout(timer);
  restart();
}

export function onReturn(refresh: () => void, signal?: AbortSignal): void {
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") refresh();
  });
  signal?.addEventListener("abort", () => subscription.remove(), { once: true });
}

let warn: (message: string) => void = () => {};
export function onSyncWarning(show: (message: string) => void): void {
  warn = show;
}
export function warnSync(message: string): void {
  warn(message);
}

/** There are no other tabs. */
export function onStorage(): void {}
