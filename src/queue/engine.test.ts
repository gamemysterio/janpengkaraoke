import { describe, expect, it } from "vitest";
import {
  autoStartIdleStages,
  advanceQueue,
  applyPresence,
  approveItem,
  approvedItems,
  buildPublicSnapshot,
  createInitialState,
  editQueueItem,
  historyItems,
  moveQueueItem,
  normalizeSettings,
  pendingItems,
  playItem,
  playNextApproved,
  playingItem,
  rejectItem,
  removeQueueItem,
  replayPreviousSong,
  reorderQueueGroup,
  requestSong,
  rotateGroupToken,
  setGroupEnabled,
  updateSettings,
  validateRequest,
} from "./engine";
import { parseBackup, parseHostState, serializeBackup } from "../db/localDb";
import type { HostState, PresenceGuest, RequestInput, VideoInfo } from "../db/types";

const NOW = Date.parse("2026-12-18T12:00:00.000Z");
const MINUTE = 60_000;

function video(overrides: Partial<VideoInfo> = {}): VideoInfo {
  return {
    youtubeVideoId: "dQw4w9WgXcQ",
    songTitle: "Test Song",
    artistName: "Test Artist",
    thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    durationSeconds: 213,
    license: "youtube",
    embeddable: true,
    ...overrides,
  };
}

function input(overrides: Partial<RequestInput> = {}): RequestInput {
  return { groupNumber: 1, clientId: "guest_1", clientName: "Peng", video: video(), ...overrides };
}

function expectOk(result: ReturnType<typeof requestSong>): Extract<ReturnType<typeof requestSong>, { ok: true }> {
  if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
  return result;
}

function withAutoApproveOff(state: HostState): HostState {
  return updateSettings(state, { autoApproveRequests: false }, NOW);
}

