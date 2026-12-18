/** Public base used inside QR links. Set VITE_PUBLIC_URL for builds behind a proxy or Capacitor. */
export function getPublicBaseUrl(): string {
  const configured = import.meta.env.VITE_PUBLIC_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  return window.location.origin;
}

export function buildJoinUrl(publicId: string, groupNumber: number, qrToken?: string): string {
  try {
    const url = new URL("/join", `${getPublicBaseUrl()}/`);
    url.searchParams.set("h", publicId);
    url.searchParams.set("g", String(groupNumber));
    if (qrToken) url.searchParams.set("t", qrToken);
    return url.toString();
  } catch {
    const fallback = new URL("/join", window.location.origin);
    fallback.searchParams.set("h", publicId);
    fallback.searchParams.set("g", String(groupNumber));
    if (qrToken) fallback.searchParams.set("t", qrToken);
    return fallback.toString();
  }
}

export function isLoopbackHost(): boolean {
  if (import.meta.env.VITE_PUBLIC_URL?.trim()) return false;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}
