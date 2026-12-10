import { encode } from "uqr";

interface QrCodeProps {
  value: string;
  label: string;
  className?: string;
}

/**
 * A QR code drawn on this device (uqr encodes it; nothing is sent anywhere). Always dark modules on white with a quiet
 * zone, also in dark mode, so phone cameras read it.
 */
export function QrCode({ value, label, className }: QrCodeProps) {
  const { size, data } = encode(value, { ecc: "M", border: 2 });
  const d = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className={className}>
      <rect width={size} height={size} fill="#ffffff" />
      <path d={d} fill="#000000" />
    </svg>
  );
}
