// Never send a cookie to a scanned URL. Only the current site's code is accepted.
export function pairingCode(input: string, site: string, scanned: boolean) {
  const prefix = site + "/#pair=";
  if (scanned && !input.startsWith(prefix)) return null;
  const code = input.startsWith(prefix) ? input.slice(prefix.length) : input.toUpperCase().replace(/[ -]/g, "");
  return /^[A-HJ-NP-Z2-9]{10}$/.test(code) ? code : null;
}
