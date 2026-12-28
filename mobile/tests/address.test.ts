import { expect, test } from "bun:test";
import { cookieFrom, invitationFrom, playerCookie, serverFrom } from "../src/core/address";

const secret = "a".repeat(43);

test("site addresses", () => {
  expect(serverFrom(" Streluxe.Example/settings ")).toBe("https://streluxe.example");
  // Never without encryption, except on this machine.
  expect(serverFrom("http://streluxe.example")).toBe("https://streluxe.example");
  expect(serverFrom("localhost:8787")).toBe("http://localhost:8787");
  for (const wrong of ["", "streluxe", "a b.com", "https://user@evil.example", "https://"]) expect(serverFrom(wrong)).toBeNull();
});

test("invitation links", () => {
  expect(invitationFrom(`https://streluxe.example/#invite=${secret}`)).toEqual({ server: "https://streluxe.example", secret });
  expect(invitationFrom(`https://streluxe.example/#invite=short`)).toBeNull();
  expect(invitationFrom(secret)).toBeNull();
});

test("session cookies", () => {
  expect(cookieFrom(`__Host-session=${secret}; Path=/; HttpOnly`)).toBe(`__Host-session=${secret}`);
  expect(cookieFrom(`other=1; Path=/, local_session=${secret}; Path=/`)).toBe(`local_session=${secret}`);
  expect(cookieFrom("__Host-session=; Max-Age=0")).toBeNull();
  expect(cookieFrom(null)).toBeNull();
});

test("the player only gets the session for its own site", () => {
  const cookie = `__Host-session=${secret}`;
  expect(playerCookie("https://a.example/api/stream/1", "https://a.example", cookie)).toEqual({ name: "__Host-session", value: secret, host: "a.example", secure: true });
  expect(playerCookie("https://a.example.evil/1", "https://a.example", cookie)).toBeNull();
  expect(playerCookie("https://cdn.example/1", "https://a.example", cookie)).toBeNull();
});
