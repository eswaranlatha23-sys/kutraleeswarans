"use strict";

// The API's rules are the truth. This file previews them, sends the request,
// and shows the server's own message whenever it refuses.
// The API has no payment endpoint: a payment is a PATCH of fee_paid to the new total.

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const narrow = matchMedia("(max-width: 960px)");

// Same figures as COURSE_FEES in main.py. The server still checks every save.
const COURSE_FEES = { Python: 12000, Playwright: 15000, FastAPI: 10000 };
const STATUSES = ["Active", "Completed", "Cancelled"];

const FIELDS = [
  { name: "student_name", label: "Student name" },
  { name: "email", label: "Email", mode: "email" },
  { name: "course", label: "Course", options: Object.keys(COURSE_FEES) },
  { name: "fee_paid", label: "Fee paid", mode: "numeric" },
  { name: "status", label: "Status", options: STATUSES, editOnly: true },
];

const state = {
  enrollments: [],
  loaded: false,
  view: [],          // enrollment IDs in the order shown; only filters, sorting and loading change it
  selected: null,
  mode: "pay",       // "pay" | "add" | "edit"
  sort: { key: null, dir: 1 },
  owingOnly: false,
  changed: null,     // last saved enrollment: its row stays lit until the next save
  result: null,      // last saved payment, shown in the panel until the next input
  busy: false,
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
/** Build an element. Text always goes in as text, never as HTML. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === false || value == null) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((child) => child != null));
  return node;
}

function svg(tag, attrs, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

const count = (n) => n.toLocaleString();
const feeOf = (e) => COURSE_FEES[e.course] ?? e.fee_paid;
const owedOf = (e) => Math.max(feeOf(e) - e.fee_paid, 0);
const isOwing = (e) => e.status === "Active" && owedOf(e) > 0;
const find = (id) => state.enrollments.find((e) => e.enrollment_id === id);
const current = () => find(state.selected);

function change(before, after) {
  return el("span", { class: "change" }, count(before),
    svg("svg", { class: "arrow", "aria-hidden": "true" }, svg("use", { href: "#arrow" })),
    el("span", { class: "sr" }, " to "), count(after));
}

/** A whole number typed by a person, or null when it isn't one. Commas are allowed. */
function wholeNumber(text) {
  const value = text.trim().replace(/,/g, "");
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------
class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === "string" ? detail : "The server rejected this request.");
    this.status = status; // 0: no reply at all
    this.fields = Array.isArray(detail) ? detail : []; // field checks (422) arrive as a list
  }
}

async function api(method, path, body) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 204) return null;
    const data = await response.json();
    if (response.ok) return data;
    throw new ApiError(response.status, data.detail);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(response && !response.ok ? response.status : 0, null);
  }
}

// ---------------------------------------------------------------------------
// Fee marks: one mark is 1,000 paid, and the line is the full course fee
// ---------------------------------------------------------------------------
const MARK = { width: 11, pitch: 14, height: 24, top: 7, scale: 1000 };

function segments(from, to, className) {
  const out = [];
  if (from >= to) return out;
  const { scale } = MARK;
  for (let i = Math.floor(from / scale); i * scale < to; i++) {
    const base = i * scale;
    const start = Math.max(from, base);
    const end = Math.min(to, base + scale);
    const x = i * MARK.pitch + ((start - base) / scale) * MARK.width;
    const width = Math.max(((end - start) / scale) * MARK.width, 1.5);
    out.push(svg("rect", { class: className, x: x.toFixed(2), y: MARK.top, width: width.toFixed(2), height: MARK.height }));
  }
  return out;
}

/**
 * Draw the fee paid as marks. `to` previews a payment before saving;
 * `from` replays the change once, right after it was saved.
 */
