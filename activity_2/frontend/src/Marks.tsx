// Unit marks: one mark is one unit, until a row needs a bigger scale.
import type { ReactElement } from "react";
import { count } from "./format";
import type { MarkOptions, Product } from "./types";

const MARK = { width: 11, pitch: 14, height: 24, top: 7, most: 25, lineGap: 4 };

/** Units per mark: the smallest of 1, 2, 5, 10, 20, 50, 100... that fits the row. */
function scaleFor(most: number): number {
  for (let power = 1; ; power *= 10) {
    for (const step of [1, 2, 5]) if (most / (step * power) <= MARK.most) return step * power;
  }
}

function segments(from: number, to: number, scale: number, line: number, className: string): ReactElement[] {
  const out: ReactElement[] = [];
  for (let i = Math.floor(from / scale); from < to && i * scale < to; i++) {
    const base = i * scale;
    const start = Math.max(from, base);
    const end = Math.min(to, base + scale);
    const shift = line > 0 && base >= line ? MARK.lineGap : 0; // room for the reorder line
    const x = i * MARK.pitch + ((start - base) / scale) * MARK.width + shift;
    const width = Math.max(((end - start) / scale) * MARK.width, 1.5);
    out.push(
      <rect key={`${className}-${i}`} className={className} x={x.toFixed(2)} y={MARK.top} width={width.toFixed(2)} height={MARK.height} />,
    );
  }
  return out;
}

export function Marks({ product, to, from }: { product: Product } & MarkOptions) {
  const now = product.quantity;
  const line = product.reorder_level;
  const other = to ?? from ?? now;
  const most = Math.max(now, line, other);
  const scale = scaleFor(most);

  const solid = Math.min(now, other);
  const top = Math.max(now, other);
  const kind = to !== undefined ? "pending" : from !== undefined && from > now ? "left" : "arrived";

  let lineX: string | null = null;
  if (line > 0) {
    const whole = Math.floor(line / scale);
    const part = line / scale - whole;
    lineX = (whole * MARK.pitch + (part ? part * MARK.width : 0.5)).toFixed(2);
  }
  const width = Math.max(Math.ceil(most / scale) * MARK.pitch + 6, 8);

  return (
    <>
      <svg className="marks" width={width} height={38} viewBox={`0 0 ${width} 38`} aria-hidden="true">
        {segments(0, solid, scale, line, "unit")}
        {segments(solid, top, scale, line, `unit ${kind}`)}
        {segments(top, line, scale, line, "unit missing")}
        {lineX && <path className="line-halo" d={`M${lineX} 0V38`} />}
        {lineX && <path className="line" d={`M${lineX} 0V38`} />}
      </svg>
      {scale > 1 && <small className="scale">1 mark = {count(scale)} units</small>}
      <span className="sr">Reorder level {count(line)}</span>
    </>
  );
}
