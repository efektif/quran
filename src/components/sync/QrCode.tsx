import { encode } from "uqr";

/** Always dark on white, whatever the theme: many scanners refuse inverted codes. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { data, size } = encode(value, { ecc: "L", border: 4 });
  const path = data
    .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")))
    .join("");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="mx-auto block h-auto w-full max-w-72 rounded-sm bg-white"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
