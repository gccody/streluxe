import { reloadAppAsync } from "expo";
import * as Network from "expo-network";
import { AppState, Platform, Settings } from "react-native";
import { saveSession, session } from "./session";
import { File, Paths } from "expo-file-system";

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

export const client = Platform.OS;
export function journalKeys(prefix:string) { return [prefix+":app"]; }
export function writerID() { return "app"; }
function storage(key: string) {
  return new File(Paths.document, encodeURIComponent(session()?.server + "-" + key) + ".json");
}
export function deviceRead(key: string) {
  const file = storage(key);
  return file.exists ? file.textSync() : null;
}
export function deviceWrite(key: string, value: string | null) {
  const file = storage(key);
  if (value === null) { if (file.exists) file.delete(); }
  else file.write(value);
}

export function deviceLanguage(): string {
  // The first preferred language can differ from the locale used to format dates.
  if (Platform.OS === "ios") {
    const languages = Settings.get("AppleLanguages");
    if (Array.isArray(languages) && typeof languages[0] === "string" && languages[0]) return languages[0];
  }
  return Intl.DateTimeFormat().resolvedOptions().locale;
}
