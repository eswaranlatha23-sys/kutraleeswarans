import { useEffect, useMemo, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { api, asApiError, type ApiError } from "./api";
import { Change } from "./Change";
import { DetailsPanel } from "./DetailsPanel";
import {
  COURSES, computeView, feeOf, fieldOfConflict, fieldsFor, isFieldName, isOwing, owedOf,
  previewPayment, readDetails, STATUSES,
} from "./enrollments";
import { EnrollmentRow, SkeletonRows } from "./EnrollmentRow";
import { count, wholeNumber } from "./format";
import { useAfterRender, useMediaQuery, useStore } from "./hooks";
import { PayPanel } from "./PayPanel";
import type {
  Draft, Enrollment, FieldErrors, FieldName, Filters, LogEntry, MarkOptions, Message, Mode,
  SavedResult, Sort, SortKey,
} from "./types";

const NO_MESSAGE: Message = { text: "", bad: false };
const NO_FILTERS: Filters = { search: "", course: "", status: "", owingOnly: false };

interface State {
  enrollments: Enrollment[];
  loaded: boolean;
  loadFailed: boolean;
  filters: Filters;
  sort: Sort;
  view: number[];               // enrollment IDs in the order shown; only filters, sorting and loading change it
  selected: number | null;
  mode: Mode;
  changed: number | null;       // last saved enrollment: its row stays lit until the next save
  result: SavedResult | null;   // last saved payment, shown in the panel until the next input
  replay: { id: number; from: number } | null; // the saved payment, drawn once in its row
  busyLabel: string | null;     // not null while a save is on its way
  deleting: boolean;
  deleteAsk: boolean;
  amount: string;
  markComplete: boolean;
  draft: Draft;
  start: Draft;                 // the form's values when it opened, to tell what changed
  fieldErrors: FieldErrors;
  message: Message;
  gone: string | null;          // the chosen enrollment was deleted somewhere else
  log: LogEntry[];
  live: string;                 // read out by screen readers
}

const INITIAL: State = {
  enrollments: [], loaded: false, loadFailed: false,
  filters: NO_FILTERS, sort: { key: null, dir: 1 }, view: [],
  selected: null, mode: "pay",
  changed: null, result: null, replay: null,
  busyLabel: null, deleting: false, deleteAsk: false,
  amount: "", markComplete: false, draft: {}, start: {}, fieldErrors: {},
  message: NO_MESSAGE, gone: null, log: [], live: "",
};

const COLUMNS: { key: SortKey | null; label: ReactNode; className: string }[] = [
  { key: "student_name", label: "Student", className: "c-name" },
  { key: "course", label: "Course", className: "c-course" },
  { key: "fee_paid", label: "Paid", className: "c-paid num" },
  { key: null, label: <>1 mark = 1,000 <small>line = full fee</small></>, className: "c-marks" },
  { key: "status", label: "Status", className: "c-status" },
];

export default function App() {
  const [s, update, get] = useStore<State>(INITIAL);
  const narrow = useMediaQuery("(max-width: 960px)");
  const narrowNow = useRef(narrow);
  narrowNow.current = narrow;
  const searchRef = useRef<HTMLInputElement>(null);
  const logKey = useRef(0);
  const after = useAfterRender(() => update({}));

  // Every action below reads the newest state with get(), so it is safe to call from any render.
  const find = (id: number | null) => get().enrollments.find((e) => e.enrollment_id === id);
  const focusId = (id: string) => after(() => document.getElementById(id)?.focus());
  const focusSearch = () => after(() => { searchRef.current?.focus(); searchRef.current?.select(); });
  const scrollToRow = (id: number) => after(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: "nearest" }));
  const isBusy = (st = get()) => st.busyLabel !== null || st.deleting;

  function backToSearch() {
    if (narrowNow.current) after(() => (document.activeElement as HTMLElement | null)?.blur()); // keep the row and its result in view
    else focusSearch();
  }

  function announce(text: string) {
    update({ live: "" });
    setTimeout(() => update({ live: text }), 50);
  }

  function addLog(text: string, figures: LogEntry["figures"], note = "") {
    update((st) => ({ log: [{ key: ++logKey.current, text, note, figures }, ...st.log] }));
  }

  /** Put a saved enrollment into the list, without moving any row. */
  const withSaved = (list: Enrollment[], saved: Enrollment) =>
    list.map((e) => (e.enrollment_id === saved.enrollment_id ? saved : e));

  // --- Loading ---------------------------------------------------------------
  async function load() {
    if (!get().loaded) update({ loadFailed: false });
    try {
      const enrollments = await api<Enrollment[]>("GET", "/enrollments");
      const st = get();
      if (isBusy(st)) return; // a save started meanwhile: its answer is newer
      const stillThere = enrollments.some((e) => e.enrollment_id === st.selected);
      update({
        enrollments, loaded: true, loadFailed: false, replay: null,
        view: computeView(enrollments, st.filters, st.sort, st.changed),
        selected: st.mode === "pay" && !stillThere ? null : st.selected,
      });
    } catch {
      update({ loadFailed: true });
    }
  }

  // --- Filters ---------------------------------------------------------------
  function applyFilters(patch: Partial<Filters>, sort = get().sort) {
    const st = get();
    const filters = { ...st.filters, ...patch };
    update({ filters, sort, replay: null, view: st.loaded ? computeView(st.enrollments, filters, sort) : st.view });
  }

  function clearFilters() {
    applyFilters(NO_FILTERS);
    focusId("search");
  }

  function sortBy(key: SortKey) {
    const { sort } = get();
    applyFilters({}, { key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 });
  }

  // --- Choosing an enrollment ------------------------------------------------
  function formDirty(st = get()) {
    return st.mode !== "pay" && fieldsFor(st.mode === "edit").some(({ name }) => st.draft[name] !== st.start[name]);
  }

  /** With unsaved values in the form, ask for a decision instead of dropping them. */
  function canLeave() {
    const st = get();
    if (isBusy(st)) return false;
    if (!formDirty(st)) return true;
    update({ message: { text: "Save or cancel these changes first.", bad: true } });
    after(() => document.querySelector<HTMLElement>("#panel form .main")?.focus());
    return false;
  }

  function select(id: number, focus = false) {
    const st = get();
    if (st.mode !== "pay" || id !== st.selected) {
      if (!canLeave()) return;
      update({ selected: id, mode: "pay", amount: "", markComplete: false, message: NO_MESSAGE, gone: null, replay: null });
    }
    if (focus) {
      after(() => (document.getElementById("amount") ?? document.getElementById("complete") ?? document.getElementById("edit"))?.focus());
    }
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    const st = get();
    if (!st.view.length) return;
    const at = st.selected === null ? -1 : st.view.indexOf(st.selected);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = st.view[at === -1 ? 0 : Math.min(Math.max(at + step, 0), st.view.length - 1)];
      select(next);
      if (get().selected !== next) return;
      scrollToRow(next);
      const e = find(next);
      if (e) announce(`${e.student_name}, ${e.course}, ${e.status}. Paid ${count(e.fee_paid)} of ${count(feeOf(e))}.`);
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(at === -1 ? st.view[0] : st.view[at], true); // a listed selection wins, else the first match
    }
  }

  // --- Record a payment ------------------------------------------------------
  async function savePayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const st = get();
    const enrollment = find(st.selected);
    if (isBusy(st) || !enrollment) return;
    const amount = wholeNumber(st.amount);
    if (!amount) {
      update({ message: { text: "Enter a whole amount above 0.", bad: true } });
      focusId("amount");
      return;
    }
    const { enrollment_id: id, student_name: name } = enrollment;
    const preview = previewPayment(enrollment, st.amount);
    const complete = st.markComplete && preview.ok && preview.after === feeOf(enrollment);
    update({ busyLabel: "Recording…" });
    try {
      // Start from the server's figure, so a payment recorded elsewhere is never overwritten.
      const latest = await api<Enrollment>("GET", `/enrollments/${id}`);
      const before = latest.fee_paid;
      const fee = feeOf(latest);
      if (before + amount > fee) {
        update((now) => ({
          busyLabel: null,
          enrollments: withSaved(now.enrollments, latest),
          message: { text: `Only ${count(Math.max(fee - before, 0))} is still owed. The list was out of date and is now updated.`, bad: true },
        }));
        focusId("amount");
        return;
      }
      const body: { fee_paid: number; status?: string } = { fee_paid: before + amount };
      if (complete) body.status = "Completed";
      const saved = await api<Enrollment>("PATCH", `/enrollments/${id}`, body);
      const owed = owedOf(saved);
      const note = owed ? `Still owes ${count(owed)} of ${count(fee)}` : complete ? "Paid in full and marked Completed" : "Paid in full";
      update((now) => ({
        busyLabel: null,
        enrollments: withSaved(now.enrollments, saved),
        changed: id,
        result: { id, before, after: saved.fee_paid, note, label: `Recorded ${count(amount)}` },
        replay: { id, from: before },
        amount: "",
        markComplete: false,
        message: NO_MESSAGE,
      }));
      addLog(`${name}, paid ${count(amount)}`, { before, after: saved.fee_paid }, note);
      announce(`${name}, paid ${count(amount)}. Fee paid ${count(before)} to ${count(saved.fee_paid)}. ${note}`);
      backToSearch();
    } catch (error) {
      update({ busyLabel: null });
      await explain(asApiError(error), "payment");
    }
  }

  async function markCompleted() {
    const st = get();
    const enrollment = find(st.selected);
    if (isBusy(st) || !enrollment) return;
    const { enrollment_id: id, student_name: name } = enrollment;
    update({ busyLabel: "Saving…" });
    try {
      const saved = await api<Enrollment>("PATCH", `/enrollments/${id}`, { status: "Completed" });
      update((now) => ({
        busyLabel: null, enrollments: withSaved(now.enrollments, saved), changed: id, result: null, replay: null, message: NO_MESSAGE,
      }));
      addLog(`${name}, marked Completed`, null);
      announce(`${name} marked Completed.`);
      backToSearch();
    } catch (error) {
      update({ busyLabel: null });
      await explain(asApiError(error), "change");
    }
  }

  /** Say what went wrong. After a conflict or a lost reply, fetch the true figures first. */
  async function explain(error: ApiError, what: string) {
    const st = get();
    const inForm = st.mode !== "pay";
    if (error.fields.length) {
      const fieldErrors = { ...st.fieldErrors };
      let message = st.message;
      let first: FieldName | null = null;
      for (const { loc = [], msg } of error.fields) {
        const name = String(loc[loc.length - 1]);
        if (inForm && isFieldName(name) && fieldsFor(st.mode === "edit").some((f) => f.name === name)) {
          fieldErrors[name] = msg;
          first ??= name;
        } else message = { text: msg, bad: true };
      }
      update({ fieldErrors, message });
      if (first) focusId(`f-${first}`);
      return;
    }
    // A refused edit names the field it is about: put the reason under that field.
    const about = inForm ? fieldOfConflict(error.message) : null;
    if (about && fieldsFor(st.mode === "edit").some((f) => f.name === about) && (error.status === 409 || error.status === 422)) {
      update({ fieldErrors: { ...st.fieldErrors, [about]: error.message } });
      focusId(`f-${about}`);
      return;
    }
    if (error.status === 404 || error.status === 0) await load();
    if (error.status === 404) return showGone(error.message);
    update({
      message: {
        bad: true,
        text: error.status === 0
          ? `The server didn't reply, so this ${what} may not have been saved. Check the list before trying again.`
          : error.status >= 500 ? `The server had a problem and couldn't save this ${what}. Try again.` : error.message,
      },
    });
    after(() => (document.getElementById("amount") ?? document.querySelector<HTMLElement>("#panel form input"))?.focus());
  }

  function showGone(message: string) {
    update({ mode: "pay", selected: null, amount: "", fieldErrors: {}, message: NO_MESSAGE, gone: `${message}. It is no longer in the list.` });
    focusId("search");
  }

  // --- Add, edit and delete --------------------------------------------------
  function openDetails(mode: "add" | "edit") {
    const st = get();
    const enrollment = mode === "edit" ? find(st.selected) : undefined;
    const start: Draft = {};
    for (const { name, options } of fieldsFor(mode === "edit")) {
      start[name] = enrollment ? String(enrollment[name]) : options ? options[0] : "";
    }
    update({
      mode, selected: mode === "add" ? null : st.selected, draft: start, start,
      result: null, replay: null, amount: "", fieldErrors: {}, message: NO_MESSAGE, gone: null, deleteAsk: false,
    });
    after(() => document.querySelector<HTMLElement>("#panel input")?.focus());
  }

  const startAdd = () => { if (get().loaded && canLeave()) openDetails("add"); };
  const startEdit = () => { if (!isBusy()) openDetails("edit"); };

  function cancelDetails() {
    const st = get();
    if (isBusy(st)) return;
    update({ mode: "pay", message: NO_MESSAGE, fieldErrors: {}, deleteAsk: false });
    focusId(st.mode === "add" ? "add" : "edit");
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const st = get();
    if (isBusy(st)) return;
    const editing = st.mode === "edit" ? find(st.selected) ?? null : null;
    const { body, errors, first } = readDetails(st.draft, editing !== null);
    update({ fieldErrors: errors });
    if (first) return focusId(`f-${first}`);
    if (editing) {
      // Send only what was changed, so a payment recorded meanwhile isn't overwritten.
      for (const name of Object.keys(body) as FieldName[]) {
        if ((st.draft[name] ?? "").trim() === st.start[name]) delete body[name];
      }
      if (Object.keys(body).length === 0) return cancelDetails();
    }
    update({ busyLabel: editing ? "Saving…" : "Adding…", message: NO_MESSAGE });
    try {
      const saved = editing
        ? await api<Enrollment>("PATCH", `/enrollments/${editing.enrollment_id}`, body)
        : await api<Enrollment>("POST", "/enrollments", body);
      const now = get();
      const id = saved.enrollment_id;
      const before = find(id)?.fee_paid;
      const enrollments = editing ? withSaved(now.enrollments, saved) : [...now.enrollments, saved];
      let { filters, view } = now;
      if (!editing) {
        view = computeView(enrollments, filters, now.sort);
        if (!view.includes(id)) { // never hide what was just added
          filters = NO_FILTERS;
          view = computeView(enrollments, filters, now.sort);
        }
      }
      update({
        busyLabel: null, enrollments, filters, view,
        changed: id, selected: id, mode: "pay", amount: "", markComplete: false, replay: null, message: NO_MESSAGE, fieldErrors: {},
      });
      const what = !editing ? "added"
        : body.status && Object.keys(body).length === 1 ? `marked ${saved.status}` : "details changed";
      const text = `${saved.student_name}, ${what}`;
      const feeChanged = editing !== null && body.fee_paid !== undefined;
      addLog(text, feeChanged && before !== undefined ? { before, after: saved.fee_paid } : editing ? null : count(saved.fee_paid));
      announce(`${text}.`);
      scrollToRow(id);
      backToSearch();
    } catch (error) {
      update({ busyLabel: null });
      await explain(asApiError(error), editing ? "change" : "enrollment");
    }
  }

  async function remove() {
    const st = get();
    const enrollment = find(st.selected);
    if (isBusy(st) || !enrollment) return;
    update({ deleting: true });
    try {
      await api<null>("DELETE", `/enrollments/${enrollment.enrollment_id}`);
      const now = get();
      const enrollments = now.enrollments.filter((e) => e.enrollment_id !== enrollment.enrollment_id);
      update({
        deleting: false, deleteAsk: false, enrollments, selected: null, changed: null, mode: "pay",
        view: computeView(enrollments, now.filters, now.sort), replay: null, message: NO_MESSAGE,
      });
      addLog(`${enrollment.student_name}, deleted`, null);
      announce(`${enrollment.student_name} deleted.`);
      focusId("search");
    } catch (caught) {
      const error = asApiError(caught);
      update({ deleting: false, deleteAsk: false });
      await load();
      if (!find(get().selected)) return showGone(error.status ? error.message : `Enrollment ${enrollment.enrollment_id} not found`);
      update({
        message: {
          bad: true,
          text: error.status === 0 ? "The server didn't reply, so the enrollment may not have been deleted. Try again." : error.message,
        },
      });
    }
  }

  // --- Page-wide events ------------------------------------------------------
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const st = get();
      if (event.key !== "Escape" || isBusy(st) || document.activeElement === searchRef.current) return;
      if (st.mode !== "pay") {
        if (canLeave()) cancelDetails();
        return;
      }
      if (st.amount) update({ amount: "", replay: null });
      focusSearch();
    }
    function onVisible() {
      // Someone else may have recorded a payment while this tab was in the background.
      const st = get();
      if (!document.hidden && st.loaded && !isBusy(st) && st.mode === "pay") load();
    }
    function onLeave(event: BeforeUnloadEvent) {
      if (formDirty()) event.preventDefault();
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("beforeunload", onLeave);
    load();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- the handlers read state with get()

  // --- Render ----------------------------------------------------------------
  const byId = useMemo(() => new Map(s.enrollments.map((e) => [e.enrollment_id, e])), [s.enrollments]);
  const enrollment = s.selected === null ? undefined : byId.get(s.selected);

  function marksFor(e: Enrollment): MarkOptions {
    if (s.mode === "pay" && e.enrollment_id === s.selected && e.status !== "Cancelled") {
      const preview = previewPayment(e, s.amount);
      if (preview.ok && preview.after !== null) return { to: preview.after };
    }
    if (s.replay?.id === e.enrollment_id) return { from: s.replay.from };
    return {};
  }

  let panelBody: ReactNode;
  if (s.mode === "add" || (s.mode === "edit" && enrollment)) {
    panelBody = (
      <DetailsPanel
        enrollment={s.mode === "edit" ? enrollment ?? null : null}
        draft={s.draft}
        fieldErrors={s.fieldErrors}
        message={s.message}
        busyLabel={s.busyLabel}
        deleteAsk={s.deleteAsk}
        deleting={s.deleting}
        onField={(name, value) => update((st) => ({
          draft: { ...st.draft, [name]: value }, fieldErrors: { ...st.fieldErrors, [name]: "" }, message: NO_MESSAGE,
        }))}
        onSubmit={saveDetails}
        onCancel={cancelDetails}
        onAskDelete={() => { update({ deleteAsk: true }); focusId("delete-keep"); }}
        onKeep={() => { update({ deleteAsk: false }); focusId("delete-offer"); }}
        onDelete={remove}
      />
    );
  } else if (enrollment) {
    panelBody = (
      <PayPanel
        enrollment={enrollment}
        amount={s.amount}
        markComplete={s.markComplete}
        result={s.result}
        message={s.message}
        busyLabel={s.busyLabel}
        onAmount={(amount) => update({ amount, result: null, replay: null, message: NO_MESSAGE })}
        onMarkComplete={(markComplete) => update({ markComplete })}
        onSubmit={savePayment}
        onComplete={markCompleted}
        onEdit={startEdit}
      />
    );
  } else {
    panelBody = (
      <>
        {s.gone && <p className="message bad" role="alert">{s.gone}</p>}
        <h2>Choose a student</h2>
        <p>Select a row to record a fee payment.</p>
        <dl className="keys">
          <dt>Up, Down</dt><dd>Choose from the search box</dd>
          <dt>Enter</dt><dd>Type the amount paid, then save it</dd>
          <dt>Esc</dt><dd>Go back to search</dd>
        </dl>
      </>
    );
  }
  const idle = s.mode === "pay" && !enrollment && !s.gone;
  const panel = <div id="panel" className={idle ? "idle" : undefined}>{panelBody}</div>;

  // On a wide screen the panel sits beside the list. On a narrow one it opens under the chosen row.
  const nothing = s.loaded && s.view.length === 0;
  const underRow = narrow && s.mode !== "add" && s.selected !== null && s.view.includes(s.selected) ? s.selected : null;
  const place = !narrow ? "home" : underRow !== null ? "row" : "above";

  const rows = s.view.flatMap((id) => {
    const e = byId.get(id);
    if (!e) return [];
    const row = (
      <EnrollmentRow
        key={id}
        enrollment={e}
        selected={id === s.selected}
        changed={id === s.changed}
        marks={marksFor(e)}
        onPick={() => select(id, true)}
      />
    );
    if (place !== "row" || id !== underRow) return [row];
    return [row, <tr key="panel" role="row" className="panel-row"><td role="cell" colSpan={5}>{panel}</td></tr>];
  });

  function emptyState() {
    const show = (title: string, body: string, label: string, onClick: () => void, className?: string) => (
      <div id="empty" className="empty">
        <h2>{title}</h2>
        <p>{body}</p>
        <button type="button" className={className} onClick={onClick}>{label}</button>
      </div>
    );
    const text = s.filters.search.trim();
    if (s.enrollments.length === 0) {
      return show("No enrollments yet", "Add the first student with their course and the fee paid so far.", "Add first enrollment", startAdd, "main");
    }
    if (s.filters.owingOnly && !text && !s.filters.course && !s.filters.status) {
      return show("Nobody owes a fee", "Every active enrollment has paid its course fee in full.", "Show all enrollments", clearFilters);
    }
    return show(text ? `No enrollments match “${text}”` : "No enrollments match these filters",
      "Check the spelling or clear the filters.", "Clear filters", clearFilters);
  }

  return (
    <>
      <svg className="defs" aria-hidden="true">
        <symbol id="arrow" viewBox="0 0 28 16"><path d="M1 8h25M19 1.5 26 8l-7 6.5" fill="none" stroke="currentColor" strokeWidth="2.5" /></symbol>
        <symbol id="sort" viewBox="0 0 10 10"><path d="M1.5 7 5 3.5 8.5 7" fill="none" stroke="currentColor" strokeWidth="2" /></symbol>
      </svg>

      <header className="top">
        <h1>Enrollments</h1>
        <button type="button" id="add" onClick={startAdd}>Add enrollment</button>
      </header>

      <main>
        <section className="list" aria-label="Enrollment list">
          <div className="filters">
            <input
              ref={searchRef}
              id="search"
              type="search"
              aria-label="Search by student name, email or ID"
              placeholder="Search name, email or ID"
              autoComplete="off"
              aria-describedby="search-help"
              autoFocus
              value={s.filters.search}
              onChange={(event) => applyFilters({ search: event.target.value })}
              onKeyDown={onSearchKey}
            />
            <p id="search-help" className="sr">Use the up and down arrow keys to choose an enrollment, then press Enter to record a payment.</p>
            <select id="course" aria-label="Course" value={s.filters.course} onChange={(event) => applyFilters({ course: event.target.value })}>
              <option value="">All courses</option>
              {COURSES.map((course) => <option key={course}>{course}</option>)}
            </select>
            <select id="status" aria-label="Status" value={s.filters.status} onChange={(event) => applyFilters({ status: event.target.value })}>
              <option value="">All statuses</option>
              {STATUSES.map((status) => <option key={status}>{status}</option>)}
            </select>
            <div className="toggle" role="group" aria-label="Fee">
              <button type="button" id="show-all" aria-pressed={!s.filters.owingOnly} onClick={() => applyFilters({ owingOnly: false })}>
                All <span id="count-all">{s.loaded ? count(s.enrollments.length) : ""}</span>
              </button>
              <button type="button" id="show-owing" aria-pressed={s.filters.owingOnly} onClick={() => applyFilters({ owingOnly: true })}>
                Owing <span id="count-owing">{s.loaded ? count(s.enrollments.filter(isOwing).length) : ""}</span>
              </button>
            </div>
          </div>

          {s.loadFailed && (
            <div id="notice" className="notice" role="alert">
              <span>
                {s.loaded
                  ? "The enrollment server isn't responding. The figures below may be out of date."
                  : "The enrollment server isn't responding. Check that it is running, then try again."}
              </span>
              <button type="button" onClick={load}>Try again</button>
            </div>
          )}
          <div id="above-list">{place === "above" && panel}</div>

          <p className="key-narrow" aria-hidden="true">1 mark = 1,000, line = full fee</p>
          <div className="scroller">
            <table role="table" aria-label="Enrollments" aria-busy={!s.loaded} id="table" hidden={nothing || (!s.loaded && s.loadFailed)}>
              <thead role="rowgroup">
                <tr role="row">
                  {COLUMNS.map(({ key, label, className }) => {
                    const sorted = key !== null && s.sort.key === key;
                    return (
                      <th key={className} role="columnheader" scope="col" className={className}
                        aria-sort={sorted ? (s.sort.dir === 1 ? "ascending" : "descending") : undefined}>
                        {key === null ? label : (
                          <button type="button" onClick={() => sortBy(key)}>
                            {label}
                            {sorted && <svg className={s.sort.dir === 1 ? "sort" : "sort down"} aria-hidden="true"><use href="#sort" /></svg>}
                          </button>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody role="rowgroup" id="rows">{s.loaded ? rows : <SkeletonRows />}</tbody>
            </table>
            {nothing && emptyState()}
          </div>
        </section>

        <aside aria-label="Selected enrollment and recent changes">
          <div id="panel-home">{place === "home" && panel}</div>
          {s.log.length > 0 && (
            <section id="log" className="log" aria-labelledby="log-title">
              <h2 id="log-title">Since you opened this page</h2>
              <ul id="log-list">
                {s.log.map(({ key, text, note, figures }) => (
                  <li key={key}>
                    <span>{text}{note && <small>{note}</small>}</span>
                    {figures !== null && <b>{typeof figures === "string" ? figures : <Change {...figures} />}</b>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </main>

      <p id="live" className="sr" role="status">{s.live}</p>
    </>
  );
}