describe("createInitialState", () => {
  it("creates 10 enabled groups, default rules and a local host profile", () => {
    const state = createInitialState(NOW);
    expect(state.version).toBe(1);
    expect(state.groups).toHaveLength(10);
    expect(state.groups.map((g) => g.groupNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(state.groups.every((g) => g.isEnabled && !g.isActive)).toBe(true);
    expect(new Set(state.groups.map((g) => g.qrToken)).size).toBe(10);
    expect(state.profile.publicId).toMatch(/^jp_[A-Za-z0-9]{10}$/);
    expect(state.profile.relayChannelId).toBe(state.profile.publicId);
    expect(state.profile.settings).toEqual({
      dedupeMinutes: 60,
      maxDurationMinutes: 0,
      maxQueuePerGroup: 0,
      notifyBeforeEndSec: 30,
      autoApproveRequests: true,
      allowCopyrightedVideos: true,
    });
    expect(state.queue).toEqual([]);
    expect(state.hostSecret.length).toBe(32);
    expect(state.logs[0].logType).toBe("host_created");
  });
});

describe("normalizeSettings", () => {
  it("clamps numbers and keeps booleans typed", () => {
    const settings = normalizeSettings({ dedupeMinutes: -5, maxDurationMinutes: 999, maxQueuePerGroup: 3.9, notifyBeforeEndSec: 999, autoApproveRequests: false });
    expect(settings).toMatchObject({
      dedupeMinutes: 0,
      maxDurationMinutes: 180,
      maxQueuePerGroup: 3,
      notifyBeforeEndSec: 300,
      autoApproveRequests: false,
    });
  });
});

describe("requestSong", () => {
  it("auto-approves by default and records the request in the log", () => {
    const state = createInitialState(NOW);
    const result = expectOk(requestSong(state, input(), NOW));
    expect(result.item.status).toBe("approved");
    expect(result.item.promotedAt).toBeTruthy();
    expect(result.state.queue).toHaveLength(1);
    expect(result.state.logs.at(-1)?.logType).toBe("request_received");
  });

  it("goes to pending when auto-approval is off", () => {
    const state = withAutoApproveOff(createInitialState(NOW));
    const result = expectOk(requestSong(state, input(), NOW));
    expect(result.item.status).toBe("pending");
    expect(result.item.promotedAt).toBeNull();
    expect(pendingItems(result.state.queue)).toHaveLength(1);
  });

  it("blocks the same active video in the same group but allows another group", () => {
    const first = expectOk(requestSong(createInitialState(NOW), input(), NOW));
    const again = requestSong(first.state, input({ clientId: "guest_2" }), NOW + MINUTE);
    expect(again.ok).toBe(false);
    if (!again.ok) {
      expect(again.reason).toBe("DUPLICATE");
      expect(again.state.queue).toHaveLength(1);
    }
    const otherTable = requestSong(first.state, input({ groupNumber: 2, clientId: "guest_2" }), NOW + MINUTE);
    expect(otherTable.ok).toBe(true);
  });

  it("blocks duplicates during dedupe minutes after finishing, then allows them", () => {
    const started = expectOk(requestSong(createInitialState(NOW), input(), NOW));
    const playing = playItem(started.state, started.item.id, NOW + MINUTE);
    const done = advanceQueue(playing, "ended", NOW + 4 * MINUTE);
    expect(playingItem(done.queue)).toBeNull();

    const tooSoon = requestSong(done, input(), NOW + 10 * MINUTE);
    expect(tooSoon.ok).toBe(false);
    if (!tooSoon.ok) expect(tooSoon.reason).toBe("DUPLICATE");

    const later = requestSong(done, input(), NOW + 65 * MINUTE);
    expect(later.ok).toBe(true);
  });

  it("allows immediate re-request after finishing when dedupe is 0", () => {
    let state = updateSettings(createInitialState(NOW), { dedupeMinutes: 0 }, NOW);
    const first = expectOk(requestSong(state, input(), NOW));
    state = advanceQueue(playItem(first.state, first.item.id, NOW + 1000), "ended", NOW + 200_000);
    expect(requestSong(state, input(), NOW + 205_000).ok).toBe(true);
  });

  it("does not treat a rejected request as a duplicate", () => {
    let state = createInitialState(NOW);
    const first = expectOk(requestSong(state, input(), NOW));
    state = rejectItem(first.state, first.item.id, NOW + 1000);
    expect(requestSong(state, input(), NOW + 2000).ok).toBe(true);
  });

  it("enforces max queue per group and counts pending, approved and playing songs", () => {
    const state = updateSettings(createInitialState(NOW), { maxQueuePerGroup: 2 }, NOW);
    const one = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa" }) }), NOW));
    const two = expectOk(
      requestSong(one.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb" }) }), NOW + 1000),
    );
    const three = requestSong(two.state, input({ video: video({ youtubeVideoId: "ccccccccccc" }) }), NOW + 2000);
    expect(three.ok).toBe(false);
    if (!three.ok) {
      expect(three.reason).toBe("QUEUE_FULL");
      expect(three.params).toEqual({ max: 2 });
    }
    // Another table still has room.
    expect(
      requestSong(two.state, input({ groupNumber: 3, video: video({ youtubeVideoId: "ccccccccccc" }) }), NOW).ok,
    ).toBe(true);
  });

  it("enforces max clip length, while unknown duration (0) passes", () => {
    const state = updateSettings(createInitialState(NOW), { maxDurationMinutes: 5 }, NOW);
    const tooLong = requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", durationSeconds: 301 }) }), NOW);
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.reason).toBe("DURATION_TOO_LONG");
      expect(tooLong.params).toEqual({ minutes: 5, seconds: 301 });
    }
    expect(
      requestSong(state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", durationSeconds: 300 }) }), NOW).ok,
    ).toBe(true);
    expect(
      requestSong(state, input({ video: video({ youtubeVideoId: "ccccccccccc", durationSeconds: 0 }) }), NOW).ok,
    ).toBe(true);
  });

  it("can restrict requests to Creative Commons clips", () => {
    const state = updateSettings(createInitialState(NOW), { allowCopyrightedVideos: false }, NOW);
    const blocked = requestSong(state, input(), NOW);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.reason).toBe("COPYRIGHT_BLOCKED");
    const cc = requestSong(
      state,
      input({ video: video({ youtubeVideoId: "aqz-KE-bpKQ", license: "creativeCommon" }) }),
      NOW,
    );
    expect(cc.ok).toBe(true);
  });

  it("checks the QR token only when one is provided", () => {
    const state = createInitialState(NOW);
    const goodToken = state.groups[0].qrToken;
    const withToken = expectOk(requestSong(state, { ...input(), qrToken: goodToken }, NOW));
    expect(withToken.item.status).toBe("approved");

    const wrongToken = requestSong(state, { ...input({ clientId: "guest_2" }), qrToken: "stale_token" }, NOW);
    expect(wrongToken.ok).toBe(false);
    if (!wrongToken.ok) expect(wrongToken.reason).toBe("INVALID_QR");

    const rotated = rotateGroupToken(state, 1, NOW);
    const staleAfterRotate = requestSong(rotated, { ...input(), qrToken: goodToken }, NOW);
    expect(staleAfterRotate.ok).toBe(false);
    if (!staleAfterRotate.ok) expect(staleAfterRotate.reason).toBe("INVALID_QR");
  });

  it("rejects requests for disabled groups and non-embeddable clips, and validates ids", () => {
    const disabled = setGroupEnabled(createInitialState(NOW), 2, false, NOW);
    const groupResult = requestSong(disabled, input({ groupNumber: 2 }), NOW);
    expect(groupResult.ok).toBe(false);
    if (!groupResult.ok) expect(groupResult.reason).toBe("GROUP_DISABLED");

    const base = createInitialState(NOW);
    expect(validateRequest(base, input({ groupNumber: 99 }), NOW)).toMatchObject({ ok: false, reason: "GROUP_NOT_FOUND" });
    expect(
      validateRequest(base, input({ video: video({ youtubeVideoId: "short", embeddable: false }) }), NOW),
    ).toMatchObject({ ok: false, reason: "BAD_VIDEO" });
    expect(validateRequest(base, input({ video: video({ embeddable: false }) }), NOW)).toMatchObject({
      ok: false,
      reason: "NOT_EMBEDDABLE",
    });
  });

  it("cleans untrusted fields and falls back to a generated thumbnail", () => {
    const result = expectOk(
      requestSong(
        createInitialState(NOW),
        input({
          clientName: "   ",
          video: video({ thumbnailUrl: "javascript:alert(1)", songTitle: `  Song ${"x".repeat(300)}  ` }),
        }),
        NOW,
      ),
    );
    expect(result.item.clientName).toBe("Guest");
    expect(result.item.thumbnailUrl).toBe("https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
    expect(result.item.songTitle.length).toBeLessThanOrEqual(140);
  });
});

describe("approval and playback", () => {
  it("approves pending songs and records promotedAt", () => {
    const state = withAutoApproveOff(createInitialState(NOW));
    const result = expectOk(requestSong(state, input(), NOW));
    const approved = approveItem(result.state, result.item.id, NOW + 5000);
    expect(approved.queue[0].status).toBe("approved");
    expect(approved.queue[0].promotedAt).toBe(new Date(NOW + 5000).toISOString());
  });

  it("plays approved songs, completes the old one and auto-advances in promotion order", () => {
    let state = createInitialState(NOW);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000));
    state = b.state;

    const startedA = playItem(state, a.item.id, NOW + 2000);
    expect(playingItem(startedA.queue)?.songTitle).toBe("A");
    expect(approvedItems(startedA.queue).map((item) => item.songTitle)).toEqual(["B"]);

    // Play B "now" while A is still playing: A completes, B starts.
    const startedB = playItem(startedA, b.item.id, NOW + 3000);
    expect(playingItem(startedB.queue)?.songTitle).toBe("B");
    expect(historyItems(startedB.queue).map((item) => item.songTitle)).toEqual(["A"]);
    expect(startedB.queue.find((item) => item.id === a.item.id)?.finishedAt).toBe(
      new Date(NOW + 3000).toISOString(),
    );

    const noneLeft = advanceQueue(startedB, "ended", NOW + 4000);
    expect(playingItem(noneLeft.queue)).toBeNull();
    expect(historyItems(noneLeft.queue).map((item) => item.songTitle).sort()).toEqual(["A", "B"]);
  });

  it("advanceQueue picks the next approved song automatically", () => {
    let state = createInitialState(NOW);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    state = playItem(b.state, a.item.id, NOW + 2000);
    const next = advanceQueue(state, "ended", NOW + 200_000);
    expect(playingItem(next.queue)?.songTitle).toBe("B");
    expect(next.logs.at(-2)?.logType).toBe("song_completed");
    expect(next.logs.at(-1)?.logType).toBe("song_played");
  });

  it("playNextApproved does nothing while a song is playing or queue is empty", () => {
    let state = createInitialState(NOW);
    expect(playNextApproved(state, NOW)).toBe(state);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa" }) }), NOW));
    const b = expectOk(requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb" }) }), NOW + 1000));
    state = playItem(b.state, a.item.id, NOW + 2000);
    expect(playNextApproved(state, NOW + 3000)).toBe(state);
  });

  it("supports skipping the current song and starting next", () => {
    let state = createInitialState(NOW);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    state = playItem(b.state, a.item.id, NOW + 2000);
    const skipped = advanceQueue(state, "skipped", NOW + 5000);
    expect(playingItem(skipped.queue)?.songTitle).toBe("B");
    expect(skipped.logs.some((entry) => entry.logType === "song_skipped")).toBe(true);
  });

  it("can start next from idle, and approves playItem from pending", () => {
    const off = withAutoApproveOff(createInitialState(NOW));
    const req = expectOk(requestSong(off, input(), NOW));
    expect(pendingItems(req.state.queue)).toHaveLength(1);
    const fromPending = playItem(req.state, req.item.id, NOW + 1000);
    expect(playingItem(fromPending.queue)?.id).toBe(req.item.id);
    expect(fromPending.queue[0].status).toBe("playing");
  });
});

describe("settings, groups and presence", () => {
  it("updates settings and renames the host with logs", () => {
    const state = updateSettings(createInitialState(NOW), { maxDurationMinutes: 10, autoApproveRequests: false }, NOW);
    expect(state.profile.settings.maxDurationMinutes).toBe(10);
    expect(state.profile.settings.autoApproveRequests).toBe(false);
    expect(state.logs.at(-1)?.logType).toBe("settings_updated");
  });

  it("rotates a QR token", () => {
    const state = createInitialState(NOW);
    const rotated = rotateGroupToken(state, 4, NOW);
    expect(rotated.groups[3].qrToken).not.toBe(state.groups[3].qrToken);
    expect(rotated.groups[2].qrToken).toBe(state.groups[2].qrToken);
  });

  it("mirrors relay presence into groups and keeps lastConnectedAt", () => {
    const state = createInitialState(NOW);
    const guests: PresenceGuest[] = [
      { clientId: "guest_a", group: 2, clientName: "Fah", connectedAt: NOW },
      { clientId: "guest_b", group: 2, clientName: "Peng", connectedAt: NOW + 500 },
      { clientId: "guest_c", group: 5, clientName: "May", connectedAt: NOW + 900 },
    ];
    const online = applyPresence(state, guests, NOW + 1000);
    expect(online.groups[1]).toMatchObject({
      isActive: true,
      currentClientId: "guest_b",
      currentClientName: "Peng",
      lastConnectedAt: new Date(NOW + 1000).toISOString(),
    });
    expect(online.groups[4]).toMatchObject({ isActive: true, currentClientName: "May" });
    expect(online.groups[0].isActive).toBe(false);

    const offline = applyPresence(online, [], NOW + 5000);
    expect(offline.groups.every((g) => !g.isActive)).toBe(true);
    expect(offline.groups[1].lastConnectedAt).toBe(new Date(NOW + 1000).toISOString());
    expect(offline.groups[1].currentClientId).toBeNull();
  });

  it("builds a guest-safe snapshot with active songs only", () => {
    let state = createInitialState(NOW);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(
      requestSong(a.state, input({ groupNumber: 3, video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    state = playItem(b.state, a.item.id, NOW + 2000);
    state = advanceQueue(state, "ended", NOW + 3000);
    const snapshot = buildPublicSnapshot(
      state,
      [{ clientId: "guest_a", group: 2, clientName: "Fah", connectedAt: NOW }],
      null,
    );
    expect(snapshot.queue.map((item) => item.songTitle)).toEqual(["B"]);
    expect(snapshot.queue[0]).not.toHaveProperty("finishedAt");
    expect(snapshot.groups.find((g) => g.groupNumber === 2)).toMatchObject({ online: 1, isEnabled: true });
    expect(snapshot.nearEndItemId).toBeNull();
    expect(snapshot.hostName).toBe("JanpengKaraoke");
    expect(JSON.stringify(snapshot)).not.toContain("hostSecret");
  });
});

describe("queue reordering and 10 independent stages", () => {
  it("moves approved songs up/down and plays in the new order", () => {
    const state = createInitialState(NOW);
    const a = expectOk(requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const c = expectOk(
      requestSong(b.state, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "C" }) }), NOW + 2000),
    );
    expect(approvedItems(c.state.queue).map((item) => item.songTitle)).toEqual(["A", "B", "C"]);

    const moved = moveQueueItem(c.state, c.item.id, "up", NOW + 3000);
    expect(approvedItems(moved.queue).map((item) => item.songTitle)).toEqual(["A", "C", "B"]);
    expect(moved.logs.at(-1)?.logType).toBe("queue_reordered");

    const first = moveQueueItem(moved, c.item.id, "up", NOW + 3500);
    expect(approvedItems(first.queue).map((item) => item.songTitle)).toEqual(["C", "A", "B"]);
    // Moving past the top edge is a no-op.
    expect(moveQueueItem(first, c.item.id, "up", NOW + 3600)).toBe(first);

    const playing = playItem(first, c.item.id, NOW + 4000);
    const next = advanceQueue(playing, "ended", NOW + 200_000);
    expect(playingItem(next.queue)?.songTitle).toBe("A");
  });

  it("applies a full drag-and-drop order and reorders pending songs", () => {
    const base = withAutoApproveOff(createInitialState(NOW));
    const a = expectOk(requestSong(base, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW));
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const c = expectOk(
      requestSong(b.state, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "C" }) }), NOW + 2000),
    );
    expect(pendingItems(c.state.queue).map((item) => item.songTitle)).toEqual(["A", "B", "C"]);

    const reordered = reorderQueueGroup(c.state, 1, "pending", [c.item.id, a.item.id, b.item.id], NOW + 3000);
    expect(pendingItems(reordered.queue).map((item) => item.songTitle)).toEqual(["C", "A", "B"]);

    const down = moveQueueItem(reordered, a.item.id, "down", NOW + 3500);
    expect(pendingItems(down.queue).map((item) => item.songTitle)).toEqual(["C", "B", "A"]);
  });

  it("keeps 10 stages independent: each group has its own playing song and queue", () => {
    const state = createInitialState(NOW);
    const g1a = expectOk(requestSong(state, input({ groupNumber: 1, video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "G1-A" }) }), NOW));
    const g1b = expectOk(
      requestSong(g1a.state, input({ groupNumber: 1, video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "G1-B" }) }), NOW + 1000),
    );
    const g2a = expectOk(
      requestSong(g1b.state, input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ccccccccccc", songTitle: "G2-A" }) }), NOW + 2000),
    );
    let multi = playItem(g2a.state, g1a.item.id, NOW + 3000);
    multi = playItem(multi, g2a.item.id, NOW + 4000);

    expect(playingItem(multi.queue, 1)?.songTitle).toBe("G1-A");
    expect(playingItem(multi.queue, 2)?.songTitle).toBe("G2-A");
    expect(approvedItems(multi.queue, 1).map((item) => item.songTitle)).toEqual(["G1-B"]);

    const endedStage1 = advanceQueue(multi, "ended", NOW + 200_000, 1);
    expect(playingItem(endedStage1.queue, 1)?.songTitle).toBe("G1-B");
    expect(playingItem(endedStage1.queue, 2)?.songTitle).toBe("G2-A");
    expect(historyItems(endedStage1.queue, 1).map((item) => item.songTitle)).toEqual(["G1-A"]);

    const snapshot = buildPublicSnapshot(endStage(multi, 1), [], null, { 1: null, 2: null });
    expect(snapshot.nearEndByGroup).toEqual({ 1: null, 2: null });
  });
});

