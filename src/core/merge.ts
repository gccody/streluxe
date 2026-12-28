// Apply just the changes made since the last acknowledged snapshot.
export function mergeField(field: string, base: string, local: string, remote: string): string {
  if (remote === base || remote === local) return local;
  if (local === base) return remote;
  const [before, ours, theirs] = [base, local, remote].map((s) => JSON.parse(s));
  const name = field.split(":").pop();
  if (["profiles", "my-list", "searches"].includes(name!)) {
    const key = (v: any) => (typeof v === "string" ? v : (v.mediaType ?? "") + ":" + v.id);
    const index = (a: any[]) => Object.fromEntries((a ?? []).map((v) => [key(v), v]));
    const merged = patch(index(before), index(ours), index(theirs));
    const order = [...new Set([...(ours ?? []), ...(theirs ?? [])].map(key))];
    const list = order.filter((k) => Object.hasOwn(merged, k)).map((k) => merged[k]);
    return JSON.stringify(name === "searches" ? list.slice(0, 8) : list);
  }
  if (name === "library") {
    const result = patch(before ?? {}, ours ?? {}, theirs ?? {});
    for (const id of Object.keys(result))
      if (ours?.[id] && theirs?.[id]) {
        const list = patch(before?.[id] ?? {}, ours[id], theirs[id]);
        list.items = JSON.parse(
          mergeField(
            "my-list",
            JSON.stringify(before?.[id]?.items ?? []),
            JSON.stringify(ours[id].items),
            JSON.stringify(theirs[id].items),
          ),
        );
        result[id] = list;
      }
    return JSON.stringify(result);
  }
  return JSON.stringify(patch(before ?? {}, ours ?? {}, theirs ?? {}, name === "progress"));
}

function patch(
  before: Record<string, any>,
  ours: Record<string, any>,
  theirs: Record<string, any>,
  progress = false,
) {
  const result = { ...theirs };
  for (const k of new Set([...Object.keys(before), ...Object.keys(ours)])) {
    if (JSON.stringify(before[k]) === JSON.stringify(ours[k])) continue;
    if (!Object.hasOwn(ours, k)) delete result[k];
    else if (progress && theirs[k]) {
      const newer = ours[k].updatedAt >= theirs[k].updatedAt;
      const [first, last] = newer ? [theirs[k], ours[k]] : [ours[k], theirs[k]];
      // The last title update determines which episode to open. Each playhead
      // can have changed independently, including rewinds from another device.
      const original = before[k]?.parts ?? {};
      const parts = patch(original, last.parts ?? {}, first.parts ?? {});
      for (const id of Object.keys(parts)) {
        const a = first.parts?.[id], b = last.parts?.[id];
        if (!a || !b || JSON.stringify(a) === JSON.stringify(original[id])) continue;
        if ((a.updatedAt ?? first.updatedAt) > (b.updatedAt ?? last.updatedAt)) parts[id] = a;
      }
      result[k] = { ...last, parts };
    } else Object.defineProperty(result, k, { value: ours[k], enumerable: true, configurable: true });
  }
  return result;
}
