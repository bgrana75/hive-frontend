"use client";

import { useState } from "react";

import { ShortSlide } from "@/components/video/short-slide";
import { routes } from "@/config/routes";
import { postVideoOf } from "@/domain/post/post-video";
import { toUserRef } from "@/domain/user/user";
import type { ShortVideo } from "@/domain/video/short";

/**
 * One short as the Shorts view shows it, with its player NOT mounted (the still only), so this page
 * loads nothing from 3Speak; the sound switch works. A real short's asset, through the mapper's rule.
 */
export function ShortSlideDemo({ author, caption, still, reference }: { author: string; caption: string; still: string | null; reference: string }) {
  const [muted, setMuted] = useState(true);
  const lead = postVideoOf("https://play.3speak.tv/embed?v=dilshadi4/5u3xu7ku");
  if (!lead) return null;
  const short: ShortVideo = {
    id: 9001,
    author: toUserRef(author),
    permlink: "short-sample",
    url: routes.snap(author, "short-sample"),
    kind: "snap",
    title: "",
    caption,
    video: lead.video,
    stillUrl: still,
    createdAt: "2026-12-19T09:00:00.000Z",
    replyCount: 2,
    likeCount: 7,
    payout: { paidOut: false, milliHbd: 310 },
  };
  return (
    <ShortSlide short={short} reference={reference} active={false} mounted={false} muted={muted} onToggleSound={() => setMuted((value) => !value)} onPrevious={null} onNext={null} />
  );
}
