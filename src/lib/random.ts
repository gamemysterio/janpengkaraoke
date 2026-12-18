const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** URL-safe random token that also works outside secure contexts (LAN http). */
export function randomToken(length = 12, alphabet: string = ALPHABET): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

export function randomId(prefix: string): string {
  return `${prefix}_${randomToken(18)}`;
}

export function isoNow(now: number = Date.now()): string {
  return new Date(now).toISOString();
}
