import { mergeField } from "./merge";
import { deviceRead, deviceWrite, onReconnect, writerID, journalKeys } from "./platform";
import { onReturn, request, restart, signedOut, warnSync } from "./platform";

export interface Account {
  id: string;
  name: string;
  kids?: string | null;
  adult?: number;
}
export async function unlock(profile: string, pin: string) {
  if (!viewer?.kids) return;
  await accountRequest("profile", { profile, pin });
  viewer.adult = Number(viewer.kids !== profile);
  if (viewer.adult) await syncNow();
}
export let viewer: Account | null = null;

export class AccountError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function accountRequest<T>(
  action: string,
  data?: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<T> {
  const result = await request(
    "/api/account/" + action,
    data
      ? {
          signal,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...data, account: viewer?.id }),
          keepalive: action === "data" && JSON.stringify(data).length < 15000,
        }
      : { signal },
  );
  const body = await result.json();
  if (!result.ok) {
    if (result.status === 401 && viewer) restart();
    throw new AccountError(body.error, result.status);
  }
  return body;
}

interface Row {
  field: string;
  value: string;
  revision: number;
}
const rows = new Map<string, Row>();
const pending = new Map<string, Promise<void>>();
export function savedValue(field: string) {
  return rows.get(field)?.value ?? "null";
}

interface Change extends Row {
  base: string;
}
const dirty = new Map<string, Change>();
let refreshAccount: () => Promise<void>;
let retry: ReturnType<typeof setTimeout> | undefined;
let delay = 1500;
let journal = "";

function checkpoint() {
  try {
    deviceWrite(journal, dirty.size ? JSON.stringify([...dirty.values()]) : null);
    return true;
  } catch {
    warnSync("Device storage unavailable. Keep this screen open until changes sync.");
  }
}

function accept(remote: Row) {
  const edit = dirty.get(remote.field);
  if (edit) {
    edit.value = mergeField(remote.field, edit.base, edit.value, remote.value);
    edit.base = remote.value;
    edit.revision = remote.revision;
    rows.set(remote.field, edit);
  } else rows.set(remote.field, remote);
}

export async function connect(account: Account, listener: (fields: string[]) => void, signal?: AbortSignal) {
  viewer = account;
  const refresh = async () => {
    const data = await accountRequest<{ id: string; rows: Row[] }>("data", undefined, signal);
    if (signal?.aborted) return;
    if (data.id !== account.id) return restart();
    const updated: string[] = [];
    for (const row of data.rows) {
      if (pending.has(row.field) || (rows.get(row.field)?.revision ?? 0) >= row.revision) continue;
      accept(row);
      updated.push(row.field);
    }
    if (updated.length) listener(updated);
  };
  await refresh();
  if (signal?.aborted) return;
  refreshAccount = refresh;
  const prefix = "outbox-" + account.id;
  journal = prefix + ":" + writerID();
  try {
    const copies = journalKeys(prefix).map((key) => ({ key, raw: deviceRead(key) }));
    for (const { raw } of copies) {
      const saved: Change[] = JSON.parse(raw ?? "[]");
      for (const edit of saved) {
        const previous = dirty.get(edit.field);
        if (previous) {
          previous.value = mergeField(edit.field, edit.base, edit.value, previous.value);
        } else {
          dirty.set(edit.field, edit);
          accept(rows.get(edit.field) ?? { field: edit.field, revision: 0, value: "null" });
        }
      }
    }
    if (dirty.size) {
      listener([...dirty.keys()]);
      if (checkpoint())
        for (const { key, raw } of copies) {
          if (key !== journal && deviceRead(key) === raw) deviceWrite(key, null);
        }
    }
  } catch {
    warnSync("Couldn’t restore unsent changes.");
  }
  const resume = () =>
    void refresh()
      .then(flush)
      .catch(() => warnSync("Couldn’t refresh account data."));
  onReturn(resume, signal);
  const off = onReconnect(resume);
  signal?.addEventListener("abort", off, { once: true });
  flush();
}

export async function syncNow() {
  if (refreshAccount) await refreshAccount();
  await flush();
}

async function flush() {
  for (const field of dirty.keys()) send(field);
  await Promise.all(pending.values());
}

function send(field: string) {
  if (pending.has(field)) return;
  async function write() {
    while (dirty.has(field)) {
      const edit = dirty.get(field)!;
      const { value, revision } = edit;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      try {
        const result = await accountRequest<{ revision: number }>(
          "data",
          { field, value: JSON.parse(value), revision },
          controller.signal,
        );
        edit.revision = result.revision;
        edit.base = value;
        if (edit.value === value) dirty.delete(field);
        checkpoint();
      } finally {
        clearTimeout(timer);
      }
    }
    if (!dirty.size) {
      clearTimeout(retry);
      retry = undefined;
      delay = 1500;
      warnSync("");
    }
  }
  const task = write()
    .catch((error) => {
      warnSync(
        error instanceof AccountError && error.status !== 409
          ? error.message
          : "Changes pending. Retrying automatically…",
      );
      if (error instanceof AccountError && [400, 401, 403, 413].includes(error.status)) return;
      if (!retry) {
        retry = setTimeout(() => {
          retry = undefined;
          void refreshAccount()
            .catch(() => {})
            .then(flush);
        }, delay);
        delay = Math.min(60000, delay * 2);
      }
    })
    .finally(() => pending.delete(field));
  pending.set(field, task);
}

export function persist(field: string, value: unknown) {
  const old = rows.get(field);
  const edit = dirty.get(field) ?? { field, base: old?.value ?? "null", revision: old?.revision ?? 0, value: "" };
  edit.value = JSON.stringify(value);
  dirty.set(field, edit);
  rows.set(field, edit);
  checkpoint();
  send(field);
}

export async function signOut() {
  await flush();
  if (dirty.size) return warnSync("Changes pending. Reconnect before signing out.");
  try {
    await accountRequest("logout", {});
    sessionChanged();
    signedOut();
  } catch {
    warnSync("Couldn’t sign out. Try again.");
  }
}

export function sessionChanged() {
  try {
    localStorage.setItem("streluxe:session", crypto.randomUUID());
  } catch {
    /* storage blocked */
  }
}
