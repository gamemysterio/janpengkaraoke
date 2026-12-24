import { GROUP_COUNT } from "../db/schema";

const HOST_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
const QR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

/** Identifies one guest room's own stage (host channel + table + current QR). */
export interface GuestStageLink {
  hostId: string;
  groupNumber: number;
  qrToken: string;
}

export function buildGuestRoomPath(hostId: string, groupNumber: number, qrToken: string): string {
  const params = new URLSearchParams({ h: hostId, g: String(groupNumber), t: qrToken });
  return `/join?${params.toString()}`;
}

/** `/stage/<table>` with the host channel and token attached so it opens that room's live stage. */
export function buildGuestStagePath(hostId: string, groupNumber: number, qrToken: string): string {
  const params = new URLSearchParams({ h: hostId, g: String(groupNumber), t: qrToken });
  return `/stage/${groupNumber}?${params.toString()}`;
}

/** Any of the guest params marks a stage URL as a guest-viewer link rather than the host app. */
export function hasGuestStageParams(params: URLSearchParams): boolean {
  return params.has("h") || params.has("g") || params.has("t");
}

export function parseGuestStageLink(stageNumber: number, params: URLSearchParams): GuestStageLink | null {
  if (!Number.isInteger(stageNumber) || stageNumber < 1 || stageNumber > GROUP_COUNT) return null;
  const hostId = (params.get("h") ?? "").trim();
  const groupRaw = Number(params.get("g"));
  const qrToken = (params.get("t") ?? "").trim();
  if (!Number.isInteger(groupRaw) || groupRaw !== stageNumber) return null;
  if (!HOST_ID_PATTERN.test(hostId) || !QR_TOKEN_PATTERN.test(qrToken)) return null;
  return { hostId, groupNumber: groupRaw, qrToken };
}
