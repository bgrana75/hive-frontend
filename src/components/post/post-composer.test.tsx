// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ChainResult, SentTransaction } from "@/chain";
import { toCommunityRef } from "@/domain/community/community";
import { renderWithApp, testServerSession, testSession } from "@/test/app-providers";

import { PostComposer } from "./post-composer";

/**
 * The post composer: validation messages, tags through the one normaliser, the operation input
 * both signing routes receive, the pending copy and the redirect after sending, errors in plain
 * words, drafts, and editing. Sending is replaced (submitPostingAction).
 */

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }));
const submit = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/submit" }));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/domain/session/session.actions", () => ({}));
vi.mock("@/domain/signing/posting.actions", () => ({ signPosting: vi.fn(), recordPosting: vi.fn() }));
vi.mock("@/domain/signing/posting.chain", () => ({ submitPostingAction: submit }));
vi.mock("@/domain/vote/vote.actions", () => ({ loadVoteContext: vi.fn(), saveVotePreferences: vi.fn() }));
vi.mock("@/domain/content/content.actions", () => ({ previewBody: vi.fn() }));
vi.mock("@/domain/community/community.actions", () => ({
  findCommunities: vi.fn(async () => ({ success: true, data: [{ ...toCommunityRef("hive-193552", "Travel Hive"), subscribers: 1200 }] })),
}));
vi.mock("@/chain", async () => (await import("@/test/chain-mock")).chainMock);
const drafts = vi.hoisted(() => ({
  saveDraftAction: vi.fn(),
  loadDraft: vi.fn(async () => ({ success: true, data: null })),
  deleteDraftAction: vi.fn(async () => ({ success: true, data: undefined })),
  loadDraftList: vi.fn(async () => ({ success: true, data: [] })),
  renameTemplateAction: vi.fn(),
}));
vi.mock("@/domain/draft/draft.actions", () => drafts);

/** The device copies of new-post drafts for alice (draft-device-store.ts). */
const deviceCopies = () =>
  Object.keys(window.localStorage)
    .filter((key) => key.startsWith("post-draft:alice:"))
    .map((key) => JSON.parse(window.localStorage.getItem(key) ?? "null"));

const OK: ChainResult<SentTransaction> = { ok: true, value: { txId: "a".repeat(40), recorded: true } };

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  submit.mockReset();
  submit.mockResolvedValue(OK);
  router.push.mockReset();
  drafts.saveDraftAction.mockReset();
  drafts.saveDraftAction.mockResolvedValue({ success: true, data: { updatedAt: new Date().toISOString() } });
});

async function fill(user: ReturnType<typeof userEvent.setup>, { title = "My trip", body = "Day one", tags = ["Travel"] } = {}) {
  if (title) await user.type(screen.getByRole("textbox", { name: /Title/ }), title);
  if (body) await user.type(screen.getByRole("textbox", { name: "Body" }), body);
  for (const tag of tags) await user.type(screen.getByRole("textbox", { name: /Tags/ }), `${tag}{Enter}`);
}

