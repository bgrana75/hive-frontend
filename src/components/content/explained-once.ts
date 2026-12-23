/**
 * "Shown once" explanations (before a first downvote, a first reblog): whether the viewer already
 * confirmed one, remembered in this browser's localStorage under its own key. Browser only.
 */

export function explainedOnce(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function markExplainedOnce(key: string): void {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // Private mode: the explanation shows again next time, which is harmless.
  }
}
