export const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type HeaderMap = Record<string, string>;

export function baseHeaders(extra: HeaderMap = {}): Headers {
  const headers = new Headers();
  headers.set("User-Agent", BROWSER_UA);
  headers.set("Accept", "*/*");
  headers.set("Accept-Language", "en-US,en;q=0.9");
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined && value !== null && value !== "") headers.set(key, value);
  }
  return headers;
}

export function browserHeaders(dest: string, mode: string, site: string): HeaderMap {
  return {
    "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Linux"',
    "sec-fetch-dest": dest,
    "sec-fetch-mode": mode,
    "sec-fetch-site": site,
  };
}

export interface RequestOptions {
  headers?: HeaderMap | Headers;
  method?: string;
  body?: BodyInit | null;
  timeoutMs?: number;
  redirect?: "follow" | "manual" | "error";
}

function mergeHeaders(headers?: HeaderMap | Headers): Headers {
  const out = baseHeaders();
  if (headers instanceof Headers) {
    headers.forEach((value, key) => out.set(key, value));
  } else if (headers) {
    for (const [key, value] of Object.entries(headers)) out.set(key, value);
  }
  return out;
}

export async function fetchWithTimeout(
  url: string,
  options: RequestOptions = {},
): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  try {
    return await fetch(url, {
      method: options.method ?? "GET",
      headers: mergeHeaders(options.headers),
      body: options.body ?? null,
      redirect: options.redirect ?? "follow",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function getText(
  url: string,
  headers?: HeaderMap | Headers,
  options: { timeoutMs?: number; retries?: number; redirect?: "follow" | "manual" | "error" } = {},
): Promise<string> {
  const attempts = Math.max(1, options.retries ?? 2);
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let res: Response;
    try {
      res = await fetchWithTimeout(url, {
        headers,
        timeoutMs: options.timeoutMs ?? 15_000,
        redirect: options.redirect,
      });
    } catch (error) {
      // Network errors / timeouts are worth one more try.
      lastError = error;
      if (attempt < attempts) {
        await sleep(350 * attempt);
        continue;
      }
      break;
    }
    if (res.status === 429 && attempt < attempts) {
      await res.body?.cancel();
      await sleep(400 * attempt);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      const error = new Error(`GET ${url}: HTTP ${res.status}`);
      // 4xx (other than 429) will not change on retry; save subrequests.
      if (res.status < 500) throw error;
      lastError = error;
      if (attempt < attempts) {
        await sleep(350 * attempt);
        continue;
      }
      break;
    }
    return await res.text();
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function getJson<T>(
  url: string,
  headers?: HeaderMap | Headers,
  options: { timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const text = await getText(url, headers, options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`GET ${url}: not JSON`);
  }
}

export async function postJson<T>(
  url: string,
  body: unknown,
  headers?: HeaderMap | Headers,
  timeoutMs = 15_000,
): Promise<T> {
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { ...(headers instanceof Headers ? Object.fromEntries(headers) : headers), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`POST ${url}: HTTP ${res.status}: ${text.slice(0, 160)}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`POST ${url}: not JSON`);
  }
}

export async function postForm(
  url: string,
  body: string,
  headers?: HeaderMap | Headers,
  timeoutMs = 15_000,
): Promise<Response> {
  return fetchWithTimeout(url, {
    method: "POST",
    headers: {
      ...(headers instanceof Headers ? Object.fromEntries(headers) : headers),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
    timeoutMs,
  });
}

export class CookieJar {
  private cookies = new Map<string, string>();

  update(response: Response): void {
    const headers = response.headers as Headers & { getSetCookie?: () => string[] };
    const values = headers.getSetCookie ? headers.getSetCookie() : [];
    if (!values.length) {
      const single = response.headers.get("set-cookie");
      if (single) values.push(single);
    }
    for (const raw of values) {
      const first = raw.split(";", 1)[0]?.trim() ?? "";
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      const name = first.slice(0, eq).trim();
      const value = first.slice(eq + 1).trim();
      if (!value) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  header(): string {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  }

  withHeaders(extra: HeaderMap = {}): HeaderMap {
    const cookie = this.header();
    return cookie ? { ...extra, Cookie: cookie } : extra;
  }
}

export function absoluteUrl(base: string, ref: string): string {
  return new URL(ref, base).toString();
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function parseJsonSafe(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function htmlDecode(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#039;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">");
}