describe("creating a post", () => {
  it("says what is missing and sends nothing", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await user.type(screen.getByRole("textbox", { name: "Body" }), "Only a body");
    await user.click(screen.getByRole("button", { name: "Post" }));
    expect(screen.getByText("Add a title.")).toBeTruthy();
    expect(screen.getByText("Add at least one tag: it is the post's topic.")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Check the highlighted fields.");
    expect(submit).not.toHaveBeenCalled();
  });

  it("normalises tags and explains the ones it refuses", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    const tags = screen.getByRole("textbox", { name: /Tags/ });
    await user.type(tags, "#Street Photography,{Enter}");
    expect(screen.getByText("street")).toBeTruthy();
    expect(screen.getByText("photography")).toBeTruthy();
    await user.type(tags, "hive-193552{Enter}");
    expect(screen.getByText("That is a community: choose it under “Community”.")).toBeTruthy();
    await user.clear(tags);
    await user.type(tags, "café{Enter}");
    expect(screen.getByText("Tags use lower-case letters, digits and hyphens.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Remove street" }));
    expect(screen.queryByText("street")).toBeNull();
  });

  it("sends a root post filed under its first tag, keeps a pending copy and opens the post's page", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await fill(user, { tags: ["Travel", "photo"] });
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(router.push).toHaveBeenCalled());
    const [session, action, input] = submit.mock.calls[0];
    expect(session).toMatchObject({ account: "alice", signing: "wallet" });
    expect(action).toBe("post");
    expect(input).toMatchObject({ mode: "create", title: "My trip", body: "Day one", tags: ["travel", "photo"], community: null, category: "travel", showOnBlog: false });
    expect(input.permlink).toMatch(/^my-trip-[a-z0-9]+$/);
    const url = `/@alice/${input.permlink}`;
    expect(router.push).toHaveBeenCalledWith(url);
    const pending = JSON.parse(window.sessionStorage.getItem(`pending-post:${url}`) ?? "null");
    expect(pending).toMatchObject({ mode: "create", title: "My trip", digest: expect.stringMatching(/^[0-9a-f]{64}$/), draftId: expect.any(String) });
    // The device copy goes at once; the server copy is deleted only once the post is on chain (pending-post.tsx).
    expect(deviceCopies()).toEqual([]);
    expect(drafts.deleteDraftAction).not.toHaveBeenCalled();
  });

  it("Community lists the author's joined communities (from the joined store) after No community, and keeps a preselected one", async () => {
    const user = userEvent.setup();
    const fetchJoined = vi.fn(async () => [
      { ...toCommunityRef("hive-100002", "Zoo Keepers"), subscribers: 10 },
      { ...toCommunityRef("hive-100001", "Bird Watchers"), subscribers: 20 },
    ]);
    await renderWithApp(<PostComposer mode="create" account="alice" community={toCommunityRef("hive-193552", "Travel Hive")} />, {
      session: testSession(),
      postingDeps: { joined: { fetchJoined } },
    });
    expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("Travel Hive");
    await user.click(screen.getByRole("button", { name: "Show communities" }));
    await waitFor(async () =>
      expect((await screen.findAllByRole("option")).map((option) => option.querySelector(".font-medium")?.textContent)).toEqual([
        "No community",
        "Travel Hive",
        "Bird Watchers",
        "Zoo Keepers",
      ]),
    );
    expect(fetchJoined).toHaveBeenCalledTimes(1);
  });

  // Owner's report (2026-12-25): on an empty form, choosing a community not joined went back to the null choice.
  it("on an empty form, a searched community (not joined) stays chosen and is the post's community", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession(), postingDeps: { joined: { fetchJoined: async () => [] } } });
    const picker = screen.getByRole<HTMLInputElement>("combobox");
    expect(picker.value).toBe("No community");
    await user.click(picker);
    await user.keyboard("trav");
    await user.click(await screen.findByRole("option", { name: /Travel Hive/ }));
    await waitFor(() => expect(picker.value).toBe("Travel Hive"));
    await fill(user, { tags: [] });
    expect(picker.value).toBe("Travel Hive");
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][2]).toMatchObject({ community: "hive-193552", category: "hive-193552" });
  });

  it("a server-signing session goes through the same switch (no wallet), and a community post is filed under the community", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" community={toCommunityRef("hive-193552", "Travel Hive")} />, { session: testServerSession() });
    expect(screen.getByRole<HTMLInputElement>("combobox").value).toBe("Travel Hive");
    await fill(user, { tags: [] });
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    const [session, action, input] = submit.mock.calls[0];
    expect(session).toMatchObject({ signing: "server" });
    expect(action).toBe("post");
    expect(input).toMatchObject({ community: "hive-193552", category: "hive-193552", tags: [], showOnBlog: true });
  });

  it("shows the chain's refusal in plain words, keeps the text, and retries with the same permlink", async () => {
    const user = userEvent.setup();
    submit.mockResolvedValueOnce({ ok: false, error: "post-interval" });
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Post" }));
    expect(await screen.findByText("Hive allows one new post every 5 minutes, so your post was not sent. Try again in a few minutes.")).toBeTruthy();
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Body" }).value).toBe("Day one");
    expect(router.push).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(submit.mock.calls[1][2].permlink).toBe(submit.mock.calls[0][2].permlink);
  });

  it("moves the draft kept before server drafts into a draft, saves it, and New post starts blank without losing it", async () => {
    window.localStorage.setItem(
      "draft:post:new:alice",
      JSON.stringify({ body: JSON.stringify({ title: "Half done", body: "Some text", tags: ["travel"], community: null }), at: Date.now() }),
    );
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe("Half done");
    expect(window.localStorage.getItem("draft:post:new:alice")).toBeNull();
    await waitFor(() => expect(drafts.saveDraftAction).toHaveBeenCalledWith(expect.objectContaining({ kind: "draft", title: "Half done", body: "Some text" })));
    await waitFor(() => expect(screen.getByText("Draft saved")).toBeTruthy());
    await user.click(screen.getByRole("button", { name: "New post" }));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe("");
    expect(deviceCopies()).toMatchObject([{ content: { title: "Half done" } }]);
    expect(drafts.deleteDraftAction).not.toHaveBeenCalled();
  });

  it("a failed save says the draft is kept on this device", async () => {
    drafts.saveDraftAction.mockResolvedValue({ success: false, error: "not-logged-in" });
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Offline");
    await user.tab();
    await waitFor(() => expect(screen.getByText("Couldn't save to your account — kept on this device")).toBeTruthy());
    expect(deviceCopies()).toMatchObject([{ content: { title: "Offline" }, savedAt: null }]);
  });

  it("starts a new post from a template in the URL: its fields, nothing saved until a change", async () => {
    const template = { id: "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10", kind: "template" as const, name: "Weekly", title: "Week #", body: "## Photos", tags: ["photography"], community: null, cover: null, showOnBlog: true, updatedAt: new Date().toISOString() };
    await renderWithApp(<PostComposer mode="create" account="alice" template={template} />, { session: testSession() });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe("Week #");
    expect(screen.getByText("photography")).toBeTruthy();
    expect(drafts.saveDraftAction).not.toHaveBeenCalled();
  });

  it("opens a draft chosen from the drafts list", async () => {
    const draft = { id: "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10", kind: "draft" as const, name: null, title: "From the list", body: "Text", tags: ["travel"], community: null, cover: null, showOnBlog: true, updatedAt: new Date().toISOString() };
    drafts.loadDraft.mockResolvedValueOnce({ success: true, data: draft } as never);
    await renderWithApp(<PostComposer mode="create" account="alice" draft={draft} />, { session: testSession() });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe("From the list");
    expect(screen.getByText("Draft saved")).toBeTruthy();
  });
});

