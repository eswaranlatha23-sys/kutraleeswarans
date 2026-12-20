import type { FormEvent } from "react";
import { COURSE_FEES, fieldsFor } from "./enrollments";
import { count } from "./format";
import type { Draft, Enrollment, FieldErrors, FieldName, Message } from "./types";

interface Props {
  enrollment: Enrollment | null; // null: adding a new enrollment
  draft: Draft;
  fieldErrors: FieldErrors;
  message: Message;
  busyLabel: string | null;
  deleteAsk: boolean;
  deleting: boolean;
  onField: (name: FieldName, value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  onAskDelete: () => void;
  onKeep: () => void;
  onDelete: () => void;
}

const FEES_TEXT = Object.entries(COURSE_FEES).map(([course, fee]) => `${course} ${count(fee)}`).join(", ");

/** Add an enrollment, or edit and delete the chosen one. */
export function DetailsPanel(props: Props) {
  const { enrollment, draft, fieldErrors, message, busyLabel } = props;
  const hints: Partial<Record<FieldName, string>> = {
    email: "Each email can be enrolled once.",
    fee_paid: `Course fees: ${FEES_TEXT}.`,
    status: enrollment?.status === "Cancelled"
      ? "A cancelled enrollment can't be reopened."
      : "Completed needs the full course fee paid.",
  };

  return (
    <>
      <h2>{enrollment ? "Edit enrollment" : "Add enrollment"}</h2>
      <form className="details" noValidate onSubmit={props.onSubmit}>
        {fieldsFor(enrollment !== null).map(({ name, label, mode, options }) => {
          const error = fieldErrors[name] ?? "";
          const common = {
            id: `f-${name}`,
            name,
            "aria-describedby": `h-${name} e-${name}`,
            className: error ? "bad" : undefined,
            "aria-invalid": Boolean(error),
            value: draft[name] ?? "",
          };
          return (
            <div className="field" key={name}>
              <label htmlFor={`f-${name}`}>{label}</label>
              {options ? (
                <select {...common} onChange={(event) => props.onField(name, event.target.value)}>
                  {options.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              ) : (
                <input {...common} inputMode={mode} autoComplete="off" readOnly={busyLabel !== null}
                  onChange={(event) => props.onField(name, event.target.value)} />
              )}
              {hints[name] && <small id={`h-${name}`}>{hints[name]}</small>}
              <p id={`e-${name}`} className="field-error">{error}</p>
            </div>
          );
        })}
        {!enrollment && <p className="field"><small>New enrollments start as Active.</small></p>}
        <button type="submit" className="main" aria-disabled={busyLabel !== null}>
          {busyLabel ?? (enrollment ? "Save changes" : "Add enrollment")}
        </button>
        <button type="button" className="wide" onClick={props.onCancel}>Cancel</button>
        <p id="message" className={message.bad ? "message bad" : "message"} role="alert">{message.text}</p>
      </form>

      {enrollment && (
        <section className="delete" aria-label="Delete enrollment">
          {props.deleteAsk ? (
            <>
              <p>Delete {enrollment.student_name}'s {enrollment.course} enrollment? This can't be undone.</p>
              <button type="button" className="danger solid" onClick={props.onDelete}>
                {props.deleting ? "Deleting…" : "Delete enrollment"}
              </button>
              <button type="button" id="delete-keep" onClick={props.onKeep}>Keep it</button>
            </>
          ) : (
            <button type="button" className="danger" id="delete-offer" onClick={props.onAskDelete}>Delete this enrollment</button>
          )}
        </section>
      )}
    </>
  );
}