describe("autoplay on idle stages", () => {
  it("starts the first approved song when a stage is idle and leaves later ones queued", () => {
    const a = expectOk(
      requestSong(createInitialState(NOW), input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const started = autoStartIdleStages(b.state, NOW + 2000);
    expect(playingItem(started.queue, 1)?.songTitle).toBe("A");
    expect(approvedItems(started.queue, 1).map((item) => item.songTitle)).toEqual(["B"]);
    expect(started.queue.find((item) => item.id === a.item.id)?.startedAt).toBe(new Date(NOW + 2000).toISOString());
    expect(started.logs.at(-1)?.logType).toBe("song_played");
    // Running it again while the song plays is a no-op.
    expect(autoStartIdleStages(started, NOW + 3000)).toBe(started);
  });

  it("does nothing when only pending songs exist or the queue is empty", () => {
    const empty = createInitialState(NOW);
    expect(autoStartIdleStages(empty, NOW)).toBe(empty);
    const off = withAutoApproveOff(empty);
    const pending = expectOk(requestSong(off, input(), NOW));
    expect(autoStartIdleStages(pending.state, NOW + 1000)).toBe(pending.state);
    const afterApprove = autoStartIdleStages(approveItem(pending.state, pending.item.id, NOW + 2000), NOW + 2500);
    expect(playingItem(afterApprove.queue, 1)?.id).toBe(pending.item.id);
  });

  it("picks the first approved song in queue order after reordering", () => {
    const a = expectOk(
      requestSong(createInitialState(NOW), input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const reordered = reorderQueueGroup(b.state, 1, "approved", [b.item.id, a.item.id], NOW + 1500);
    const started = autoStartIdleStages(reordered, NOW + 2000);
    expect(playingItem(started.queue, 1)?.songTitle).toBe("B");
    expect(approvedItems(started.queue, 1).map((item) => item.songTitle)).toEqual(["A"]);
  });

  it("applies the same rule independently to all 10 stages", () => {
    let state = createInitialState(NOW);
    for (let group = 1; group <= 10; group += 1) {
      const first = expectOk(
        requestSong(
          state,
          input({
            groupNumber: group,
            clientId: `guest_${group}`,
            video: video({ youtubeVideoId: `${String(group).padStart(2, "0")}a${"x".repeat(8)}`, songTitle: `G${group}-A` }),
          }),
          NOW + group * 1000,
        ),
      );
      const second = expectOk(
        requestSong(
          first.state,
          input({
            groupNumber: group,
            clientId: `guest_${group}`,
            video: video({ youtubeVideoId: `${String(group).padStart(2, "0")}b${"x".repeat(8)}`, songTitle: `G${group}-B` }),
          }),
          NOW + group * 1000 + 500,
        ),
      );
      state = second.state;
    }
    const started = autoStartIdleStages(state, NOW + 60_000);
    for (let group = 1; group <= 10; group += 1) {
      expect(playingItem(started.queue, group)?.songTitle).toBe(`G${group}-A`);
      expect(approvedItems(started.queue, group).map((item) => item.songTitle)).toEqual([`G${group}-B`]);
    }
    // Advancing one stage does not disturb any other stage.
    const afterStage1 = advanceQueue(started, "ended", NOW + 200_000, 1);
    expect(playingItem(afterStage1.queue, 1)?.songTitle).toBe("G1-B");
    for (let group = 2; group <= 10; group += 1) {
      expect(playingItem(afterStage1.queue, group)?.songTitle).toBe(`G${group}-A`);
    }
  });
});

function endStage(state: HostState, groupNumber: number): HostState {
  return advanceQueue(state, "ended", NOW + 200_000, groupNumber);
}

describe("replayPreviousSong (guest previous button)", () => {
  it("is a no-op when the group has no completed song", () => {
    const empty = createInitialState(NOW);
    expect(replayPreviousSong(empty, 1, NOW)).toBe(empty);

    // A rejected request is history, but it was never performed and must not be replayed.
    const off = withAutoApproveOff(empty);
    const pending = expectOk(requestSong(off, input(), NOW));
    const rejected = rejectItem(pending.state, pending.item.id, NOW + 1000);
    expect(replayPreviousSong(rejected, 1, NOW + 2000)).toBe(rejected);
  });

  it("brings back the last completed song, finishes the current one and keeps the up-next queue", () => {
    const a = expectOk(
      requestSong(createInitialState(NOW), input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const startedA = autoStartIdleStages(a.state, NOW + 1000);
    const b = expectOk(
      requestSong(startedA, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 2000),
    );
    const playingB = advanceQueue(b.state, "ended", NOW + 200_000, 1);
    const c = expectOk(
      requestSong(playingB, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "C" }) }), NOW + 300_000),
    );
    expect(playingItem(c.state.queue, 1)?.songTitle).toBe("B");
    expect(approvedItems(c.state.queue, 1).map((item) => item.songTitle)).toEqual(["C"]);

    const backToA = replayPreviousSong(c.state, 1, NOW + 400_000);
    expect(playingItem(backToA.queue, 1)?.songTitle).toBe("A");
    expect(backToA.queue.find((item) => item.id === a.item.id)?.finishedAt).toBeNull();
    expect(backToA.queue.find((item) => item.id === a.item.id)?.startedAt).toBe(new Date(NOW + 400_000).toISOString());
    expect(backToA.queue.find((item) => item.id === b.item.id)?.status).toBe("completed");
    expect(approvedItems(backToA.queue, 1).map((item) => item.songTitle)).toEqual(["C"]);
    expect(playingItem(backToA.queue, 1)?.id).not.toBe(b.item.id);

    // Pressing previous again toggles back to B, which is now the latest finished song.
    const backToB = replayPreviousSong(backToA, 1, NOW + 500_000);
    expect(playingItem(backToB.queue, 1)?.songTitle).toBe("B");
    expect(backToB.queue.find((item) => item.id === a.item.id)?.status).toBe("completed");
    expect(backToB.logs.at(-1)?.logType).toBe("song_played");
  });

  it("goes back to the most recently completed song when several songs have already finished", () => {
    let state = createInitialState(NOW);
    const ids = ["aaaaaaaaaaa", "bbbbbbbbbbb", "ccccccccccc", "ddddddddddd"];
    for (let index = 0; index < ids.length; index += 1) {
      const start = NOW + index * 300_000;
      const requested = expectOk(
        requestSong(
          state,
          input({ video: video({ youtubeVideoId: ids[index], songTitle: `T${index + 1}` }) }),
          start + 5_000,
        ),
      );
      state = autoStartIdleStages(requested.state, start + 6_000);
      if (index < ids.length - 1) state = advanceQueue(state, "ended", start + 200_000, 1);
    }
    expect(playingItem(state.queue, 1)?.songTitle).toBe("T4");
    expect(historyItems(state.queue, 1).filter((item) => item.status === "completed").map((item) => item.songTitle)).toEqual([
      "T3",
      "T2",
      "T1",
    ]);

    const rewound = replayPreviousSong(state, 1, NOW + 1_500_000);
    expect(playingItem(rewound.queue, 1)?.songTitle).toBe("T3");
    expect(rewound.queue.find((item) => item.songTitle === "T4")?.status).toBe("completed");
    expect(rewound.queue.find((item) => item.songTitle === "T1")?.status).toBe("completed");
  });

  it("only touches the requested group's stage", () => {
    const g1 = expectOk(
      requestSong(createInitialState(NOW), input({ groupNumber: 1, video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "G1-A" }) }), NOW),
    );
    const s1 = autoStartIdleStages(g1.state, NOW + 1000);
    const g1b = expectOk(
      requestSong(s1, input({ groupNumber: 1, video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "G1-B" }) }), NOW + 2000),
    );
    const s2 = advanceQueue(g1b.state, "ended", NOW + 200_000, 1);
    const g2 = expectOk(
      requestSong(s2, input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ccccccccccc", songTitle: "G2-A" }) }), NOW + 300_000),
    );
    // Group 2 has no finished song, so its own previous press does nothing.
    const both = autoStartIdleStages(g2.state, NOW + 350_000);
    expect(playingItem(both.queue, 2)?.songTitle).toBe("G2-A");
    expect(replayPreviousSong(both, 2, NOW + 400_000)).toBe(both);

    const rewound = replayPreviousSong(both, 1, NOW + 400_000);
    expect(playingItem(rewound.queue, 1)?.songTitle).toBe("G1-A");
    expect(playingItem(rewound.queue, 2)?.songTitle).toBe("G2-A");
    const snapshot = buildPublicSnapshot(rewound, [], null, { 1: null, 2: null });
    expect(snapshot.queue.find((item) => item.songTitle === "G1-A")?.status).toBe("playing");
    expect(snapshot.queue.find((item) => item.songTitle === "G2-A")?.status).toBe("playing");
  });
});

