import * as SecureStore from "expo-secure-store";

/** Which site this app belongs to, and the session it holds there. */
export interface Session {
  /** The site's origin, like "https://streluxe.example". */
  server: string;
  /** The session cookie, "name=value". */
  cookie: string | null;
  offlineAccount?:string;
}

const KEY = "session";
let current: Session | null = null;

export async function restoreSession(): Promise<Session | null> {
  try {
    const saved = JSON.parse((await SecureStore.getItemAsync(KEY)) ?? "null") as Session | null;
    if (saved?.server && !current) current = saved;
  } catch {
    // Unreadable, for example after a restore to another phone: sign in again.
  }
  return current;
}

export const session = (): Session | null => current;

const listeners = new Set<() => void>();
export function onSessionChange(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function saveSession(next: Session): Promise<void> {
  for (const listener of listeners) listener();
  current = next;
  await SecureStore.setItemAsync(KEY, JSON.stringify(next), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
}
