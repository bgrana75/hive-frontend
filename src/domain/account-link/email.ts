/**
 * The ONE email normalisation rule (docs/AUTH.md §7): the form in which aliases of one mailbox
 * compare equal, so they count as one person. Pure; tested in email.test.ts.
 *
 * - Unicode NFKC, then lower case (compatibility forms such as full-width letters fold to their
 *   plain form: over-merging can only refuse a link, never let a duplicate through);
 * - everything from the first `+` to the `@` removed, for every domain (`name+x@…` → `name@…`);
 * - the domain in its ASCII (punycode) form, without a trailing dot;
 * - Gmail (`gmail.com`, `googlemail.com`): dots in the name removed and the domain unified to
 *   `gmail.com`, because Gmail delivers all those spellings to the same mailbox.
 *
 * Returns null for anything that is not a plausible address (no `@`, empty name or domain,
 * whitespace, a name that is only a `+` tag). The result is stored and unique; it is never shown.
 */
const GMAIL_DOMAINS = new Set(["gmail.com", "googlemail.com"]);

export function normaliseEmail(input: string): string | null {
  const text = input.normalize("NFKC").trim().toLowerCase();
  const at = text.lastIndexOf("@");
  if (at <= 0 || at === text.length - 1 || /\s/.test(text)) return null;
  let name = text.slice(0, at);
  let domain = asciiDomain(text.slice(at + 1));
  if (!domain || name.includes("@")) return null;

  name = name.split("+")[0];
  if (GMAIL_DOMAINS.has(domain)) {
    name = name.replaceAll(".", "");
    domain = "gmail.com";
  }
  return name === "" ? null : `${name}@${domain}`;
}

/** The domain in ASCII form (IDNA, as browsers do), lower case, no trailing dot; null if invalid. */
function asciiDomain(domain: string): string | null {
  const trimmed = domain.replace(/\.$/, "");
  if (trimmed === "" || /[/?#:\\[\]@]/.test(trimmed)) return null;
  try {
    const host = new URL(`http://${trimmed}`).hostname;
    return host.includes(".") || host === trimmed ? host : null;
  } catch {
    return null;
  }
}
