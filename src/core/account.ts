export interface Account { id: string; name: string }
export let viewer: Account | null = null;

export class AccountError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function accountRequest<T>(action: string, data?: Record<string, unknown>): Promise<T> {
  const result = await fetch("/api/account/" + action, data ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, account: viewer?.id }),
    keepalive: action === "data" && JSON.stringify(data).length < 15000,
  } : {});
  const body = await result.json();
  if (!result.ok) {
    if (result.status === 401 && viewer) location.reload();
    throw new AccountError(body.error, result.status);
  }
  return body;
}

interface Row { field: string; value: string; revision: number }
const rows = new Map<string, Row>();
const pending = new Map<string, Promise<void>>();
export function savedValue(field: string) {
  return rows.get(field)?.value ?? "null";
}

export async function connect(account: Account, changed: (fields: string[]) => void) {
  viewer = account;
  async function refresh() {
    const data = await accountRequest<{ id: string; rows: Row[] }>("data");
    if (data.id !== account.id) return location.reload();
    const updated: string[] = [];
    for (const row of data.rows) {
      if (pending.has(row.field) || (rows.get(row.field)?.revision ?? 0) >= row.revision) continue;
      rows.set(row.field, row);
      updated.push(row.field);
    }
    if (updated.length) changed(updated);
  }
  await refresh();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh().catch(() => syncError());
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) location.reload();
  });
}

function syncError(error?: unknown) {
  const banner = document.getElementById("sync-warning")!;
  banner.hidden = false;
  banner.textContent = error instanceof AccountError ? error.message : "Sync failed. Check your connection and reload.";
}

// Serialize changes to each field independently. Never overwrite a newer copy from another device.
export function persist(field: string, value: unknown) {
  const encoded = JSON.stringify(value);
  const row = { field, value: encoded, revision: rows.get(field)?.revision ?? 0 };
  rows.set(field, row);
  async function write() {
    if (rows.get(field) !== row) return;
    const result = await accountRequest<{ revision: number }>("data", { field, value, revision: row.revision });
    rows.get(field)!.revision = result.revision;
  }
  const previous = pending.get(field);
  const task = (previous ? previous.then(write) : write()).catch(syncError).finally(() => {
    if (pending.get(field) === task) pending.delete(field);
  });
  pending.set(field, task);
}

export async function signOut() {
  await Promise.all(pending.values());
  try {
    await accountRequest("logout", {});
    sessionChanged();
    location.replace("/");
  } catch { syncError(new AccountError("Couldn’t sign out. Try again.", 0)); }
}

export function sessionChanged() {
  try { localStorage.setItem("streluxe:session", crypto.randomUUID()); } catch { /* storage blocked */ }
}
