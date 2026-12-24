import { describe, expect, it } from "vitest";
import {
  buildGuestRoomPath,
  buildGuestStagePath,
  hasGuestStageParams,
  parseGuestStageLink,
} from "./stageLink";

const HOST = "host_Ab12";
const TOKEN = "qrToken_9876";

describe("guest stage link", () => {
  it("points each table's logo at that table's own stage path", () => {
    const path = buildGuestStagePath(HOST, 4, TOKEN);
    const url = new URL(path, "https://example.test");
    expect(url.pathname).toBe("/stage/4");
    expect(url.searchParams.get("h")).toBe(HOST);
    expect(url.searchParams.get("g")).toBe("4");
    expect(url.searchParams.get("t")).toBe(TOKEN);
    expect(parseGuestStageLink(4, url.searchParams)).toEqual({
      hostId: HOST,
      groupNumber: 4,
      qrToken: TOKEN,
    });
  });

  it("builds a back-link to the same guest room", () => {
    const url = new URL(buildGuestRoomPath(HOST, 7, TOKEN), "https://example.test");
    expect(url.pathname).toBe("/join");
    expect(url.searchParams.get("h")).toBe(HOST);
    expect(url.searchParams.get("g")).toBe("7");
    expect(url.searchParams.get("t")).toBe(TOKEN);
  });

  it("rejects a stage number that does not match the guest group", () => {
    const params = new URL(buildGuestStagePath(HOST, 4, TOKEN), "https://example.test").searchParams;
    expect(parseGuestStageLink(3, params)).toBeNull();
    expect(parseGuestStageLink(4, params)).not.toBeNull();
  });

  it("rejects missing or malformed params and out-of-range stages", () => {
    const params = new URLSearchParams({ h: HOST, g: "1", t: TOKEN });
    expect(parseGuestStageLink(0, params)).toBeNull();
    expect(parseGuestStageLink(11, params)).toBeNull();
    expect(parseGuestStageLink(1, new URLSearchParams({ h: HOST, g: "1" }))).toBeNull();
    expect(parseGuestStageLink(1, new URLSearchParams({ h: "x", g: "1", t: TOKEN }))).toBeNull();
    expect(parseGuestStageLink(1, new URLSearchParams({ h: HOST, g: "1", t: "x" }))).toBeNull();
  });

  it("detects when a /stage URL carries guest params at all", () => {
    expect(hasGuestStageParams(new URLSearchParams(""))).toBe(false);
    expect(hasGuestStageParams(new URLSearchParams("standby=1"))).toBe(false);
    expect(hasGuestStageParams(new URLSearchParams("h=host_Ab12"))).toBe(true);
    expect(hasGuestStageParams(new URLSearchParams("g=3"))).toBe(true);
    expect(hasGuestStageParams(new URLSearchParams("t=qrToken_9876"))).toBe(true);
  });
});
