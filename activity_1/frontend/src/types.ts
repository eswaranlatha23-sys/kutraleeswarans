// Shapes of the API's replies (see the Pydantic models in main.py) and of the screen's own state.

export type Course = "Python" | "Playwright" | "FastAPI";
export type Status = "Active" | "Completed" | "Cancelled";

export interface Enrollment {
  enrollment_id: number;
  student_name: string;
  email: string;
  course: string;
  fee_paid: number;
  status: string;
}

export type FieldName = "student_name" | "email" | "course" | "fee_paid" | "status";
export type Draft = Partial<Record<FieldName, string>>;
export type FieldErrors = Partial<Record<FieldName, string>>;

export type Mode = "pay" | "add" | "edit";
export type SortKey = "student_name" | "course" | "fee_paid" | "status";

export interface Sort {
  key: SortKey | null;
  dir: 1 | -1;
}

export interface Filters {
  search: string;
  course: string;
  status: string;
  owingOnly: boolean;
}

/** The last saved payment, shown in the panel until the next input. */
export interface SavedResult {
  id: number;
  before: number;
  after: number;
  note: string;
  label: string;
}

/** `to` previews a payment before saving; `from` replays the change once, right after it was saved. */
export interface MarkOptions {
  to?: number;
  from?: number;
}

export interface Message {
  text: string;
  bad: boolean;
}

export interface LogEntry {
  key: number;
  text: string;
  note: string;
  figures: { before: number; after: number } | string | null;
}
