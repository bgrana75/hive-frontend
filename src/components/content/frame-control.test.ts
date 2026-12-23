import { describe, expect, it } from "vitest";

import { FRAME_CONTROLS } from "./frame-control";

describe("FRAME_CONTROLS", () => {
  it("reads 3Speak's player messages as its app sends them (2026-12-23)", () => {
    const { stateOf } = FRAME_CONTROLS["3speak"];
    expect(stateOf({ type: "3speak-durationchange", duration: 41.8 })).toBe("ready");
    expect(stateOf({ type: "3speak-source" })).toBe("ready");
    expect(stateOf({ type: "3speak-play" })).toBe("playing");
    expect(stateOf({ type: "3speak-pause" })).toBe("paused");
    expect(stateOf({ type: "3speak-ended" })).toBe("paused");
    expect(stateOf({ type: "3speak-timeupdate" })).toBeNull();
    expect(stateOf("3speak-play")).toBeNull();
    expect(FRAME_CONTROLS["3speak"].play).toEqual({ type: "play" });
  });

  it("reads YouTube's JSON messages, and only those", () => {
    const { stateOf } = FRAME_CONTROLS.youtube;
    expect(stateOf(JSON.stringify({ event: "onStateChange", info: 1 }))).toBe("playing");
    expect(stateOf(JSON.stringify({ event: "infoDelivery", info: { playerState: 2 } }))).toBe("paused");
    expect(stateOf(JSON.stringify({ event: "infoDelivery", info: { currentTime: 3 } }))).toBeNull();
    expect(stateOf(JSON.stringify({ event: "initialDelivery", info: {} }))).toBe("ready");
    expect(stateOf("not json")).toBeNull();
    expect(stateOf({ event: "onStateChange", info: 1 })).toBeNull();
  });
});
