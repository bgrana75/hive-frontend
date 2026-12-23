const names = new Map<string, Intl.DisplayNames>();

/**
 * A language code ("en", "es") as a name in `locale` ("English", "Spanish"); the code itself, upper
 * case, when it is not a language the runtime knows.
 */
export function languageName(code: string, locale: string): string {
  let display = names.get(locale);
  if (!display) {
    display = new Intl.DisplayNames([locale], { type: "language", fallback: "none" });
    names.set(locale, display);
  }
  try {
    return display.of(code) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}
