// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PostVideo } from "@/domain/post/post";
import { renderWithIntl } from "@/test/render";

import { CardVideo } from "./card-video";

/**
 * A feed card's video: nothing from the video's site before the press; the press plays it in place
 * (3Speak in its iframe, started by a `play` command once its player says it is ready); one player
 * at a time across the page.
 */

const THREESPEAK: PostVideo = {
  provider: "3speak",
  id: "vitorinov1deos/oinu4gef",
  url: "https://play.3speak.tv/watch?v=vitorinov1deos/oinu4gef",
  name: "3Speak",
};
const YOUTUBE: PostVideo = { provider: "youtube", id: "dQw4w9WgXcQ", url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", name: "YouTube" };
const STILL = "https://images.hive.blog/p/abc?format=match&mode=fit";

beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Messages from a frame, as its player would send them. */
function fromFrame(iframe: HTMLIFrameElement, origin: string, data: unknown) {
  window.dispatchEvent(new MessageEvent("message", { origin, source: iframe.contentWindow, data }));
}

describe("CardVideo", () => {
  it("shows the facade with the still, play mark and source, and no frame before the press", () => {
    renderWithIntl(<CardVideo video={THREESPEAK} still={STILL} />);
    const facade = screen.getByRole("link", { name: "Play the 3Speak video" });
    expect(facade.getAttribute("href")).toBe(THREESPEAK.url);
    expect(facade.textContent).toContain("3Speak");
    expect(facade.querySelector("img")?.className).toContain("hc-embed-thumb-whole");
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("plays 3Speak in place on one press: the frame loads, then gets `play` once ready", () => {
    renderWithIntl(<CardVideo video={THREESPEAK} still={STILL} />);
    fireEvent.click(screen.getByRole("link", { name: "Play the 3Speak video" }));
    const iframe = screen.getByTitle("3Speak video player") as HTMLIFrameElement;
    expect(iframe.getAttribute("src")).toBe("https://play.3speak.tv/embed?v=vitorinov1deos/oinu4gef&mode=iframe&autoplay=1");
    const post = vi.spyOn(iframe.contentWindow!, "postMessage");
    fromFrame(iframe, "https://evil.example", { type: "3speak-durationchange" });
    expect(post).not.toHaveBeenCalled();
    fromFrame(iframe, "https://play.3speak.tv", { type: "3speak-durationchange" });
    expect(post).toHaveBeenCalledWith({ type: "play" }, "https://play.3speak.tv");
    fromFrame(iframe, "https://play.3speak.tv", { type: "3speak-play" });
    fromFrame(iframe, "https://play.3speak.tv", { type: "3speak-source" });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("leaves a modified click to the browser (a new tab on the video's page)", () => {
    renderWithIntl(<CardVideo video={THREESPEAK} still={null} />);
    fireEvent.click(screen.getByRole("link", { name: "Play the 3Speak video" }), { ctrlKey: true });
    expect(document.querySelector("iframe")).toBeNull();
  });

  it("pauses the playing card when another one starts", () => {
    renderWithIntl(
      <>
        <CardVideo video={THREESPEAK} still={STILL} />
        <CardVideo video={YOUTUBE} still={null} />
      </>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Play the 3Speak video" }));
    const first = screen.getByTitle("3Speak video player") as HTMLIFrameElement;
    const post = vi.spyOn(first.contentWindow!, "postMessage");
    fromFrame(first, "https://play.3speak.tv", { type: "3speak-play" });
    fireEvent.click(screen.getByRole("link", { name: "Play the YouTube video" }));
    expect((screen.getByTitle("YouTube video player") as HTMLIFrameElement).getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&enablejsapi=1",
    );
    expect(post).toHaveBeenCalledWith({ type: "pause" }, "https://play.3speak.tv");
  });
});
