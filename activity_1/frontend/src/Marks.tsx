// Fee marks: one mark is 1,000 paid, and the line is the full course fee.
import type { ReactElement } from "react";
import { feeOf } from "./enrollments";
import { count } from "./format";
import type { Enrollment, MarkOptions } from "./types";

const MARK = { width: 11, pitch: 14, height: 24, top: 7, scale: 1000 };

function segments(from: number, to: number, className: string): ReactElement[] {
  const out: ReactElement[] = [];
  const { scale } = MARK;
  for (let i = Math.floor(from / scale); from < to && i * scale < to; i++) {
    const base = i * scale;
    const start = Math.max(from, base);
    const end = Math.min(to, base + scale);
    const x = i * MARK.pitch + ((start - base) / scale) * MARK.width;
    const width = Math.max(((end - start) / scale) * MARK.width, 1.5);
    out.push(
      <rect key={`${className}-${i}`} className={className} x={x.toFixed(2)} y={MARK.top} width={width.toFixed(2)} height={MARK.height} />,
    );
  }
  return out;
}

export function Marks({ enrollment, to, from }: { enrollment: Enrollment } & MarkOptions) {
  const paid = enrollment.fee_paid;
  const fee = feeOf(enrollment);
  const other = to ?? from ?? paid;
  const solid = Math.min(paid, other);
  const top = Math.max(paid, other);
  const kind = to !== undefined ? "pending" : from !== undefined && from > paid ? "left" : "arrived";

  const whole = Math.floor(fee / MARK.scale);
  const part = fee / MARK.scale - whole;
  const lineX = (part ? whole * MARK.pitch + part * MARK.width + 1.5 : whole * MARK.pitch - 1.5).toFixed(2);
  const width = Math.max(Math.ceil(Math.max(fee, top) / MARK.scale) * MARK.pitch + 6, 8);

  return (
    <>
      <svg className="marks" width={width} height={38} viewBox={`0 0 ${width} 38`} aria-hidden="true">
        {segments(0, solid, "unit")}
        {segments(solid, top, `unit ${kind}`)}
        {segments(top, fee, "unit missing")}
        <path className="line-halo" d={`M${lineX} 0V38`} />
        <path className="line" d={`M${lineX} 0V38`} />
      </svg>
      <span className="sr">Course fee {count(fee)}</span>
    </>
  );
}
