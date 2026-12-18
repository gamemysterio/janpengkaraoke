import type { PresenceGuest, PublicSnapshot, VideoInfo } from "../db/types";

/* ------------------------------------------------------------------ */
/* Shared message shapes for the WebSocket relay (src + server)        */
/* ------------------------------------------------------------------ */

export type GuestToHostMessage = {
  kind: "REQUEST";
  video: VideoInfo;
};

export type HostToGuestMessage =
  | { kind: "STATE"; state: PublicSnapshot }
  | {
      kind: "NOTICE";
      code: "REQUEST_ACCEPTED" | "REQUEST_PENDING" | "REQUEST_REJECTED";
      title?: string;
      reason?: string;
      params?: Record<string, string | number>;
    };

export type ClientHello =
  | { type: "HOST_HELLO"; channel: string; secret: string; hostName?: string }
  | {
      type: "GUEST_HELLO";
      channel: string;
      group: number;
      clientId: string;
      clientName: string;
      token?: string;
    };

export type ClientMessage =
  | ClientHello
  | { type: "TO_HOST"; data: GuestToHostMessage }
  | { type: "TO_GUEST"; to: string; data: HostToGuestMessage }
  | { type: "BROADCAST"; data: HostToGuestMessage };

export type ServerMessage =
  | { type: "WELCOME"; role: "host" | "guest"; channel: string }
  | { type: "ERROR"; code: string; message?: string }
  | { type: "PRESENCE"; guests: PresenceGuest[] }
  | { type: "HOST_STATUS"; online: boolean; hostName?: string }
  | { type: "GUEST_MSG"; from: PresenceGuest; data: GuestToHostMessage }
  | { type: "FROM_HOST"; data: HostToGuestMessage };

export const CHANNEL_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
export const GUEST_GROUP_LIMIT = 100;
export const MAX_GUESTS_PER_CHANNEL = 300;