function drawMarks(enrollment, { to = null, from = null } = {}) {
  const paid = enrollment.fee_paid;
  const fee = feeOf(enrollment);
  const other = to ?? from ?? paid;
  const solid = Math.min(paid, other);
  const top = Math.max(paid, other);
  const kind = to !== null ? "pending" : from > paid ? "left" : "arrived";
  const parts = [
    ...segments(0, solid, "unit"),
    ...segments(solid, top, `unit ${kind}`),
    ...segments(top, fee, "unit missing"),
  ];
  const whole = Math.floor(fee / MARK.scale);
  const part = fee / MARK.scale - whole;
  const x = (part ? whole * MARK.pitch + part * MARK.width + 1.5 : whole * MARK.pitch - 1.5).toFixed(2);
  parts.push(svg("path", { class: "line-halo", d: `M${x} 0V38` }), svg("path", { class: "line", d: `M${x} 0V38` }));

  const width = Math.max(Math.ceil(Math.max(fee, top) / MARK.scale) * MARK.pitch + 6, 8);
  return [
    svg("svg", { class: "marks", width, height: 38, viewBox: `0 0 ${width} 38`, "aria-hidden": "true" }, ...parts),
    el("span", { class: "sr" }, `Course fee ${count(fee)}`),
  ];
}

// ---------------------------------------------------------------------------
// Enrollment list
// ---------------------------------------------------------------------------
function computeView(keep = null) {
  const text = $("search").value.trim().toLowerCase();
  const course = $("course").value;
  const status = $("status").value;
  const { key, dir } = state.sort;
  const list = state.enrollments.filter((e) =>
    (!text || e.student_name.toLowerCase().includes(text) || e.email.toLowerCase().includes(text) ||
      String(e.enrollment_id).includes(text)) &&
    (!course || e.course === course) &&
    (!status || e.status === status) &&
    (!state.owingOnly || isOwing(e) || e.enrollment_id === keep));
  if (key) {
    list.sort((a, b) => dir * (typeof a[key] === "string"
      ? a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: "base" })
      : a[key] - b[key]) || a.enrollment_id - b.enrollment_id);
  }
  state.view = list.map((e) => e.enrollment_id);
}

function buildRow(enrollment, marks) {
  const id = enrollment.enrollment_id;
  const cell = (className, ...children) => el("td", { role: "cell", class: className }, ...children);
  const classes = ["enrollment", enrollment.status === "Cancelled" && "cancelled",
    id === state.selected && "selected", id === state.changed && "changed"];
  return el("tr", {
    role: "row",
    id: `row-${id}`,
    class: classes.filter(Boolean).join(" "),
    onclick: () => select(id, { focus: true }),
  },
  cell("c-name", el("button", { type: "button", class: "pick", "aria-pressed": String(id === state.selected) },
    enrollment.student_name, el("small", {}, `${id}, ${enrollment.email}`))),
  cell("c-course", enrollment.course),
  cell("c-paid num", count(enrollment.fee_paid)),
  cell("c-marks", ...drawMarks(enrollment, marks)),
  cell("c-status", el("b", {}, enrollment.status),
    isOwing(enrollment) ? el("span", { class: "owed" }, `Owes ${count(owedOf(enrollment))}`) : null));
}

/** Redraw one row in place, so the list never jumps under the person using it. */
function refreshRow(id, marks) {
  const old = $(`row-${id}`);
  const enrollment = find(id);
  if (!old || !enrollment) return;
  const hadFocus = old.contains(document.activeElement);
  const fresh = buildRow(enrollment, marks);
  old.replaceWith(fresh);
  if (hadFocus) fresh.querySelector("button").focus();
}

function renderCounts() {
  $("count-all").textContent = count(state.enrollments.length);
  $("count-owing").textContent = count(state.enrollments.filter(isOwing).length);
}

function renderList() {
  const focused = document.activeElement;
  const focusedRow = focused?.closest("tr.enrollment")?.id;
  $("panel-home").append($("panel")); // keep the panel safe while rows are replaced
  $("rows").replaceChildren(...state.view.map((id) => buildRow(find(id))));
  $("table").setAttribute("aria-busy", "false");
  $("show-all").setAttribute("aria-pressed", String(!state.owingOnly));
  $("show-owing").setAttribute("aria-pressed", String(state.owingOnly));
  renderSort();
  renderEmpty();
  placePanel();
  if (state.mode === "pay") refreshPay(); // put back the preview of a typed amount
  if (focusedRow) $(focusedRow)?.querySelector("button").focus({ preventScroll: true });
  else if (focused?.isConnected && focused !== document.activeElement) focused.focus({ preventScroll: true });
}