describe("Also show on my blog", () => {
  const checkbox = () => screen.getByRole("checkbox", { name: "Also show on my blog" });
  const checked = () => checkbox().getAttribute("aria-checked") === "true";
  const disabled = () => checkbox().getAttribute("aria-disabled") === "true" || checkbox().hasAttribute("data-disabled");

  it("with no community it is on and cannot be changed (a blog post is always on the blog), with a hint", async () => {
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    expect(checked()).toBe(true);
    expect(disabled()).toBe(true);
    expect(screen.getByText("A post outside communities is always on your blog.")).toBeTruthy();
  });

  it("with a community it is on by default and the author's choice; off sends a community post only", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" community={toCommunityRef("hive-193552", "Travel Hive")} />, { session: testSession() });
    expect(checked()).toBe(true);
    expect(disabled()).toBe(false);
    expect(screen.getByText("The post goes to the community and also appears on your blog, as on other Hive apps.")).toBeTruthy();
    await user.click(checkbox());
    expect(checked()).toBe(false);
    await fill(user, { tags: [] });
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][2]).toMatchObject({ community: "hive-193552", showOnBlog: false });
  });

  it("choosing No community again puts it back on, and the community's own choice comes back with it", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" community={toCommunityRef("hive-193552", "Travel Hive")} />, {
      session: testSession(),
      postingDeps: { joined: { fetchJoined: async () => [] } },
    });
    await user.click(checkbox());
    await user.click(screen.getByRole("button", { name: "Show communities" }));
    await user.click(await screen.findByRole("option", { name: /No community/ }));
    await waitFor(() => expect(checked()).toBe(true));
    expect(disabled()).toBe(true);
    await user.click(screen.getByRole("button", { name: "Show communities" }));
    await user.click(await screen.findByRole("option", { name: /Travel Hive/ }));
    await waitFor(() => expect(checked()).toBe(false));
  });

  it("the draft keeps the choice, even on a form with nothing written yet", async () => {
    const user = userEvent.setup();
    const { unmount } = await renderWithApp(<PostComposer mode="create" account="alice" community={toCommunityRef("hive-193552", "Travel Hive")} />, { session: testSession() });
    await user.click(checkbox());
    expect(checked()).toBe(false);
    // Nothing written: nothing stored, but the form keeps the choice.
    expect(deviceCopies()).toEqual([]);
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Half");
    expect(deviceCopies()).toMatchObject([{ content: { title: "Half", community: { name: "hive-193552" }, showOnBlog: false } }]);
    unmount();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ }).value).toBe("Half");
    expect(checked()).toBe(false);
  });

  it("an older draft without the choice gets the default (on)", async () => {
    window.localStorage.setItem(
      "draft:post:new:alice",
      JSON.stringify({ body: JSON.stringify({ title: "Old", body: "Text", tags: [], community: { name: "hive-193552", title: "Travel Hive" } }), at: Date.now() }),
    );
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    expect(checked()).toBe(true);
  });

  it("is not offered when editing (a published post's blog presence is a reblog)", async () => {
    const post = { permlink: "trip", title: "Trip", body: "Text", tags: [], category: "hive-193552", community: toCommunityRef("hive-193552", "Travel Hive"), cover: null };
    await renderWithApp(<PostComposer mode="edit" account="alice" post={post} />, { session: testSession() });
    expect(screen.queryByRole("checkbox", { name: "Also show on my blog" })).toBeNull();
  });
});

