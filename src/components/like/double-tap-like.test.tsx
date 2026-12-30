// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostActions } from "@/components/post/post-actions";
import type { LikeStoreDeps } from "@/components/like/like-store";
import { likeHeart, renderWithApp, testSession } from "@/test/app-providers";

import { acceptsDoubleTap, DoubleTapLike } from "./double-tap-like";

/** Double tap to like: a finger or a pen, likes and never unlikes, leaves single taps (links, players) alone, logged out asks to log in. */

vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);

type Fn<K extends keyof LikeStoreDeps> = NonNullable<LikeStoreDeps[K]>;
const deps = () => ({
  fetchStates: vi.fn<Fn<"fetchStates">>(async () => ({})),
  broadcast: vi.fn<Fn<"broadcast">>(async () => ({ ok: true, value: { txId: "a".repeat(40) } })),
  onError: vi.fn<Fn<"onError">>(),
  schedule: vi.fn<Fn<"schedule">>(() => undefined),
});

const post = {
  author: { name: "bob", avatarUrl: "", profileUrl: "/@bob" },
  permlink: "p1",
  url: "/@bob/p1",
  title: "p1",
  likeCount: 5,
  replyCount: 0,
  payout: { paidOut: false, milliHbd: 1000 },
};

function Card() {
  return (
    <>
      <DoubleTapLike target={{ author: "bob", permlink: "p1" }} count={5}>
        <p>Some text</p>
        <a href="https://example.com/carol">@carol</a>
      </DoubleTapLike>
      <PostActions post={post} />
    </>
  );
}

function tap(element: Element, pointerType = "touch") {
  fireEvent.pointerDown(element, { pointerType, isPrimary: true, clientX: 40, clientY: 40 });
  fireEvent.pointerUp(element, { pointerType, isPrimary: true, clientX: 41, clientY: 40 });
}

beforeEach(() => {
  Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn() }) as unknown as Animation) as unknown as Element["animate"];
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});

describe("DoubleTapLike", () => {
  it("a double tap likes and shows the large heart; a second double tap never unlikes", async () => {
    await renderWithApp(<Card />, { session: testSession(), likeDeps: deps() });
    const text = screen.getByText("Some text");
    tap(text);
    expect(likeHeart(5).getAttribute("aria-pressed")).toBe("false");
    tap(text);
    expect(likeHeart(6).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-slot="big-heart"]')).not.toBeNull();
    tap(text);
    tap(text);
    expect(likeHeart(6).getAttribute("aria-pressed")).toBe("true");
  });

  it("a single tap does nothing, and taps on a link or with a mouse are left alone", async () => {
    await renderWithApp(<Card />, { session: testSession(), likeDeps: deps() });
    tap(screen.getByText("Some text"));
    expect(likeHeart(5).getAttribute("aria-pressed")).toBe("false");
    const link = screen.getByRole("link", { name: "@carol" });
    tap(link);
    tap(link);
    tap(screen.getByText("Some text"), "mouse");
    tap(screen.getByText("Some text"), "mouse");
    expect(likeHeart(5).getAttribute("aria-pressed")).toBe("false");
  });

  it("a pen's double tap likes like a finger's", async () => {
    await renderWithApp(<Card />, { session: testSession(), likeDeps: deps() });
    const text = screen.getByText("Some text");
    tap(text, "pen");
    tap(text, "pen");
    expect(likeHeart(6).getAttribute("aria-pressed")).toBe("true");
  });

  it("logged out, a double tap opens the login dialog and likes nothing", async () => {
    await renderWithApp(<Card />, { session: null, likeDeps: deps() });
    const text = screen.getByText("Some text");
    tap(text);
    tap(text);
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(document.querySelector('[data-slot="big-heart"]')).toBeNull();
  });
});

describe("acceptsDoubleTap", () => {
  it("lead-image: only the first picture, not a linked one", () => {
    const surface = document.createElement("div");
    surface.innerHTML = '<p>text</p><img id="lead" src="a"><img id="second" src="b"><a href="x"><img id="linked" src="c"></a>';
    expect(acceptsDoubleTap(surface.querySelector("#lead"), surface, "lead-image")).toBe(true);
    expect(acceptsDoubleTap(surface.querySelector("#second"), surface, "lead-image")).toBe(false);
    expect(acceptsDoubleTap(surface.querySelector("p"), surface, "lead-image")).toBe(false);
    const linkedFirst = document.createElement("div");
    linkedFirst.innerHTML = '<a href="x"><img id="linked" src="c"></a>';
    expect(acceptsDoubleTap(linkedFirst.querySelector("#linked"), linkedFirst, "lead-image")).toBe(false);
  });

  it("a picture that opens its post (PictureLink) is a link that still takes a double tap", () => {
    const surface = document.createElement("div");
    surface.innerHTML = '<a data-picture-link href="/@a/p"><img id="picture" src="a"></a><a href="x"><img id="other" src="b"></a>';
    expect(acceptsDoubleTap(surface.querySelector("#picture"), surface, "anywhere")).toBe(true);
    expect(acceptsDoubleTap(surface.querySelector("#other"), surface, "anywhere")).toBe(false);
  });

  it("anywhere: not on a video facade, a player or a button", () => {
    const surface = document.createElement("div");
    surface.innerHTML = '<p>t</p><a data-embed="youtube" href="v"><img src="s"></a><div class="hc-video-frame"><span id="in-player"></span></div><button>b</button>';
    expect(acceptsDoubleTap(surface.querySelector("p"), surface, "anywhere")).toBe(true);
    expect(acceptsDoubleTap(surface.querySelector("img"), surface, "anywhere")).toBe(false);
    expect(acceptsDoubleTap(surface.querySelector("#in-player"), surface, "anywhere")).toBe(false);
    expect(acceptsDoubleTap(surface.querySelector("button"), surface, "anywhere")).toBe(false);
  });
});
