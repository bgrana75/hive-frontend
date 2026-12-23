"use client";

import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";

import { EMBED_PROVIDER_NAMES, embedPlayerUrl, isEmbedProvider } from "@/domain/content/embed";

export type RenderedBodyProps = {
  /** Sanitised HTML from the one content renderer (PostDetail.bodyHtml, Comment.bodyHtml). Never raw text. */
  html: string;
  /** Long-form post typography, the smaller comment size, a snap (between the two, X-like), or the small sidebar size (`compact`). */
  variant?: "post" | "comment" | "snap" | "compact";
};

/**
 * A post's or comment's body. The HTML was rendered and sanitised on the server
 * (src/domain/content/content-renderer.ts); this only shows it, styled by `.hive-content`, and
 * turns a video facade into its player when the reader clicks it (click to load: no third-party
 * request before that). The player URL is rebuilt from the provider and id, never taken from the HTML.
 */
export function RenderedBody({ html, variant = "post" }: RenderedBodyProps) {
  const t = useTranslations("Content");

  const loadEmbed = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return;
    const facade = event.target.closest<HTMLAnchorElement>("a[data-embed]");
    if (!facade || !event.currentTarget.contains(facade)) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const provider = facade.dataset.embed;
    if (!isEmbedProvider(provider)) return;
    const src = embedPlayerUrl(provider, facade.dataset.embedId ?? "");
    if (src === null) return;
    event.preventDefault();
    const frame = document.createElement("div");
    frame.className = "hc-embed-frame";
    const iframe = document.createElement("iframe");
    iframe.src = src;
    iframe.title = t("videoPlayer", { provider: EMBED_PROVIDER_NAMES[provider] });
    iframe.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups");
    frame.append(iframe);
    facade.replaceWith(frame);
    iframe.focus();
  };

  return (
    // The click handler only upgrades links inside, which work by keyboard already (Enter clicks them).
    <div
      className="hive-content"
      data-variant={variant}
      onClick={loadEmbed}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
