import { audioCodes } from "../shared/languages";

// Read only the EBML headers and Tracks in a bounded prefix. Never search
// codec data, subtitles or the file title for audio language strings.
function* elements(data: Uint8Array): Generator<[number, Uint8Array]> {
  let pos = 0;
  function vint(id: boolean): number {
    const first = data[pos++];
    const length = Math.clz32(first) - 23;
    if (length > (id ? 4 : 8) || pos + length - 1 > data.length) throw new Error("Invalid EBML header");
    let value = id ? first : first & (255 >> length);
    for (let i = 1; i < length; i++) value = value * 256 + data[pos++];
    return value;
  }
  while (pos < data.length) {
    const id = vint(true);
    const size = vint(false);
    // Only the enclosing Segment is expected to exceed the prefix.
    if (size > data.length - pos && id !== 0x18538067) return;
    yield [id, data.subarray(pos, pos + size)];
    pos += size;
  }
}

function uint(bytes?: Uint8Array): number {
  if (!bytes || bytes.length > 4) return 0;
  return bytes.reduce((value, byte) => value * 256 + byte, 0);
}

export function englishUhdTracks(prefix: ArrayBuffer) {
  const root = elements(new Uint8Array(prefix));
  if (root.next().value?.[0] !== 0x1a45dfa3) throw new Error("Missing EBML header");
  const segment = root.next().value;
  if (segment?.[0] !== 0x18538067) throw new Error("Missing MKV segment");
  const text = new TextDecoder();
  for (const [id, data] of elements(segment[1])) {
    if (id !== 0x1654ae6b) continue; // Tracks
    let width = 0, height = 0;
    const languages: string[] = [];
    for (const [entry, bytes] of elements(data)) {
      if (entry !== 0xae) continue; // TrackEntry
      const fields = new Map(elements(bytes));
      const type = uint(fields.get(0x83));
      const codec = text.decode(fields.get(0x86));
      const video = fields.get(0xe0);
      if (type === 1 && video && codec === "V_MPEGH/ISO/HEVC") {
        const dimensions = new Map(elements(video));
        width = uint(dimensions.get(0xb0));
        height = uint(dimensions.get(0xba));
      } else if (type === 2 && codec.startsWith("A_")) {
        // LanguageBCP47 takes precedence over the legacy language code.
        const language = text.decode(fields.get(0x22b59d) ?? fields.get(0x22b59c));
        languages.push(language);
      }
    }
    const audioLanguages = audioCodes(languages);
    if (audioLanguages.includes("en") && width >= 3840 && height >= 1440) return { width, height, audioLanguages };
    break;
  }
  throw new Error("Missing UHD HEVC video or English audio");
}
