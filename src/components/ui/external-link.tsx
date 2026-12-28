import type { ReactNode } from "react";

/**
 * A link to another site that a user gave us (a profile's website, a witness's announcement): new
 * tab, `nofollow ugc` so it passes no ranking, no opener or referrer. The installed app opens it in
 * the system browser (`StandaloneLinks`). Truncates in a tight row.
 */
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} rel="nofollow ugc noopener noreferrer" target="_blank" className="focus-ring min-w-0 truncate rounded-sm text-foreground hover:underline">
      {children}
    </a>
  );
}