describe("the cover image", () => {
  const one = "https://images.hive.blog/one.jpg";
  const two = "https://images.hive.blog/two.jpg";

  it("is hidden with fewer than two pictures; with two, the chosen one is sent as the cover", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await fill(user, { body: "" });
    await user.click(screen.getByRole("textbox", { name: "Body" }));
    await user.paste(`Intro ![](${one})`);
    expect(screen.queryByRole("radiogroup", { name: "Cover image" })).toBeNull();
    await user.paste(` and ![](${two})`);
    const group = screen.getByRole("radiogroup", { name: "Cover image" });
    expect(screen.getByRole("radio", { name: "Image 1 of 2" }).getAttribute("aria-checked")).toBe("true");
    // Arrow keys move the choice, as in any radio group.
    screen.getByRole("radio", { name: "Image 1 of 2" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Image 2 of 2" }).getAttribute("aria-checked")).toBe("true");
    expect(group).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][2]).toMatchObject({ cover: two });
  });

  it("sends no cover when the first picture stays chosen (the default)", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="create" account="alice" />, { session: testSession() });
    await fill(user, { body: "" });
    await user.click(screen.getByRole("textbox", { name: "Body" }));
    await user.paste(`![](${one}) ![](${two})`);
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][2]).toMatchObject({ cover: null });
  });

  it("editing keeps the post's current cover chosen", async () => {
    const post = { permlink: "trip", title: "Trip", body: `![](${one}) ![](${two})`, tags: ["travel"], category: "travel", community: null, cover: two };
    await renderWithApp(<PostComposer mode="edit" account="alice" post={post} />, { session: testSession() });
    expect(screen.getByRole("radio", { name: "Image 2 of 2" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("editing a post", () => {
  const post = { permlink: "old_style.permlink", title: "Old title", body: "Old body", tags: ["travel"], category: "life", community: null, cover: null };

  it("is the same form, prefilled, with its place fixed; it sends an edit with the same permlink and category", async () => {
    const user = userEvent.setup();
    await renderWithApp(<PostComposer mode="edit" account="alice" post={post} />, { session: testSession() });
    expect(screen.getByRole("heading", { name: "Edit your post" })).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("A post stays where it was posted.")).toBeTruthy();
    const title = screen.getByRole<HTMLInputElement>("textbox", { name: /Title/ });
    await user.clear(title);
    await user.type(title, "New title");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    const [, action, input] = submit.mock.calls[0];
    expect(action).toBe("editPost");
    expect(input).toEqual({ cover: null, mode: "edit", permlink: "old_style.permlink", title: "New title", body: "Old body", tags: ["travel"], community: null, category: "life" });
    expect(router.push).toHaveBeenCalledWith("/@alice/old_style.permlink");
  });
  it("a video post keeps its video and its thumbnail as the default cover; the text edited is the caption", async () => {
    const user = userEvent.setup();
    const video = { asset: "abc123", thumbnail: "https://images.hive.blog/p/thumb.jpg", duration: 61 };
    await renderWithApp(<PostComposer mode="edit" account="alice" post={{ ...post, body: "Caption", video }} />, { session: testSession() });
    expect(screen.queryByRole("button", { name: "Upload a video" })).toBeNull(); // an edit cannot add or swap a video
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][2]).toMatchObject({ mode: "edit", body: "Caption", video, cover: null });
  });
});
