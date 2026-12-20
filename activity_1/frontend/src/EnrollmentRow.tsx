import { isOwing, owedOf } from "./enrollments";
import { count } from "./format";
import { Marks } from "./Marks";
import type { Enrollment, MarkOptions } from "./types";

interface Props {
  enrollment: Enrollment;
  selected: boolean;
  changed: boolean;
  marks: MarkOptions;
  onPick: () => void;
}

export function EnrollmentRow({ enrollment, selected, changed, marks, onPick }: Props) {
  const id = enrollment.enrollment_id;
  const className = ["enrollment", enrollment.status === "Cancelled" && "cancelled", selected && "selected", changed && "changed"]
    .filter(Boolean).join(" ");
  return (
    <tr role="row" id={`row-${id}`} className={className} onClick={onPick}>
      <td role="cell" className="c-name">
        <button type="button" className="pick" aria-pressed={selected}>
          {enrollment.student_name}
          <small>{`${id}, ${enrollment.email}`}</small>
        </button>
      </td>
      <td role="cell" className="c-course">{enrollment.course}</td>
      <td role="cell" className="c-paid num">{count(enrollment.fee_paid)}</td>
      <td role="cell" className="c-marks"><Marks enrollment={enrollment} {...marks} /></td>
      <td role="cell" className="c-status">
        <b>{enrollment.status}</b>
        {isOwing(enrollment) && <span className="owed">Owes {count(owedOf(enrollment))}</span>}
      </td>
    </tr>
  );
}

const SKELETON_COLUMNS = ["c-name", "c-course", "c-paid", "c-marks"];

/** Grey placeholder rows while the first load is on its way. */
export function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 8 }, (_, row) => (
        <tr key={row} className="skeleton" aria-hidden="true">
          {SKELETON_COLUMNS.map((name) => <td key={name} className={name}><i /></td>)}
          <td className="c-status" />
        </tr>
      ))}
    </>
  );
}
