export type Language = "th" | "en";

/** Guest search mode: everything on YouTube, or karaoke/instrumental versions only. */
export type SearchMode = "normal" | "karaoke";

export type VideoLicense = "youtube" | "creativeCommon";

export type QueueStatus = "pending" | "approved" | "playing" | "completed" | "rejected";

export interface HostSettings {
  /** Block the same video again for this many minutes after it finished. 0 = only block while active. */
  dedupeMinutes: number;
  /** Reject clips longer than this. 0 = no limit. */
  maxDurationMinutes: number;
  /** Max active songs (pending + approved + playing) per group. 0 = no limit. */
  maxQueuePerGroup: number;
  /** Warn the host (and guests) when the current song has this many seconds left. 0 = off. */
  notifyBeforeEndSec: number;
  /** Accept requests without manual approval. */
  autoApproveRequests: boolean;
  /** Allow Standard YouTube License clips. When off only Creative Commons clips pass. */
  allowCopyrightedVideos: boolean;
}

/** Mirrors host_profile in SQLite (see schema.ts). */
export interface HostProfileRow {
  id: string;
  publicId: string;
  hostName: string;
  relayChannelId: string;
  settings: HostSettings;
  createdAt: string;
  updatedAt: string;
}

/** Mirrors host_groups in SQLite. Rows 1..10 are created up-front. */
export interface HostGroupRow {
  groupNumber: number;
  qrToken: string;
  currentClientId: string | null;
  currentClientName: string | null;
  isActive: boolean;
  isEnabled: boolean;
  lastConnectedAt: string | null;
  lastPlayedAt: string | null;
}

/** Mirrors music_queue in SQLite. */
export interface QueueItemRow {
  id: string;
  groupNumber: number;
  clientId: string;
  clientName: string;
  youtubeVideoId: string;
  songTitle: string;
  artistName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  license: VideoLicense;
  embeddable: boolean;
  status: QueueStatus;
  /** Manual queue position; reordering swaps these values inside a group + status. */
  order: number;
  promotedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  requestedAt: string;
}

/** Mirrors system_logs in SQLite. */
export interface SystemLogRow {
  id: number;
  logType: string;
  message: string;
  createdAt: string;
}

/** How timed lyrics are drawn on the guest phone and stage overlay. */
export type LyricsDisplayMode = "karaoke" | "lyric" | "word" | "synced";

/** Guest-controlled lyrics overlay for one stage, persisted with the host state. */
export interface StageLyricsConfig {
  enabled: boolean;
  mode: LyricsDisplayMode;
  /** Timing nudge for the song currently on stage (ms; positive = later). */
  delayMs: number;
  /** Queue item the delay belongs to; ignored once another song starts. */
  songId: string | null;
}

/** Full local-first snapshot stored in localStorage. */
export interface HostState {
  version: 1;
  profile: HostProfileRow;
  /** Shared only with the relay to prove this browser owns the channel. */
  hostSecret: string;
  groups: HostGroupRow[];
  queue: QueueItemRow[];
  logs: SystemLogRow[];
  /** Per-stage lyrics overlay settings changed from the host or guest phones. */
  stageLyricsByGroup: Record<number, StageLyricsConfig>;
}

export interface VideoInfo {
  youtubeVideoId: string;
  songTitle: string;
  artistName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  license: VideoLicense;
  embeddable: boolean;
}

export interface RequestInput {
  groupNumber: number;
  clientId: string;
  clientName: string;
  video: VideoInfo;
  /** When provided, must match the group's current QR token. */
  qrToken?: string;
}

/** A guest currently connected to the relay, as seen by the host. */
export interface PresenceGuest {
  clientId: string;
  group: number;
  clientName: string;
  connectedAt: number;
  /** QR token the guest joined with; checked against the group's current token. */
  token?: string;
}

export interface PublicGroup {
  groupNumber: number;
  isEnabled: boolean;
  online: number;
}

export interface PublicQueueItem {
  id: string;
  groupNumber: number;
  clientId: string;
  clientName: string;
  youtubeVideoId: string;
  songTitle: string;
  artistName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  status: "pending" | "approved" | "playing";
  requestedAt: string;
  startedAt: string | null;
}

export interface PublicHistoryItem {
  id: string;
  groupNumber: number;
  youtubeVideoId: string;
  songTitle: string;
  artistName: string;
  thumbnailUrl: string;
  durationSeconds: number;
  finishedAt: string | null;
}

/** Live player state reported by each stage and mirrored to guest phones. */
export interface PublicPlaybackState {
  elapsed: number;
  duration: number;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
}

/** Host -> every guest after each state change. */
export interface PublicSnapshot {
  hostName: string;
  settings: {
    autoApproveRequests: boolean;
    maxQueuePerGroup: number;
    notifyBeforeEndSec: number;
  };
  groups: PublicGroup[];
  queue: PublicQueueItem[];
  /** Unique completed songs per group, newest first, for quick re-requesting. */
  history?: PublicHistoryItem[];
  nearEndItemId: string | null;
  /** Per-table near-end marker so each of the 10 stages warns independently. */
  nearEndByGroup?: Record<number, string | null>;
  /** Transient playback position/volume, one entry per stage. */
  playbackByGroup?: Record<number, PublicPlaybackState>;
  /** Guest-controlled lyrics overlay per stage (on/off, style, timing nudge). */
  stageLyricsByGroup?: Record<number, StageLyricsConfig>;
  updatedAt: string;
}
