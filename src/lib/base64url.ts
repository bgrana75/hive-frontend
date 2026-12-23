/**
 * Base64url (RFC 4648 §5, no padding) for ASCII text: the encoding of opaque feed cursors. Pure;
 * runs on the server and in the browser.
 */
export const toBase64Url = (text: string) => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** The text back; throws on input that is not base64url. */
export const fromBase64Url = (text: string) => atob(text.replace(/-/g, "+").replace(/_/g, "/"));
