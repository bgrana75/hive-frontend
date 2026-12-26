"use client";

import { useState, type ReactNode } from "react";

import { useRequireLogin } from "@/components/auth/use-require-login";

import { CrossPostDialog, type CrossPostTarget } from "./cross-post-dialog";

export type CrossPostEntry = {
  /** Opens the dialog; logged out, the login dialog first, then the dialog. */
  onOpen: () => void;
  /** The dialog, rendered next to the button. */
  dialog: ReactNode;
};

/**
 * The "Cross-post to community" entry for one post, wired once: login through `requireLogin`, then
 * the dialog (`CrossPostDialog`), mounted only while open. Own posts and others' alike (the
 * convention allows both).
 */
export function useCrossPost(post: CrossPostTarget): CrossPostEntry {
  const requireLogin = useRequireLogin();
  const [open, setOpen] = useState(false);
  return {
    onOpen: requireLogin("crossPost", () => setOpen(true)),
    dialog: open ? <CrossPostDialog post={post} open onOpenChange={setOpen} /> : null,
  };
}