describe("guest queue editing (editQueueItem)", () => {
  it("removes a waiting approved song without stopping the current one or touching other tables", () => {
    const base = createInitialState(NOW);
    const a = expectOk(
      requestSong(base, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const c = expectOk(
      requestSong(b.state, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "C" }) }), NOW + 2000),
    );
    const other = expectOk(
      requestSong(
        c.state,
        input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ddddddddddd", songTitle: "G2" }) }),
        NOW + 3000,
      ),
    );
    let state = playItem(other.state, a.item.id, NOW + 4000);
    state = playItem(state, other.item.id, NOW + 5000);
    expect(playingItem(state.queue, 1)?.songTitle).toBe("A");
    expect(playingItem(state.queue, 2)?.songTitle).toBe("G2");

    const removed = editQueueItem(state, { groupNumber: 1, itemId: b.item.id, action: "remove" }, NOW + 6000);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(removed.action).toBe("remove");
    expect(approvedItems(removed.state.queue, 1).map((item) => item.songTitle)).toEqual(["C"]);
    expect(removed.state.queue.find((item) => item.id === b.item.id)).toMatchObject({
      status: "rejected",
      finishedAt: new Date(NOW + 6000).toISOString(),
    });
    expect(removed.state.logs.at(-1)?.logType).toBe("queue_removed");
    expect(playingItem(removed.state.queue, 1)?.songTitle).toBe("A");
    expect(playingItem(removed.state.queue, 2)?.songTitle).toBe("G2");
    expect(approvedItems(removed.state.queue, 2).map((item) => item.songTitle)).toEqual([]);
    // Removing again reports the item as gone instead of changing history twice.
    const again = editQueueItem(removed.state, { groupNumber: 1, itemId: b.item.id, action: "remove" }, NOW + 7000);
    expect(again).toMatchObject({ ok: false, reason: "ITEM_NOT_FOUND" });
    expect(again.state).toBe(removed.state);
  });

  it("moves waiting songs inside their own status block and reports edge no-ops", () => {
    let state = createInitialState(NOW);
    const a = expectOk(
      requestSong(state, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const c = expectOk(
      requestSong(b.state, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "C" }) }), NOW + 2000),
    );
    state = playItem(c.state, a.item.id, NOW + 3000);
    expect(approvedItems(state.queue, 1).map((item) => item.songTitle)).toEqual(["B", "C"]);

    const up = editQueueItem(state, { groupNumber: 1, itemId: c.item.id, action: "up" }, NOW + 4000);
    expect(up.ok).toBe(true);
    if (!up.ok) return;
    expect(approvedItems(up.state.queue, 1).map((item) => item.songTitle)).toEqual(["C", "B"]);
    expect(up.state.logs.at(-1)?.logType).toBe("queue_reordered");

    // C is now first: another "up" is a no-op and does not rewrite state.
    const edge = editQueueItem(up.state, { groupNumber: 1, itemId: c.item.id, action: "up" }, NOW + 5000);
    expect(edge).toMatchObject({ ok: false, reason: "NO_CHANGE" });
    expect(edge.state).toBe(up.state);

    const down = editQueueItem(up.state, { groupNumber: 1, itemId: c.item.id, action: "down" }, NOW + 6000);
    expect(down.ok).toBe(true);
    if (!down.ok) return;
    expect(approvedItems(down.state.queue, 1).map((item) => item.songTitle)).toEqual(["B", "C"]);
    expect(playingItem(down.state.queue, 1)?.songTitle).toBe("A");

    // The reordered queue is what the stage advances through.
    const next = advanceQueue(down.state, "ended", NOW + 200_000, 1);
    expect(playingItem(next.queue, 1)?.songTitle).toBe("B");
  });

  it("edits pending songs without letting them jump into the approved block", () => {
    const base = withAutoApproveOff(createInitialState(NOW));
    const p1 = expectOk(
      requestSong(base, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "P1" }) }), NOW),
    );
    const p2 = expectOk(
      requestSong(p1.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "P2" }) }), NOW + 1000),
    );
    const p3 = expectOk(
      requestSong(p2.state, input({ video: video({ youtubeVideoId: "ccccccccccc", songTitle: "P3" }) }), NOW + 2000),
    );
    const approved = approveItem(p3.state, p1.item.id, NOW + 3000);

    // P2 is the first pending row, so moving it up is outside its own block.
    const edge = editQueueItem(approved, { groupNumber: 1, itemId: p2.item.id, action: "up" }, NOW + 4000);
    expect(edge).toMatchObject({ ok: false, reason: "NO_CHANGE" });
    expect(pendingItems(edge.state.queue).map((item) => item.songTitle)).toEqual(["P2", "P3"]);

    const moved = editQueueItem(approved, { groupNumber: 1, itemId: p3.item.id, action: "up" }, NOW + 5000);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(pendingItems(moved.state.queue).map((item) => item.songTitle)).toEqual(["P3", "P2"]);
    expect(approvedItems(moved.state.queue, 1).map((item) => item.songTitle)).toEqual(["P1"]);

    const removed = editQueueItem(moved.state, { groupNumber: 1, itemId: p2.item.id, action: "remove" }, NOW + 6000);
    expect(removed.ok).toBe(true);
    if (!removed.ok) return;
    expect(pendingItems(removed.state.queue).map((item) => item.songTitle)).toEqual(["P3"]);
    expect(historyItems(removed.state.queue, 1).map((item) => item.songTitle)).toEqual(["P2"]);
  });

  it("refuses playing songs, finished songs and other tables' items", () => {
    const base = createInitialState(NOW);
    const a = expectOk(
      requestSong(base, input({ video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "A" }) }), NOW),
    );
    const b = expectOk(
      requestSong(a.state, input({ video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "B" }) }), NOW + 1000),
    );
    const g2 = expectOk(
      requestSong(
        b.state,
        input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ccccccccccc", songTitle: "G2" }) }),
        NOW + 2000,
      ),
    );
    let state = playItem(g2.state, a.item.id, NOW + 3000);
    state = playItem(state, g2.item.id, NOW + 4000);

    expect(editQueueItem(state, { groupNumber: 1, itemId: a.item.id, action: "remove" }, NOW)).toMatchObject({
      ok: false,
      reason: "ITEM_NOT_EDITABLE",
    });
    expect(editQueueItem(state, { groupNumber: 1, itemId: a.item.id, action: "up" }, NOW)).toMatchObject({
      ok: false,
      reason: "ITEM_NOT_EDITABLE",
    });
    // Group 1's phone cannot edit group 2's song, even though both are waiting.
    const crossTable = editQueueItem(state, { groupNumber: 1, itemId: g2.item.id, action: "remove" }, NOW);
    expect(crossTable).toMatchObject({ ok: false, reason: "ITEM_NOT_FOUND" });
    expect(crossTable.state).toBe(state);
    expect(editQueueItem(state, { groupNumber: 1, itemId: "missing", action: "up" }, NOW)).toMatchObject({
      ok: false,
      reason: "ITEM_NOT_FOUND",
    });

    // Once A has finished it has left the waiting queue and cannot be edited.
    const ended = advanceQueue(state, "ended", NOW + 200_000, 1);
    expect(playingItem(ended.queue, 1)?.songTitle).toBe("B");
    const finished = editQueueItem(ended, { groupNumber: 1, itemId: a.item.id, action: "remove" }, NOW + 200_001);
    expect(finished).toMatchObject({ ok: false, reason: "ITEM_NOT_FOUND" });

    // removeQueueItem is the narrow engine primitive and leaves playing rows alone.
    expect(removeQueueItem(ended, g2.item.id, NOW)).toBe(ended);
  });
});

