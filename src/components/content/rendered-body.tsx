"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";

import { embedName, embedPlayerUrl, isEmbedProvider } from "@/domain/content/embed";

import { VideoPlayer } from "./video-player";

export type RenderedBodyProps = {
  /** Sanitised HTML from the one content renderer (PostDetail.bodyHtml, Comment.bodyHtml). Never raw text. */
  html: string;
  /** Long-form post typography, the smaller comment size, a snap (between the two, X-like), or the small sidebar size (`compact`). */
  variant?: "post" | "comment" | "snap" | "compact";
};

/** A video file the reader started: the frame that replaced its facade, and what plays in it. */
type StartedVideo = { key: number; frame: HTMLElement; src: string; name: string };

/**
 * A post's or comment's body. The HTML was rendered and sanitised on the server
 * (src/domain/content/content-renderer.ts); this only shows it, styled by `.hive-content`, and
 * turns a video facade into its player when the reader clicks it (click to load: no third-party
 * request before that). The player URL is rebuilt from the provider and id, never taken from the
 * HTML. YouTube and 3Speak play in their iframe; video files in the shared VideoPlayer, mounted in
 * place of the facade. The cached HTML holds no words of the site's own (docs/I18N.md §3), so each
 * facade gets its accessible name here, in the reader's language.
 */
export function RenderedBody({ html, variant = "post" }: RenderedBodyProps) {
  const t = useTranslations("Content");
  const [videos, setVideos] = useState<StartedVideo[]>([]);
  const nextKey = useRef(0);
  // New HTML replaces the started players' frames: forget them.
  const [shownHtml, setShownHtml] = useState(html);
  if (html !== shownHtml) {
    setShownHtml(html);
    setVideos([]);
  }

  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const facade of body.current?.querySelectorAll<HTMLAnchorElement>("a[data-embed]") ?? []) {
      const provider = facade.dataset.embed;
      const name = isEmbedProvider(provider) ? embedName(provider, facade.dataset.embedId ?? "") : "";
      if (name) facade.setAttribute("aria-label", t("playVideo", { provider: name }));
    }
    // The link to the video's own site holds only the provider's name in the cached HTML.
    for (const source of body.current?.querySelectorAll<HTMLAnchorElement>("a.hc-embed-source:not([data-worded])") ?? []) {
      source.textContent = t("openOn", { provider: source.textContent ?? "" });
      source.dataset.worded = "";
    }
  }, [shownHtml, t]);

  const loadEmbed = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return;
    const facade = event.target.closest<HTMLAnchorElement>("a[data-embed]");
    if (!facade || !event.currentTarget.contains(facade)) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const provider = facade.dataset.embed;
    if (!isEmbedProvider(provider)) return;
    const id = facade.dataset.embedId ?? "";
    const src = embedPlayerUrl(provider, id);
    if (src === null) return;
    event.preventDefault();
    const name = embedName(provider, id);
    if (provider === "video") {
      const frame = document.createElement("div");
      frame.className = "hc-video-frame";
      facade.replaceWith(frame);
      const key = nextKey.current++;
      setVideos((started) => [...started, { key, frame, src, name }]);
      return;
    }
    const frame = document.createElement("div");
    frame.className = "hc-embed-frame";
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.title = t("videoPlayer", { provider: name });
    iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
    frame.append(iframe);
    facade.replaceWith(frame);
    iframe.focus();
  };

  return (
    <>
      {/* The click handler only upgrades links inside, which work by keyboard already (Enter clicks them). */}
      <div ref={body} className="hive-content" data-variant={variant} onClick={loadEmbed} dangerouslySetInnerHTML={{ __html: html }} />
      {videos.map((video) => createPortal(<VideoPlayer src={video.src} name={video.name} autoPlay />, video.frame, video.key))}
    </>
  );
}
