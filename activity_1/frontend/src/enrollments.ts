// Rules the screen previews before sending anything. The server still checks every save.
// The API has no payment endpoint: a payment is a PATCH of fee_paid to the new total.
import { count, wholeNumber } from "./format";
import type { Course, Draft, Enrollment, FieldErrors, FieldName, Filters, Sort, Status } from "./types";

// Same figures as COURSE_FEES in main.py.
export const COURSE_FEES: Record<Course, number> = { Python: 12000, Playwright: 15000, FastAPI: 10000 };
export const COURSES = Object.keys(COURSE_FEES) as Course[];
export const STATUSES: Status[] = ["Active", "Completed", "Cancelled"];

export interface Field {
  name: FieldName;
  label: string;
  mode?: "email" | "numeric";
  options?: string[];
  editOnly?: boolean;
}

export const FIELDS: Field[] = [
  { name: "student_name", label: "Student name" },
  { name: "email", label: "Email", mode: "email" },
  { name: "course", label: "Course", options: COURSES },
  { name: "fee_paid", label: "Fee paid", mode: "numeric" },
  { name: "status", label: "Status", options: STATUSES, editOnly: true },
];

/** The fields the form shows: Status only when editing, since new enrollments start as Active. */
export const fieldsFor = (editing: boolean) => FIELDS.filter((f) => editing || !f.editOnly);

export const feeOf = (e: Enrollment) => COURSE_FEES[e.course as Course] ?? e.fee_paid;
export const owedOf = (e: Enrollment) => Math.max(feeOf(e) - e.fee_paid, 0);
export const isOwing = (e: Enrollment) => e.status === "Active" && owedOf(e) > 0;
export const isFieldName = (name: string): name is FieldName => FIELDS.some((f) => f.name === name);

/** The enrollment IDs to show, in order. Only filters, sorting and loading change it. */
export function computeView(enrollments: Enrollment[], filters: Filters, sort: Sort, keep: number | null = null): number[] {
  const text = filters.search.trim().toLowerCase();
  const list = enrollments.filter((e) =>
    (!text || e.student_name.toLowerCase().includes(text) || e.email.toLowerCase().includes(text) ||
      String(e.enrollment_id).includes(text)) &&
    (!filters.course || e.course === filters.course) &&
    (!filters.status || e.status === filters.status) &&
    (!filters.owingOnly || isOwing(e) || e.enrollment_id === keep));
  const { key, dir } = sort;
  if (key) {
    list.sort((a, b) => {
      const x = a[key];
      const y = b[key];
      const order = typeof x === "string" && typeof y === "string"
        ? x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" })
        : Number(x) - Number(y);
      return dir * order || a.enrollment_id - b.enrollment_id;
    });
  }
  return list.map((e) => e.enrollment_id);
}

export interface PayPreview {
  amount: number | null;
  after: number | null;
  problem: string;
  ok: boolean;
}

/** What the typed amount would do to the fee paid, or why it can't be saved. */
export function previewPayment(enrollment: Enrollment, typed: string): PayPreview {
  const text = typed.trim();
  const owed = owedOf(enrollment);
  const amount = wholeNumber(text) || null; // 0 is not a payment
  const after = amount === null ? null : enrollment.fee_paid + amount;
  const problem = text === "" ? ""
    : amount === null ? "Enter a whole amount above 0."
      : amount > owed ? `Only ${count(owed)} is still owed.` : "";
  return { amount, after, problem, ok: amount !== null && !problem };
}

export type EnrollmentBody = Partial<Record<FieldName, string | number>>;

/** Check the form. Returns the body to send, or the problem under each field. */
export function readDetails(draft: Draft, editing: boolean): { body: EnrollmentBody; errors: FieldErrors; first: FieldName | null } {
  const body: EnrollmentBody = {};
  const errors: FieldErrors = {};
  let first: FieldName | null = null;
  for (const { name, label } of fieldsFor(editing)) {
    const text = (draft[name] ?? "").trim();
    let problem = text === "" ? `${label} is required.` : "";
    body[name] = text;
    if (!problem && name === "email" && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(text)) {
      problem = "Enter an email like name@example.com.";
    }
    if (!problem && name === "fee_paid") {
      const value = wholeNumber(text);
      const course = draft.course ?? "";
      const fee = COURSE_FEES[course as Course];
      if (value === null) problem = "Enter a whole amount, 0 or more.";
      else if (fee !== undefined && value > fee) problem = `The ${course} fee is ${count(fee)}.`;
      else body.fee_paid = value;
    }
    if (problem) {
      errors[name] = problem;
      first ??= name;
    }
  }
  return { body, errors, first };
}

/** A refused edit names the field it is about, so the reason can go under that field. */
export function fieldOfConflict(message: string): FieldName | null {
  if (/already enrolled/i.test(message)) return "email";
  if (/Completed|Cancelled/.test(message)) return "status";
  if (/exceeds the .* course fee/i.test(message)) return "fee_paid";
  return null;
}