describe("localStorage snapshot parsing", () => {
  it("round-trips an exported backup", () => {
    const state = expectOk(requestSong(createInitialState(NOW), input(), NOW)).state;
    const restored = parseBackup(serializeBackup(state));
    expect(restored).toEqual(state);
  });

  it("rejects payloads that are not host backups", () => {
    expect(parseHostState(null)).toBeNull();
    expect(parseHostState({ version: 2 })).toBeNull();
    expect(parseHostState({ version: 1, profile: {}, hostSecret: "x", groups: [] })).toBeNull();
    expect(parseBackup("not json")).toBeNull();
  });

  it("repairs missing groups and drops broken queue rows", () => {
    const state = createInitialState(NOW);
    const broken = {
      ...state,
      groups: state.groups.filter((g) => g.groupNumber <= 3),
      queue: [{ id: "bad" }, ...state.queue],
    };
    const repaired = parseHostState(broken);
    expect(repaired?.groups).toHaveLength(10);
    expect(repaired?.groups[9].groupNumber).toBe(10);
    expect(repaired?.queue).toEqual([]);
  });

  it("keeps guest-controlled stage lyrics in the host snapshot, backup and public state", () => {
    const state = createInitialState(NOW);
    expect(state.stageLyricsByGroup).toEqual({});
    // Older saved snapshots without the field still parse and get an empty map.
    const legacy = { ...state } as Record<string, unknown>;
    delete legacy.stageLyricsByGroup;
    expect(parseHostState(legacy)?.stageLyricsByGroup).toEqual({});

    const withLyrics: HostState = {
      ...state,
      stageLyricsByGroup: {
        1: { enabled: true, mode: "word", delayMs: 59_500, songId: "item-1" },
        4: { enabled: false, mode: "synced", delayMs: -60_000, songId: null },
      },
    };
    expect(parseBackup(serializeBackup(withLyrics))?.stageLyricsByGroup).toEqual(withLyrics.stageLyricsByGroup);

    const snapshot = buildPublicSnapshot(withLyrics, [], null, {});
    expect(snapshot.stageLyricsByGroup).toEqual(withLyrics.stageLyricsByGroup);
  });
});

