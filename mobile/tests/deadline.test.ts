import { expect, test } from "bun:test";
import { ConnectionTimeout, withDeadline } from "../src/core/deadline";

test("a timeout aborts outstanding requests and ignores late results after retry", async () => {
  let finish!: (result: string) => void;
  let aborted = false;
  const results: string[] = [];
  const first = withDeadline((signal) => new Promise<string>((resolve) => {
    finish = resolve;
    signal.addEventListener("abort", () => { aborted = true; });
  }), 5).then((value) => results.push(value));
  await expect(first).rejects.toBeInstanceOf(ConnectionTimeout);
  expect(aborted).toBe(true);
  results.push(await withDeadline(async () => "new"));
  finish("old");
  await Promise.resolve();
  expect(results).toEqual(["new"]);
});

test("a failed Home request cancels sibling work and preserves the original failure", async () => {
  let cancelled = false;
  const failure = new Error("Home failed");
  const result = withDeadline(async (signal) => {
    signal.addEventListener("abort", () => { cancelled = true; });
    throw failure;
  });
  await expect(result).rejects.toBe(failure);
  expect(cancelled).toBe(true);
});

test("successful startup keeps its foreground refresh listener", async () => {
  const signal = await withDeadline(async (signal) => signal, 5);
  await Bun.sleep(15);
  expect(signal.aborted).toBe(false);
});