function renderSort() {
  for (const button of document.querySelectorAll("[data-sort]")) {
    const header = button.closest("th");
    button.querySelector("svg")?.remove();
    header.removeAttribute("aria-sort");
    if (button.dataset.sort === state.sort.key) {
      const up = state.sort.dir === 1;
      header.setAttribute("aria-sort", up ? "ascending" : "descending");
      button.append(svg("svg", { class: up ? "sort" : "sort down", "aria-hidden": "true" }, svg("use", { href: "#sort" })));
    }
  }
}

function filtersSet() {
  return Boolean($("search").value.trim() || $("course").value || $("status").value);
}

function renderEmpty() {
  const box = $("empty");
  const nothing = state.view.length === 0;
  box.hidden = !nothing;
  $("table").hidden = nothing;
  if (!nothing) return;
  const text = $("search").value.trim();
  const show = (title, body, label, onclick, className = "") =>
    box.replaceChildren(el("h2", {}, title), el("p", {}, body), el("button", { type: "button", class: className, onclick }, label));
  if (state.enrollments.length === 0) {
    show("No enrollments yet", "Add the first student with their course and the fee paid so far.", "Add first enrollment", startAdd, "main");
  } else if (state.owingOnly && !filtersSet()) {
    show("Nobody owes a fee", "Every active enrollment has paid its course fee in full.", "Show all enrollments", clearFilters);
  } else {
    show(text ? `No enrollments match “${text}”` : "No enrollments match these filters",
      "Check the spelling or clear the filters.", "Clear filters", clearFilters);
  }
}

function resetFilters() {
  $("search").value = "";
  $("course").value = "";
  $("status").value = "";
  state.owingOnly = false;
}

function clearFilters() {
  resetFilters();
  applyFilters();
  $("search").focus();
}

function applyFilters() {
  if (!state.loaded) return;
  computeView();
  renderList();
}

