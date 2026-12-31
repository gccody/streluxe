/** ISO 639 codes, two letters and three, to English names. */
export const languageNames: Record<string, string> = {
  af: "Afrikaans", afr: "Afrikaans",
  sq: "Albanian", sqi: "Albanian", alb: "Albanian",
  am: "Amharic", amh: "Amharic",
  ar: "Arabic", ara: "Arabic",
  hy: "Armenian", hye: "Armenian", arm: "Armenian",
  az: "Azerbaijani", aze: "Azerbaijani",
  eu: "Basque", eus: "Basque", baq: "Basque",
  be: "Belarusian", bel: "Belarusian",
  bn: "Bengali", ben: "Bengali",
  bs: "Bosnian", bos: "Bosnian",
  bg: "Bulgarian", bul: "Bulgarian",
  my: "Burmese", mya: "Burmese", bur: "Burmese",
  ca: "Catalan", cat: "Catalan",
  zh: "Chinese", zho: "Chinese", chi: "Chinese",
  yue: "Cantonese",
  hr: "Croatian", hrv: "Croatian",
  cs: "Czech", ces: "Czech", cze: "Czech",
  da: "Danish", dan: "Danish",
  nl: "Dutch", nld: "Dutch", dut: "Dutch",
  en: "English", eng: "English",
  et: "Estonian", est: "Estonian",
  fil: "Filipino",
  tl: "Tagalog", tgl: "Tagalog",
  fi: "Finnish", fin: "Finnish",
  fr: "French", fra: "French", fre: "French",
  gl: "Galician", glg: "Galician",
  ka: "Georgian", kat: "Georgian", geo: "Georgian",
  de: "German", deu: "German", ger: "German",
  el: "Greek", ell: "Greek", gre: "Greek",
  gu: "Gujarati", guj: "Gujarati",
  he: "Hebrew", heb: "Hebrew", iw: "Hebrew",
  hi: "Hindi", hin: "Hindi",
  hu: "Hungarian", hun: "Hungarian",
  is: "Icelandic", isl: "Icelandic", ice: "Icelandic",
  id: "Indonesian", ind: "Indonesian",
  ga: "Irish", gle: "Irish",
  it: "Italian", ita: "Italian",
  ja: "Japanese", jpn: "Japanese",
  kn: "Kannada", kan: "Kannada",
  kk: "Kazakh", kaz: "Kazakh",
  km: "Khmer", khm: "Khmer",
  ko: "Korean", kor: "Korean",
  lo: "Lao", lao: "Lao",
  la: "Latin", lat: "Latin",
  lv: "Latvian", lav: "Latvian",
  lt: "Lithuanian", lit: "Lithuanian",
  mk: "Macedonian", mkd: "Macedonian", mac: "Macedonian",
  ms: "Malay", msa: "Malay", may: "Malay",
  ml: "Malayalam", mal: "Malayalam",
  mr: "Marathi", mar: "Marathi",
  mn: "Mongolian", mon: "Mongolian",
  ne: "Nepali", nep: "Nepali",
  no: "Norwegian", nor: "Norwegian",
  nb: "Norwegian Bokmål", nob: "Norwegian Bokmål",
  nn: "Norwegian Nynorsk", nno: "Norwegian Nynorsk",
  fa: "Persian", fas: "Persian", per: "Persian",
  pl: "Polish", pol: "Polish",
  pt: "Portuguese", por: "Portuguese",
  pa: "Punjabi", pan: "Punjabi",
  ro: "Romanian", ron: "Romanian", rum: "Romanian",
  ru: "Russian", rus: "Russian",
  sr: "Serbian", srp: "Serbian",
  si: "Sinhala", sin: "Sinhala",
  sk: "Slovak", slk: "Slovak", slo: "Slovak",
  sl: "Slovenian", slv: "Slovenian",
  so: "Somali", som: "Somali",
  es: "Spanish", spa: "Spanish",
  sw: "Swahili", swa: "Swahili",
  sv: "Swedish", swe: "Swedish",
  ta: "Tamil", tam: "Tamil",
  te: "Telugu", tel: "Telugu",
  th: "Thai", tha: "Thai",
  tr: "Turkish", tur: "Turkish",
  uk: "Ukrainian", ukr: "Ukrainian",
  ur: "Urdu", urd: "Urdu",
  uz: "Uzbek", uzb: "Uzbek",
  vi: "Vietnamese", vie: "Vietnamese",
  cy: "Welsh", cym: "Welsh", wel: "Welsh",
  zu: "Zulu", zul: "Zulu",
};

const codes = new Map<string, string>();
export const bibliographic = new Map<string, string>();
for (const [code, name] of Object.entries(languageNames)) {
  const key = name.toLowerCase();
  const base = codes.get(key) ?? code;
  codes.set(key, base);
  codes.set(code, base);
  if (code.length === 3) bibliographic.set(base, code);
}
for (const [name, code] of Object.entries({
  español: "es", espanol: "es", castellano: "es", latino: "es", português: "pt",
  deutsch: "de", français: "fr", italiano: "it", türkçe: "tr", 日本語: "ja",
  русский: "ru", العربية: "ar", 中文: "zh", pob: "pt", spl: "es",
})) codes.set(name, code);

/** Use the base language across device locales, ISO 639 codes and provider labels. */
export function languageCode(value?: string | null): string {
  if (typeof value !== "string") return "";
  const name = value.trim().toLowerCase().replace(/\s*\([^)]*\)$/, "");
  return codes.get(name) ?? codes.get(name.split(/[-_]/)[0]!) ?? "";
}

export function audioCodes(values: (string | undefined)[]): string[] {
  return [...new Set(values.map(languageCode).filter(Boolean))];
}

interface Offer {
  label: string;
  audioLanguages?: string[];
}

/** Older cached offers and list sources may only identify audio in the label. */
export function offerLanguages(offer: Offer): string[] {
  if (offer.audioLanguages?.length) return audioCodes(offer.audioLanguages);
  const suffix = offer.label.split(" · ").pop()!.replace(/ audio(?: available)?$/i, "");
  if (suffix === offer.label && /^[a-z]{2,3}$/i.test(suffix)) return [];
  return audioCodes(suffix.split(/\s*[/,+]\s*/));
}

export function sourceLabel(offer: Offer): string {
  const named = offerLanguages({ label: offer.label });
  const other = offerLanguages(offer).filter(code => !named.includes(code));
  return [offer.label, other.map(code => languageNames[code]).join(" / ")].filter(Boolean).join(" · ");
}

export function orderByAudio<T extends Offer>(streams: T[], preferred: string): T[] {
  function rank(offer: T) {
    const audio = offerLanguages(offer);
    if (preferred && audio.includes(preferred)) return -1;
    return !audio.length || audio[0] === "en" ? 0 : 1;
  }
  return streams.map(stream => ({ stream, rank: rank(stream) }))
    .sort((a, b) => a.rank - b.rank).map(({ stream }) => stream);
}
