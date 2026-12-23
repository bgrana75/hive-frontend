/** SHA-256 of a text (UTF-8) as 64 lower-case hex characters, through Web Crypto: the same in the browser and on the server. */
export async function sha256Hex(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A `sha256Hex` result. */
export const SHA256_HEX = /^[0-9a-f]{64}$/;
