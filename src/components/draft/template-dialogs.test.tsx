// @vitest-environment jsdom
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { DraftServer } from "@/components/post/use-post-draft";
import type { Draft, DraftContent } from "@/domain/draft/draft";
import { draftSummaryOf } from "@/domain/draft/draft";
import { renderWithIntl } from "@/test/render";

import { ComposerTemplatesMenu } from "./template-dialogs";

/** Templates in the composer: start from one (straight in when empty, a new post over written text), save one (named, capped). */

vi.mock("@/domain/draft/draft.actions", () => ({}));
vi.mock("@/components/ui/toast", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const TEMPLATE: Draft = { id: "0b8f7c1e-3f55-4a51-9d0e-6f1c2b7a9e10", kind: "template", name: "Weekly", title: "Week #", body: "## Photos", tags: ["photography"], community: null, cover: null, showOnBlog: true, updatedAt: "2026-12-28T10:00:00.000Z" };
const CONTENT: DraftContent = { title: "Mine", body: "Written", tags: [], community: null, cover: "https://x/y.jpg", showOnBlog: true };

function server(change: Partial<Record<keyof DraftServer, unknown>> = {}) {
  return {
    save: vi.fn(async () => ({ success: true, data: { updatedAt: "2026-12-28T10:00:00.000Z" } })),
    load: vi.fn(async () => ({ success: true, data: TEMPLATE })),
    remove: vi.fn(),
    list: vi.fn(async () => ({ success: true, data: [draftSummaryOf(TEMPLATE)] })),
    ...change,
  } as unknown as DraftServer & { save: ReturnType<typeof vi.fn>; list: ReturnType<typeof vi.fn> };
}

async function openMenu(user: ReturnType<typeof userEvent.setup>, item: string) {
  await user.click(screen.getByRole("button", { name: "Templates" }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

describe("Start from a template", () => {
  it("goes straight into an empty form", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank server={server()} onStart={onStart} />);
    await openMenu(user, "Start from a template");
    await user.click(await screen.findByRole("button", { name: /Weekly/ }));
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ title: "Week #", body: "## Photos", tags: ["photography"] }), false));
    expect(onStart.mock.calls[0][0]).not.toHaveProperty("id");
  });

  it("over written text it asks, then starts a new post (what was written stays a draft)", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank={false} server={server()} onStart={onStart} />);
    await openMenu(user, "Start from a template");
    await user.click(await screen.findByRole("button", { name: /Weekly/ }));
    expect(onStart).not.toHaveBeenCalled();
    expect(screen.getByText("“Weekly” starts a new post. What you wrote stays in your drafts.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Start new post" }));
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(expect.objectContaining({ title: "Week #" }), true));
  });

  it("says when there are none, and offers a retry when the list fails", async () => {
    const user = userEvent.setup();
    const failing = server({ list: vi.fn().mockResolvedValueOnce({ success: false, error: "failed" }).mockResolvedValueOnce({ success: true, data: [] }) });
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank server={failing} onStart={vi.fn()} />);
    await openMenu(user, "Start from a template");
    expect(await screen.findByText("Your templates could not load")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/No templates yet/)).toBeTruthy();
  });
});

describe("Save as template", () => {
  it("asks for a name, then saves the form as a new template (no cover)", async () => {
    const user = userEvent.setup();
    const api = server();
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank={false} server={api} onStart={vi.fn()} />);
    await openMenu(user, "Save as template");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(screen.getByText("Give the template a name.")).toBeTruthy();
    expect(api.save).not.toHaveBeenCalled();
    await user.type(screen.getByRole("textbox", { name: /Template name/ }), "My skeleton");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    await waitFor(() => expect(api.save).toHaveBeenCalledWith(expect.objectContaining({ kind: "template", name: "My skeleton", title: "Mine", body: "Written", cover: null })));
  });

  it("says when the templates are full", async () => {
    const user = userEvent.setup();
    const api = server({ save: vi.fn(async () => ({ success: false, error: "full" })) });
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank={false} server={api} onStart={vi.fn()} />);
    await openMenu(user, "Save as template");
    await user.type(screen.getByRole("textbox", { name: /Template name/ }), "One more");
    await user.click(screen.getByRole("button", { name: "Save template" }));
    expect(await screen.findByText(/You have 20 templates/)).toBeTruthy();
  });

  it("is not offered on an empty form", async () => {
    const user = userEvent.setup();
    await renderWithIntl(<ComposerTemplatesMenu content={CONTENT} blank server={server()} onStart={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Templates" }));
    const item = await screen.findByRole("menuitem", { name: "Save as template" });
    expect(item.getAttribute("aria-disabled") === "true" || item.hasAttribute("data-disabled")).toBe(true);
  });
});
