export interface GuestSongMeta {
  videoId: string;
  title: string;
  artist: string;
  durationSeconds: number;
}

export interface GuestLyricsTarget {
  title: string;
  artist: string;
  durationSeconds: number;
  elapsed: number;
  isPlaying: boolean;
}

export interface GuestFloatingReaction {
  id: string;
  emoji: string;
  clientName: string;
}
