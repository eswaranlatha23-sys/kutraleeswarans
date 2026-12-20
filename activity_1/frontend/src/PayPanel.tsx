import type { FormEvent, ReactNode } from "react";
import { Change } from "./Change";
import { feeOf, owedOf, previewPayment } from "./enrollments";
import { count } from "./format";
import type { Enrollment, Message, SavedResult } from "./types";

interface Props {
  enrollment: Enrollment;
  amount: string;
  markComplete: boolean;
  result: SavedResult | null;
  message: Message;
  busyLabel: string | null;
  onAmount: (text: string) => void;
  onMarkComplete: (on: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onComplete: () => void;
  onEdit: () => void;
}

/** Record a fee payment for the chosen enrollment. */
export function PayPanel(props: Props) {
  const { enrollment, amount: typed, result, message, busyLabel } = props;
  const fee = feeOf(enrollment);
  const owed = owedOf(enrollment);
  const cancelled = enrollment.status === "Cancelled";
  const messageLine = (shown: Message) => (
    <p id="message" className={shown.bad ? "message bad" : "message"} role="alert">{shown.text}</p>
  );

  const head = (
    <div className="panel-head">
      <div>
        <h2>{enrollment.student_name}</h2>
        <p>{`${enrollment.enrollment_id}, ${enrollment.course}, ${enrollment.status}`}</p>
        <small>{enrollment.email}</small>
      </div>
      <button type="button" id="edit" aria-label={`Edit ${enrollment.student_name}`} onClick={props.onEdit}>Edit</button>
    </div>
  );

  // Nothing left to pay: show the figure, and offer Completed when it still applies.
  if (owed === 0 || cancelled) {
    const saved = result?.id === enrollment.enrollment_id ? result : null;
    return (
      <>
        {head}
        <div className="full">
          <p>{saved ? saved.label : cancelled ? "Paid before it was cancelled" : "Paid in full"}</p>
          <p className="figure">{saved ? <Change before={saved.before} after={saved.after} /> : count(enrollment.fee_paid)}</p>
          <p>{cancelled ? "This enrollment is cancelled, so it takes no payments." : saved?.note || `Course fee ${count(fee)}`}</p>
          {enrollment.status === "Active" && (
            <button type="button" className="main" id="complete" aria-disabled={busyLabel !== null} onClick={props.onComplete}>
              {busyLabel ?? "Mark Completed"}
            </button>
          )}
          {messageLine(message)}
        </div>
      </>
    );
  }

  const { amount, after, problem, ok } = previewPayment(enrollment, typed);
  const clearsFee = ok && after === fee;

  // The figures under the input: the saved payment, a preview of the typed one, or the fee paid now.
  let label: string;
  let figures: ReactNode;
  let note: string;
  const saved = typed.trim() === "" && result?.id === enrollment.enrollment_id ? result : null;
  if (saved) {
    label = saved.label;
    figures = <Change before={saved.before} after={saved.after} />;
    note = saved.note;
  } else if (ok && after !== null) {
    label = "Paid after this payment";
    figures = <Change before={enrollment.fee_paid} after={after} />;
    note = after === fee ? `Paid in full: course fee ${count(fee)}` : `Still owes ${count(fee - after)} of ${count(fee)}`;
  } else {
    label = "Paid so far";
    figures = count(enrollment.fee_paid);
    note = `Owes ${count(owed)} of ${count(fee)}`;
  }

  return (
    <>
      {head}
      <form className="pay" noValidate onSubmit={props.onSubmit}>
        <label htmlFor="amount">Amount paid now</label>
        <input
          id="amount"
          inputMode="numeric"
          autoComplete="off"
          maxLength={9}
          aria-describedby="message"
          className={problem ? "bad" : undefined}
          aria-invalid={Boolean(problem)}
          readOnly={busyLabel !== null}
          value={typed}
          onChange={(event) => props.onAmount(event.target.value)}
        />
        <div className="result">
          <p id="result-label">{label}</p>
          <p id="result">{figures}</p>
          <p id="result-note">{note}</p>
        </div>
        <label className="check" id="complete-row" hidden={!clearsFee}>
          <input type="checkbox" id="mark-complete" checked={props.markComplete} onChange={(event) => props.onMarkComplete(event.target.checked)} />
          Also mark the course Completed
        </label>
        <button type="submit" className="main" id="save" aria-disabled={busyLabel !== null}>
          {busyLabel ?? `Record ${ok && amount !== null ? count(amount) : "payment"}`}
        </button>
        {messageLine(problem ? { text: problem, bad: true } : message)}
      </form>
    </>
  );
}
