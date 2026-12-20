const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const BASE = BigInt(58);
const ZERO = BigInt(0);

/** Base58 (Bitcoin alphabet) of a string's UTF-8 bytes. Leading zero bytes become leading "1"s. */
export function base58(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let value = ZERO;
  for (const byte of bytes) value = (value << BigInt(8)) | BigInt(byte);
  let encoded = "";
  while (value > ZERO) {
    encoded = ALPHABET[Number(value % BASE)] + encoded;
    value /= BASE;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded = "1" + encoded;
  }
  return encoded;
}