function renderSkeleton() {
  const columns = ["c-name", "c-course", "c-paid", "c-marks"];
  $("rows").replaceChildren(...Array.from({ length: 8 }, () =>
    el("tr", { class: "skeleton", "aria-hidden": "true" }, ...columns.map((name) => el("td", { class: name }, el("i"))), el("td", { class: "c-status" }))));
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------
async function load() {
  if (!state.loaded) {
    $("notice").hidden = true;
    $("table").hidden = false;
    renderSkeleton();
  }
  try {
    const enrollments = await api("GET", "/enrollments");
    if (state.busy) return; // a save started meanwhile: its answer is newer
    state.enrollments = enrollments;
    state.loaded = true;
    $("notice").hidden = true;
    renderCounts();
    computeView(state.changed);
    renderList();
    if (state.mode === "pay" && state.selected !== null && !current()) {
      state.selected = null;
      renderPanel();
    }
  } catch {
    if (!state.loaded) $("table").hidden = true;
    $("notice").replaceChildren(
      el("span", {}, state.loaded
        ? "The enrollment server isn't responding. The figures below may be out of date."
        : "The enrollment server isn't responding. Check that it is running, then try again."),
      el("button", { type: "button", onclick: load }, "Try again"));
    $("notice").hidden = false;
  }
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------
/** On a wide screen the panel sits beside the list. On a narrow one it opens under the chosen row. */
function placePanel() {
  const panel = $("panel");
  const focused = panel.contains(document.activeElement) ? document.activeElement : null;
  const row = state.selected !== null && $(`row-${state.selected}`);
  const oldRow = document.querySelector("tr.panel-row");
  if (!narrow.matches) $("panel-home").append(panel);
  else if (state.mode !== "add" && row) {
    row.after(el("tr", { role: "row", class: "panel-row" }, el("td", { role: "cell", colspan: "5" }, panel)));
  } else $("above-list").append(panel);
  oldRow?.remove();
  panel.classList.toggle("idle", state.mode === "pay" && state.selected === null);
  if (focused) focused.focus({ preventScroll: true });
}

function formDirty() {
  const form = $("panel").querySelector("form.details");
  return Boolean(form) && [...form.elements].some((input) => input.name && input.value !== input.dataset.start);
}

/** With unsaved values in the form, ask for a decision instead of dropping them. */
function canLeave() {
  if (state.busy) return false;
  if (!formDirty()) return true;
  setMessage("Save or cancel these changes first.", true);
  $("panel").querySelector("form .main").focus();
  return false;
}

function select(id, { focus = false } = {}) {
  if (state.mode !== "pay" || id !== state.selected) {
    if (!canLeave()) return;
    const previous = state.selected;
    state.selected = id;
    state.mode = "pay";
    if (previous !== null) refreshRow(previous);
    renderPanel();
    refreshRow(id); // light the chosen row whichever panel it opened
  }
  if (focus) ($("amount") ?? $("complete") ?? $("edit"))?.focus();
}

function renderPanel() {
  const enrollment = current();
  if (state.mode === "add") renderDetails(null);
  else if (state.mode === "edit" && enrollment) renderDetails(enrollment);
  else if (enrollment) renderPay(enrollment);
  else {
    const key = (name, text) => [el("dt", {}, name), el("dd", {}, text)];
    $("panel").replaceChildren(
      el("h2", {}, "Choose a student"),
      el("p", {}, "Select a row to record a fee payment."),
      el("dl", { class: "keys" },
        ...key("Up, Down", "Choose from the search box"),
        ...key("Enter", "Type the amount paid, then save it"),
        ...key("Esc", "Go back to search")));
  }
  placePanel();
}

function setMessage(text, bad = false) {
  const box = $("message");
  if (!box) return;
  box.textContent = text;
  box.classList.toggle("bad", bad);
}

function setBusy(on, label) {
  state.busy = on;
  const button = $("panel").querySelector(".main");
  if (!button) return;
  button.setAttribute("aria-disabled", String(on));
  for (const input of $("panel").querySelectorAll("input")) input.readOnly = on;
  button.textContent = label;
}

// --- Record a payment ------------------------------------------------------
function renderPay(enrollment) {
  const fee = feeOf(enrollment);
  const head = el("div", { class: "panel-head" },
    el("div", {}, el("h2", {}, enrollment.student_name),
      el("p", {}, `${enrollment.enrollment_id}, ${enrollment.course}, ${enrollment.status}`),
      el("small", {}, enrollment.email)),
    el("button", { type: "button", id: "edit", "aria-label": `Edit ${enrollment.student_name}`, onclick: startEdit }, "Edit"));

  const saved = state.result?.id === enrollment.enrollment_id ? state.result : null;

  // Nothing left to pay: show the figure, and offer Completed when it still applies.
  if (owedOf(enrollment) === 0 || enrollment.status === "Cancelled") {
    const cancelled = enrollment.status === "Cancelled";
    const box = el("div", { class: "full" },
      el("p", {}, saved ? saved.label : cancelled ? "Paid before it was cancelled" : "Paid in full"),
      el("p", { class: "figure" }, saved ? change(saved.before, saved.after) : count(enrollment.fee_paid)),
      el("p", {}, cancelled
        ? "This enrollment is cancelled, so it takes no payments."
        : saved?.note || `Course fee ${count(fee)}`));
    if (enrollment.status === "Active" && !cancelled) {
      box.append(el("button", { type: "button", class: "main", id: "complete", onclick: () => markCompleted(enrollment) }, "Mark Completed"));
    }
    box.append(el("p", { id: "message", class: "message", role: "alert" }));
    $("panel").replaceChildren(head, box);
    return;
  }

  $("panel").replaceChildren(head,
    el("form", { class: "pay", novalidate: true, onsubmit: savePayment },
      el("label", { for: "amount" }, "Amount paid now"),
      el("input", {
        id: "amount", inputmode: "numeric", autocomplete: "off", maxlength: "9", "aria-describedby": "message",
        oninput: () => { state.result = null; refreshPay(); },
      }),
      el("div", { class: "result" }, el("p", { id: "result-label" }), el("p", { id: "result" }), el("p", { id: "result-note" })),
      el("label", { class: "check", id: "complete-row", hidden: true },
        el("input", { type: "checkbox", id: "mark-complete" }), "Also mark the course Completed"),
      el("button", { type: "submit", class: "main", id: "save" }),
      el("p", { id: "message", class: "message", role: "alert" })));
  refreshPay();
}

/** Update the figures in the panel and the marks in the row for what is typed right now. */
function refreshPay() {
  const enrollment = current();
  const input = $("amount");
  if (!enrollment || !input) return;
  const fee = feeOf(enrollment);
  const owed = owedOf(enrollment);
  const typed = input.value.trim();
  const amount = wholeNumber(typed) || null; // 0 is not a payment
  const after = amount && enrollment.fee_paid + amount;
  const problem = typed === "" ? ""
    : !amount ? "Enter a whole amount above 0."
      : amount > owed ? `Only ${count(owed)} is still owed.` : "";

  input.classList.toggle("bad", Boolean(problem));
  input.setAttribute("aria-invalid", String(Boolean(problem)));
  $("save").textContent = `Record ${amount && !problem ? count(amount) : "payment"}`;
  $("complete-row").hidden = !(amount && !problem && after === fee);
  setMessage(problem, true);

  const show = (label, figures, note) => {
    $("result-label").textContent = label;
    $("result").replaceChildren(figures);
    $("result-note").textContent = note;
  };
  const saved = typed === "" && state.result?.id === enrollment.enrollment_id ? state.result : null;
  if (saved) show(saved.label, change(saved.before, saved.after), saved.note);
  else if (amount && !problem) {
    show("Paid after this payment", change(enrollment.fee_paid, after),
      after === fee ? `Paid in full: course fee ${count(fee)}` : `Still owes ${count(fee - after)} of ${count(fee)}`);
  } else show("Paid so far", count(enrollment.fee_paid), `Owes ${count(owed)} of ${count(fee)}`);

  refreshRow(enrollment.enrollment_id, amount && !problem ? { to: after } : undefined);
}

async function savePayment(event) {
  event.preventDefault();
  const enrollment = current();
  if (state.busy || !enrollment) return;
  const amount = wholeNumber($("amount").value);
  if (!amount) {
    setMessage("Enter a whole amount above 0.", true);
    $("amount").focus();
    return;
  }
  const { enrollment_id: id, student_name: name } = enrollment;
  const complete = $("mark-complete").checked && !$("complete-row").hidden;
  const label = $("save").textContent;
  setBusy(true, "Recording…");
  try {
    // Start from the server's figure, so a payment recorded elsewhere is never overwritten.
    const latest = await api("GET", `/enrollments/${id}`);
    const before = latest.fee_paid;
    const fee = feeOf(latest);
    if (before + amount > fee) {
      Object.assign(enrollment, latest);
      setBusy(false, label);
      renderPanel();
      refreshRow(id);
      renderCounts();
      setMessage(`Only ${count(Math.max(fee - before, 0))} is still owed. The list was out of date and is now updated.`, true);
      $("amount")?.focus();
      return;
    }
    const body = { fee_paid: before + amount };
    if (complete) body.status = "Completed";
    const saved = await api("PATCH", `/enrollments/${id}`, body);
    const previous = state.changed;
    Object.assign(enrollment, saved);
    state.changed = id;
    const owed = owedOf(saved);
    const note = owed ? `Still owes ${count(owed)} of ${count(fee)}` : complete ? "Paid in full and marked Completed" : "Paid in full";
    state.result = { id, before, after: saved.fee_paid, note, label: `Recorded ${count(amount)}` };
    setBusy(false, label);
    if (previous !== null && previous !== id) refreshRow(previous);
    renderPanel(); // a payment that clears the fee switches the panel to "paid in full"
    refreshRow(id, { from: before });
    renderCounts();
    addLog(`${name}, paid ${count(amount)}`, change(before, saved.fee_paid), note);
    announce(`${name}, paid ${count(amount)}. Fee paid ${count(before)} to ${count(saved.fee_paid)}. ${note}`);
    backToSearch();
  } catch (error) {
    setBusy(false, label);
    await explain(error, "payment");
  }
}

async function markCompleted(enrollment) {
  if (state.busy) return;
  const { enrollment_id: id, student_name: name } = enrollment;
  setBusy(true, "Saving…");
  try {
    const saved = await api("PATCH", `/enrollments/${id}`, { status: "Completed" });
    const previous = state.changed;
    Object.assign(enrollment, saved);
    state.changed = id;
    state.result = null;
    setBusy(false, "Mark Completed");
    if (previous !== null && previous !== id) refreshRow(previous);
    renderPanel();
    refreshRow(id);
    renderCounts();
    addLog(`${name}, marked Completed`, null);
    announce(`${name} marked Completed.`);
    backToSearch();
  } catch (error) {
    setBusy(false, "Mark Completed");
    await explain(error, "change");
  }
}

function backToSearch() {
  if (narrow.matches) return void document.activeElement?.blur(); // keep the row and its result in view
  $("search").focus();
  $("search").select();
}

/** Say what went wrong. After a conflict or a lost reply, fetch the true figures first. */
async function explain(error, what) {
  if (error.fields.length) {
    const inputs = error.fields.map(({ loc = [], msg }) => {
      const input = $("panel").querySelector(`form.details [name="${loc[loc.length - 1]}"]`);
      if (input) showFieldError(input, msg);
      else setMessage(msg, true);
      return input;
    });
    inputs.find(Boolean)?.focus();
    return;
  }
  // A refused edit names the field it is about: put the reason under that field.
  const form = $("panel").querySelector("form.details");
  const about = !form ? null
    : /already enrolled/i.test(error.message) ? "email"
      : /Completed|Cancelled/.test(error.message) ? "status"
        : /exceeds the .* course fee/i.test(error.message) ? "fee_paid" : null;
  if (about && form.elements[about] && (error.status === 409 || error.status === 422)) {
    showFieldError(form.elements[about], error.message);
    form.elements[about].focus();
    return;
  }
  if (error.status === 404 || error.status === 0) await load();
  if (error.status === 404) return showGone(error.message);
  setMessage(error.status === 0
    ? `The server didn't reply, so this ${what} may not have been saved. Check the list before trying again.`
    : error.status >= 500 ? `The server had a problem and couldn't save this ${what}. Try again.` : error.message, true);
  ($("amount") ?? $("panel").querySelector("form input"))?.focus();
}

function showGone(message) {
  state.mode = "pay";
  state.selected = null;
  renderPanel();
  $("panel").classList.remove("idle");
  $("panel").prepend(el("p", { class: "message bad", role: "alert" }, `${message}. It is no longer in the list.`));
  $("search").focus();
}

// --- Add, edit and delete --------------------------------------------------
function openDetails(mode) {
  const previous = state.selected;
  state.result = null;
  state.mode = mode;
  if (mode === "add") state.selected = null;
  if (previous !== null) refreshRow(previous);
  renderPanel();
  $("panel").querySelector("input").focus();
}

function startAdd() {
  if (state.loaded && canLeave()) openDetails("add");
}

function startEdit() {
  if (!state.busy) openDetails("edit");
}

function cancelDetails() {
  if (state.busy) return;
  const adding = state.mode === "add";
  state.mode = "pay";
  renderPanel();
  (adding ? $("add") : $("edit"))?.focus();
}

function renderDetails(enrollment) {
  const fees = Object.entries(COURSE_FEES).map(([course, fee]) => `${course} ${count(fee)}`).join(", ");
  const hints = {
    email: "Each email can be enrolled once.",
    fee_paid: `Course fees: ${fees}.`,
    status: enrollment?.status === "Cancelled"
      ? "A cancelled enrollment can't be reopened."
      : "Completed needs the full course fee paid.",
  };
  const field = ({ name, label, mode, options, editOnly }) => {
    if (editOnly && !enrollment) return null;
    const start = enrollment ? String(enrollment[name]) : options ? options[0] : "";
    const onchange = (event) => { showFieldError(event.target, ""); setMessage(""); };
    const input = options
      ? el("select", { id: `f-${name}`, name, "aria-describedby": `h-${name} e-${name}`, onchange },
        ...options.map((option) => el("option", { value: option, selected: option === start }, option)))
      : el("input", {
        id: `f-${name}`, name, inputmode: mode, autocomplete: "off", value: start,
        "aria-describedby": `h-${name} e-${name}`, oninput: onchange,
      });
    input.dataset.start = start;
    return el("div", { class: "field" },
      el("label", { for: `f-${name}` }, label),
      input,
      hints[name] ? el("small", { id: `h-${name}` }, hints[name]) : null,
      el("p", { id: `e-${name}`, class: "field-error" }));
  };
  $("panel").replaceChildren(
    el("h2", {}, enrollment ? "Edit enrollment" : "Add enrollment"),
    el("form", { class: "details", novalidate: true, onsubmit: (event) => saveDetails(event, enrollment) },
      ...FIELDS.map(field),
      enrollment ? null : el("p", { class: "field" }, el("small", {}, "New enrollments start as Active.")),
      el("button", { type: "submit", class: "main" }, enrollment ? "Save changes" : "Add enrollment"),
      el("button", { type: "button", class: "wide", onclick: cancelDetails }, "Cancel"),
      el("p", { id: "message", class: "message", role: "alert" })));
  if (enrollment) $("panel").append(renderDelete(enrollment));
}

function showFieldError(input, text) {
  $(`e-${input.name}`).textContent = text;
  input.classList.toggle("bad", Boolean(text));
  input.setAttribute("aria-invalid", String(Boolean(text)));
}

/** Read the form. Returns null after marking each value that can't be sent. */
function readDetails(form) {
  const body = {};
  let first = null;
  for (const { name, label } of FIELDS) {
    const input = form.elements[name];
    if (!input) continue;
    const text = input.value.trim();
    let problem = text === "" ? `${label} is required.` : "";
    body[name] = text;
    if (!problem && name === "email" && !/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(text)) {
      problem = "Enter an email like name@example.com.";
    }
    if (!problem && name === "fee_paid") {
      body.fee_paid = wholeNumber(text);
      const fee = COURSE_FEES[form.elements.course.value];
      if (body.fee_paid === null) problem = "Enter a whole amount, 0 or more.";
      else if (fee !== undefined && body.fee_paid > fee) problem = `The ${form.elements.course.value} fee is ${count(fee)}.`;
    }
    showFieldError(input, problem);
    if (problem) first ??= input;
  }
  first?.focus();
  return first ? null : body;
}

async function saveDetails(event, enrollment) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.currentTarget;
  const body = readDetails(form);
  if (!body) return;
  if (enrollment) {
    // Send only what was changed, so a payment recorded meanwhile isn't overwritten.
    for (const name of Object.keys(body)) {
      if (form.elements[name].value.trim() === form.elements[name].dataset.start) delete body[name];
    }
    if (Object.keys(body).length === 0) return cancelDetails();
  }
  const label = enrollment ? "Save changes" : "Add enrollment";
  setBusy(true, enrollment ? "Saving…" : "Adding…");
  try {
    const saved = enrollment
      ? await api("PATCH", `/enrollments/${enrollment.enrollment_id}`, body)
      : await api("POST", "/enrollments", body);
    setBusy(false, label);
    const id = saved.enrollment_id;
    const before = find(id)?.fee_paid;
    if (enrollment) state.enrollments = state.enrollments.map((e) => (e.enrollment_id === id ? saved : e));
    else state.enrollments.push(saved);
    state.changed = id;
    state.selected = id;
    state.mode = "pay";
    renderCounts();
    if (!enrollment) {
      computeView();
      if (!state.view.includes(id)) { resetFilters(); computeView(); } // never hide what was just added
    }
    renderPanel();
    renderList();
    const what = !enrollment ? "added"
      : body.status && Object.keys(body).length === 1 ? `marked ${saved.status}` : "details changed";
    const text = `${saved.student_name}, ${what}`;
    const feeChanged = enrollment && body.fee_paid !== undefined;
    addLog(text, feeChanged ? change(before, saved.fee_paid) : enrollment ? null : count(saved.fee_paid));
    announce(`${text}.`);
    $(`row-${id}`)?.scrollIntoView({ block: "nearest" });
    backToSearch();
  } catch (error) {
    setBusy(false, label);
    await explain(error, enrollment ? "change" : "enrollment");
  }
}

function renderDelete(enrollment) {
  const box = el("section", { class: "delete", "aria-label": "Delete enrollment" });
  const offer = () => el("button", { type: "button", class: "danger", onclick: ask }, "Delete this enrollment");
  function ask() {
    const confirm = el("button", { type: "button", class: "danger solid", onclick: () => remove(enrollment, box) }, "Delete enrollment");
    const keep = el("button", { type: "button", onclick: () => { box.replaceChildren(offer()); box.firstChild.focus(); } }, "Keep it");
    box.replaceChildren(el("p", {}, `Delete ${enrollment.student_name}'s ${enrollment.course} enrollment? This can't be undone.`), confirm, keep);
    keep.focus();
  }
  box.append(offer());
  return box;
}

async function remove(enrollment, box) {
  if (state.busy) return;
  state.busy = true;
  box.querySelector(".solid").textContent = "Deleting…";
  try {
    await api("DELETE", `/enrollments/${enrollment.enrollment_id}`);
    state.busy = false;
    state.enrollments = state.enrollments.filter((e) => e.enrollment_id !== enrollment.enrollment_id);
    state.selected = null;
    state.changed = null;
    state.mode = "pay";
    renderCounts();
    renderPanel();
    applyFilters();
    addLog(`${enrollment.student_name}, deleted`, null);
    announce(`${enrollment.student_name} deleted.`);
    $("search").focus();
  } catch (error) {
    state.busy = false;
    await load();
    if (!current()) return showGone(error.status ? error.message : `Enrollment ${enrollment.enrollment_id} not found`);
    box.replaceWith(renderDelete(current()));
    setMessage(error.status === 0
      ? "The server didn't reply, so the enrollment may not have been deleted. Try again."
      : error.message, true);
  }
}

// ---------------------------------------------------------------------------
// Changes made since the page was opened (the API keeps no history)
// ---------------------------------------------------------------------------
function addLog(text, figures, note = "") {
  $("log").hidden = false;
  $("log-list").prepend(el("li", {},
    el("span", {}, text, note ? el("small", {}, note) : null),
    figures === null ? null : el("b", {}, figures)));
}

function announce(text) {
  $("live").textContent = "";
  setTimeout(() => { $("live").textContent = text; }, 50);
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
$("search").addEventListener("input", applyFilters);
$("course").addEventListener("change", applyFilters);
$("status").addEventListener("change", applyFilters);
$("show-all").addEventListener("click", () => { state.owingOnly = false; applyFilters(); });
$("show-owing").addEventListener("click", () => { state.owingOnly = true; applyFilters(); });
$("add").addEventListener("click", startAdd);

for (const button of document.querySelectorAll("[data-sort]")) {
  button.addEventListener("click", () => {
    const key = button.dataset.sort;
    state.sort = { key, dir: state.sort.key === key ? -state.sort.dir : 1 };
    applyFilters();
  });
}

$("search").addEventListener("keydown", (event) => {
  if (!state.view.length) return;
  const at = state.view.indexOf(state.selected);
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = state.view[at === -1 ? 0 : Math.min(Math.max(at + step, 0), state.view.length - 1)];
    select(next);
    if (state.selected !== next) return;
    $(`row-${next}`).scrollIntoView({ block: "nearest" });
    const e = current();
    announce(`${e.student_name}, ${e.course}, ${e.status}. Paid ${count(e.fee_paid)} of ${count(feeOf(e))}.`);
  } else if (event.key === "Enter") {
    event.preventDefault();
    select(at === -1 ? state.view[0] : state.selected, { focus: true }); // a listed selection wins, else the first match
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || state.busy || document.activeElement === $("search")) return;
  if (state.mode !== "pay") {
    if (canLeave()) cancelDetails();
    return;
  }
  if ($("amount")?.value) { $("amount").value = ""; refreshPay(); }
  $("search").focus();
  $("search").select();
});

narrow.addEventListener("change", placePanel);
document.addEventListener("visibilitychange", () => {
  // Someone else may have recorded a payment while this tab was in the background.
  if (!document.hidden && state.loaded && !state.busy && state.mode === "pay") load();
});
addEventListener("beforeunload", (event) => { if (formDirty()) event.preventDefault(); });

renderPanel();
load();