describe("public snapshot played history", () => {
  it("includes unique completed songs newest-first per group and excludes rejected/active rows", () => {
    let state = updateSettings(createInitialState(NOW), { autoApproveRequests: true, dedupeMinutes: 0 }, NOW);
    const a1 = expectOk(
      requestSong(state, input({ groupNumber: 1, video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "First" }) }), NOW + 1000),
    );
    state = autoStartIdleStages(a1.state, NOW + 1000);
    state = advanceQueue(state, "ended", NOW + 2000, 1);

    const b1 = expectOk(
      requestSong(state, input({ groupNumber: 1, video: video({ youtubeVideoId: "bbbbbbbbbbb", songTitle: "Second" }) }), NOW + 3000),
    );
    state = autoStartIdleStages(b1.state, NOW + 3000);
    state = advanceQueue(state, "ended", NOW + 4000, 1);

    // Repeat First in group 1 so it should dedupe and move to the top.
    const a2 = expectOk(
      requestSong(state, input({ groupNumber: 1, video: video({ youtubeVideoId: "aaaaaaaaaaa", songTitle: "First" }) }), NOW + 5000),
    );
    state = autoStartIdleStages(a2.state, NOW + 5000);
    state = advanceQueue(state, "ended", NOW + 6000, 1);

    // Group 2 has one completed song and one currently playing song.
    const g2a = expectOk(
      requestSong(state, input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ccccccccccc", songTitle: "G2 Done" }) }), NOW + 7000),
    );
    state = autoStartIdleStages(g2a.state, NOW + 7000);
    state = advanceQueue(state, "ended", NOW + 8000, 2);
    const g2b = expectOk(
      requestSong(state, input({ groupNumber: 2, clientId: "guest_2", video: video({ youtubeVideoId: "ddddddddddd", songTitle: "G2 Playing" }) }), NOW + 9000),
    );
    state = autoStartIdleStages(g2b.state, NOW + 9000);

    const snapshot = buildPublicSnapshot(state, [], null);
    const g1History = (snapshot.history ?? []).filter((item) => item.groupNumber === 1);
    const g2History = (snapshot.history ?? []).filter((item) => item.groupNumber === 2);

    expect(g1History.map((item) => item.songTitle)).toEqual(["First", "Second"]);
    expect(g2History.map((item) => item.songTitle)).toEqual(["G2 Done"]);
  });
});
