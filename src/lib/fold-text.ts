/**
 * Text folded for matching typed words against names: lower case, accents and other combining marks
 * removed ("Café São" → "cafe sao"). The in-memory counterpart of the database's `search_fold`
 * (prisma/migrations/20261224080000_content_search), used where a short list is filtered in code
 * (display names, topic tags) rather than by the full-text index.
 */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}+/gu, "").normalize("NFC").toLowerCase();
}
