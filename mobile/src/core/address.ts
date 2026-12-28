import type { PlayerCookie } from "streluxe-player";

/** Reading what people type or paste on the sign-in screen. */

const LOCAL = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/;

/** The origin of a site someone typed: "streluxe.example" is enough. Null when it can't be one. */
export function serverFrom(text: string): string | null {
  const clean = text.trim();
  if (!clean || /\s/.test(clean)) return null;
  const bare = clean.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0]!;
  const host = bare.replace(/:\d+$/, "").toLowerCase();
  if (!host || !/^[a-z0-9.-]+$/.test(host) || bare.includes("@")) return null;
  const local = LOCAL.test(host);
  if (!local && !host.includes(".")) return null;
  // The session must never cross the network in the open.
  return `${local ? "http" : "https"}://${bare.toLowerCase()}`;
}

/** The site and secret in an invitation link. */
export function invitationFrom(text: string): { server: string; secret: string } | null {
  const match = /^(https?:\/\/[^/#?]+)\/?[^#]*#(?:.*&)?invite=([\w-]{43})(?:&|$)/.exec(text.trim());
  const server = match && serverFrom(match[1]!);
  return server ? { server, secret: match![2]! } : null;
}

/** The session cookie from a Set-Cookie header, as "name=value". */
export function cookieFrom(header: string | null): string | null {
  return /(?:^|[,;\s])((?:__Host-session|local_session)=[\w-]{43})(?=;|,|\s|$)/.exec(header ?? "")?.[1] ?? null;
}

/** The same cookie for the player: tied to the site's host, so others never see it. */
export function playerCookie(uri: string, server: string, cookie: string | null): PlayerCookie | null {
  const host = /^https?:\/\/([^/:?#]+)/i;
  const own = host.exec(server)?.[1]?.toLowerCase();
  if (!cookie || !own || !uri.startsWith(server + "/")) return null;
  const [name = "", value = ""] = cookie.split("=");
  return { name, value, host: own, secure: server.startsWith("https:") };
}
