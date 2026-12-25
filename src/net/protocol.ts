import type { LyricsDisplayMode, PresenceGuest, PublicSnapshot, VideoInfo } from "../db/types";

/* ------------------------------------------------------------------ */
/* Shared message shapes for the WebSocket relay (src + server)        */
/* ------------------------------------------------------------------ */

export type GuestStageAction = "toggle" | "next" | "previous" | "volume";

/** Waiting-queue edits a guest phone may ask the host to apply. */
export type GuestQueueAction = "remove" | "up" | "down";

export const GUEST_REACTIONS = ["👏", "🔥", "🎉", "❤️", "😂", "🎆", "🕺", "💯"] as const;

export type GuestReaction = (typeof GUEST_REACTIONS)[number];

export function isGuestReaction(value: unknown): value is GuestReaction {
  return typeof value === "string" && (GUEST_REACTIONS as readonly string[]).includes(value);
}

export type GuestToHostMessage =
  | {
      kind: "REQUEST";
      video: VideoInfo;
    }
  | {
      kind: "CONTROL";
      action: GuestStageAction;
      /** 0-100 for the volume action. */
      value?: number;
    }
  | {
      kind: "REACTION";
      emoji: string;
    }
  /** Edit this table's waiting queue: remove, or move a pending/approved song up/down. */
  | {
      kind: "QUEUE";
      action: GuestQueueAction;
      itemId: string;
    }
  /** Ask the host for a fresh snapshot (on entry, reconnect and periodic refresh). */
  | {
      kind: "SYNC";
    }
  /** Guest phone controls the stage's lyrics overlay on/off, style and timing nudge. */
  | {
      kind: "LYRICS";
      enabled: boolean;
      mode: LyricsDisplayMode;
      delayMs?: number;
      songId?: string | null;
    };

export type HostToGuestMessage =
  | { kind: "STATE"; state: PublicSnapshot }
  | {
      kind: "NOTICE";
      code: "REQUEST_ACCEPTED" | "REQUEST_PENDING" | "REQUEST_REJECTED" | "QUEUE_REJECTED";
      title?: string;
      reason?: string;
      params?: Record<string, string | number>;
    }
  | {
      kind: "REACTION";
      emoji: string;
      clientName: string;
      groupNumber?: number;
      id: string;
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

export interface RelayStats {
  channels: number;
  hosts: number;
  guests: number;
  uptimeSec: number;
  messagesIn: number;
  messagesOut: number;
  rateLimited: number;
}

export type ClientMessage =
  | ClientHello
  | { type: "TO_HOST"; data: GuestToHostMessage }
  | { type: "TO_GUEST"; to: string; data: HostToGuestMessage }
  | { type: "BROADCAST"; data: HostToGuestMessage }
  | { type: "PING"; t?: number }
  | { type: "PONG"; t?: number }
  | { type: "RELAY_STATS" };

export type ServerMessage =
  | { type: "WELCOME"; role: "host" | "guest"; channel: string }
  | { type: "ERROR"; code: string; message?: string }
  | { type: "PRESENCE"; guests: PresenceGuest[] }
  | { type: "HOST_STATUS"; online: boolean; hostName?: string }
  | { type: "GUEST_MSG"; from: PresenceGuest; data: GuestToHostMessage }
  | { type: "FROM_HOST"; data: HostToGuestMessage }
  | { type: "PONG"; t: number | null; serverTime: number }
  | {
      type: "RELAY_STATS";
      stats: {
        channel: { guests: number; hostOnline: boolean } | null;
        relay: RelayStats;
      };
    };

export const CHANNEL_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;
export const GUEST_GROUP_LIMIT = 100;
export const MAX_GUESTS_PER_CHANNEL = 300;
