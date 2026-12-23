// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithIntl } from "@/test/render";

import { RenderedBody } from "./rendered-body";
import { VideoPlayer } from "./video-player";
import { watchVideo } from "./video-playback";

/**
 * Video files played in place: the facade becomes the shared VideoPlayer only on a press, one video
 * plays at a time, one scrolled away pauses, and a file that cannot play becomes a link. jsdom has
 * no media playback, so play/pause are stubbed and their events fired by hand.
 */

const SKATEHIVE = "https://ipfs.skatehive.app/ipfs/bafybeicm6r2aifigrgu6fhkksfpq6sxydb5wksgfgkwivfjniqdpm6nyme";
const facade = (url: string, name = "Skatehive") =>
  `<a href="${url}" class="hc-embed" data-embed="video" data-embed-id="${url}" rel="nofollow noopener noreferrer ugc" target="_blank"><span class="hc-embed-play"></span><span class="hc-embed-label">${name}</span></a>`;

type Observed = { callback: IntersectionObserverCallback; target: Element | null };
let observers: Observed[] = [];

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      entry: Observed;
      constructor(callback: IntersectionObserverCallback) {
        this.entry = { callback, target: null };
        observers.push(this.entry);
      }
      observe(target: Element) {
        this.entry.target = target;
      }
      disconnect() {}
    },
  );
  // jsdom: a paused flag driven by play() and pause(), with their events.
  Object.defineProperty(HTMLMediaElement.prototype, "paused", { configurable: true, get() { return (this as HTMLMediaElement & { _playing?: boolean })._playing !== true; } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement & { _playing?: boolean }) {
    this._playing = true;
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement & { _playing?: boolean }) {
    this._playing = false;
    this.dispatchEvent(new Event("pause"));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RenderedBody with a video file", () => {
  it("loads nothing until pressed, then plays the shared player in place of the facade", async () => {
    renderWithIntl(<RenderedBody html={`<p>Flip</p>${facade(SKATEHIVE)}`} variant="snap" />);
    expect(document.querySelector("video")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Play the Skatehive video" }));
    const video = await waitFor(() => {
      const found = document.querySelector<HTMLVideoElement>(".hc-video-frame video");
      if (!found) throw new Error("no player yet");
      return found;
    });
    expect(video.getAttribute("src")).toBe(SKATEHIVE);
    expect(video.getAttribute("aria-label")).toBe("Skatehive video player");
    expect(video.hasAttribute("controls")).toBe(true);
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Play the Skatehive video" })).toBeNull();
    expect(screen.getByText("Flip")).toBeTruthy();
  });

  it("refuses a facade whose URL is not on the allow-list (the page's HTML is not trusted)", () => {
    renderWithIntl(<RenderedBody html={facade("https://evil.example/x.mp4", "Evil")} />);
    // Not on the allow-list: no player, and no accessible name of ours.
    const link = screen.getByRole("link", { name: "Evil" });
    const notPrevented = fireEvent.click(link);
    expect(notPrevented).toBe(true);
    expect(document.querySelector("video")).toBeNull();
  });
});

describe("VideoPlayer", () => {
  it("lets only one video play at a time", () => {
    renderWithIntl(
      <>
        <VideoPlayer src={SKATEHIVE} name="Skatehive" />
        <VideoPlayer src="https://media.liketu.social/a/play.mp4" name="Liketu" />
      </>,
    );
    const [first, second] = Array.from(document.querySelectorAll("video"));
    void first.play();
    expect(first.paused).toBe(false);
    void second.play();
    expect(second.paused).toBe(false);
    expect(first.paused).toBe(true);
  });

  it("pauses a playing video that scrolls mostly out of view", () => {
    renderWithIntl(<VideoPlayer src={SKATEHIVE} name="Skatehive" />);
    const video = document.querySelector("video") as HTMLVideoElement;
    void video.play();
    const observer = observers.find((entry) => entry.target === video);
    observer?.callback([{ intersectionRatio: 0.6 } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(video.paused).toBe(false);
    observer?.callback([{ intersectionRatio: 0.1 } as IntersectionObserverEntry], {} as IntersectionObserver);
    expect(video.paused).toBe(true);
  });

  it("tries a file that will not play as a picture through the image proxy, then links to it", () => {
    renderWithIntl(<VideoPlayer src={SKATEHIVE} name="Skatehive" />);
    fireEvent.error(document.querySelector("video") as HTMLVideoElement);
    expect(document.querySelector("video")).toBeNull();
    const picture = document.querySelector("img") as HTMLImageElement;
    expect(picture.getAttribute("src")?.startsWith("https://images.hive.blog/p/")).toBe(true);
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.error(picture);
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/This video could not be played here/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open it on Skatehive" }).getAttribute("href")).toBe(SKATEHIVE);
  });

  it("stops following a video once it is gone", () => {
    const video = document.createElement("video");
    const stop = watchVideo(video);
    stop();
    const other = document.createElement("video");
    const stopOther = watchVideo(other);
    void video.play();
    void other.play();
    expect(video.paused).toBe(false);
    stopOther();
  });
});
