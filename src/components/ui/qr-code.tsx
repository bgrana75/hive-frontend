import { renderSVG } from "uqr";

export type QrCodeProps = {
  /** The text to encode (e.g. a `has://` link). */
  value: string;
  /** Accessible description of what scanning it does. */
  label: string;
};

/**
 * A QR code, drawn by `uqr` as an SVG image: dark modules on a light quiet zone in every theme,
 * because scanners need that contrast (the colours are the library's defaults, not theme tokens).
 * 220px, square, rounded like other images.
 */
export function QrCode({ value, label }: QrCodeProps) {
  const svg = renderSVG(value, { border: 2 });
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a generated data URI, nothing to optimise
    <img
      data-slot="qr-code"
      src={`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`}
      alt={label}
      width={220}
      height={220}
      className="size-55 rounded-lg"
    />
  );
}
