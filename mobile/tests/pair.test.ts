import { expect, test } from "bun:test";
import { pairingCode } from "../src/core/pair";

test("only accept a QR from the signed-in origin or an explicitly typed code", () => {
  const site = "https://watch.example";
  const code = "H2Y7KM5ART";
  expect(pairingCode(site + "/#pair=" + code, site, true)).toBe(code);
  expect(pairingCode("h2y7k m5art", site, false)).toBe(code);
  for (const text of [code, site + ".test/#pair=" + code, site + "/#pair=" + code + "&x", site + "/#invite=" + code])
    expect(pairingCode(text, site, true)).toBeNull();
});
