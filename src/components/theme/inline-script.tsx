"use client";

/**
 * An inline script that runs during HTML parsing on a full page load and is inert afterwards.
 * Rendered as text/plain on the client so React does not warn about <script> tags; the type
 * mismatch is expected (Next.js guide "Preventing flash before hydration").
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
