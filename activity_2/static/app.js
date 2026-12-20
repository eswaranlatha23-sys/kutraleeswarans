"use strict";

// The API's rules are the truth. This file previews them, sends the request,
// and shows the server's own message whenever it refuses.

const $ = (id) => document.getElementById(id);
const SVG = "http://www.w3.org/2000/svg";
const narrow = matchMedia("(max-width: 960px)");

const FIELDS = [
  { name: "product_name", label: "Product name" },
  { name: "category", label: "Category", list: "categories" },
  { name: "unit_price", label: "Price", mode: "decimal" },
  { name: "quantity", label: "Stock", mode: "numeric" },
  { name: "reorder_level", label: "Reorder level", mode: "numeric" },
];

const state = {
  products: [],
  loaded: false,
  view: [],          // product IDs in the order shown; only filters, sorting and loading change it
  selected: null,
  mode: "move",      // "move" | "add" | "edit"
  action: "sell",    // "sell" | "restock"
  sort: { key: null, dir: 1 },
  lowOnly: false,
  changed: null,     // last saved product: its row stays lit until the next save
  result: null,      // last saved sale or restock, shown in the panel until the next input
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
const money = (n) =>
  n.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
const isLow = (p) => p.quantity <= p.reorder_level;
const statusText = (p) => (p.quantity === 0 ? "Out of stock" : isLow(p) ? "Low" : "");
const find = (id) => state.products.find((p) => p.product_id === id);
const current = () => find(state.selected);

function change(before, after) {
  return el("span", { class: "change" }, count(before),
    svg("svg", { class: "arrow", "aria-hidden": "true" }, svg("use", { href: "#arrow" })),
    el("span", { class: "sr" }, " to "), count(after));
}

/** A whole number typed by a person, or null when it isn't one. */
function wholeNumber(text) {
  const value = text.trim();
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
// Unit marks: one mark is one unit, until a row needs a bigger scale
// ---------------------------------------------------------------------------
const MARK = { width: 11, pitch: 14, height: 24, top: 7, most: 25, lineGap: 4 };

/** Units per mark: the smallest of 1, 2, 5, 10, 20, 50, 100... that fits the row. */
function scaleFor(most) {
  for (let power = 1; ; power *= 10) {
    for (const step of [1, 2, 5]) if (most / (step * power) <= MARK.most) return step * power;
  }
}

function segments(from, to, scale, line, className) {
  const out = [];
  if (from >= to) return out;
  for (let i = Math.floor(from / scale); i * scale < to; i++) {
    const base = i * scale;
    const start = Math.max(from, base);
    const end = Math.min(to, base + scale);
    const shift = line > 0 && base >= line ? MARK.lineGap : 0; // room for the reorder line
    const x = i * MARK.pitch + ((start - base) / scale) * MARK.width + shift;
    const width = Math.max(((end - start) / scale) * MARK.width, 1.5);
    out.push(svg("rect", { class: className, x: x.toFixed(2), y: MARK.top, width: width.toFixed(2), height: MARK.height }));
  }
  return out;
}

/**
 * Draw stock as marks. `to` previews a quantity before saving;
 * `from` replays the change once, right after it was saved.
 */
function drawMarks(product, { to = null, from = null } = {}) {
  const now = product.quantity;
  const line = product.reorder_level;
  const other = to ?? from ?? now;
  const most = Math.max(now, line, other);
  const scale = scaleFor(most);

  const solid = Math.min(now, other);
  const top = Math.max(now, other);
  const kind = to !== null ? "pending" : from > now ? "left" : "arrived";
  const parts = [
    ...segments(0, solid, scale, line, "unit"),
    ...segments(solid, top, scale, line, `unit ${kind}`),
    ...segments(top, line, scale, line, "unit missing"),
  ];
  if (line > 0) {
    const whole = Math.floor(line / scale);
    const part = line / scale - whole;
    const x = (whole * MARK.pitch + (part ? part * MARK.width : 0.5)).toFixed(2);
    parts.push(svg("path", { class: "line-halo", d: `M${x} 0V38` }), svg("path", { class: "line", d: `M${x} 0V38` }));
  }

  const width = Math.max(Math.ceil(most / scale) * MARK.pitch + 6, 8);
  return [
    svg("svg", { class: "marks", width, height: 38, viewBox: `0 0 ${width} 38`, "aria-hidden": "true" }, ...parts),
    scale > 1 ? el("small", { class: "scale" }, `1 mark = ${count(scale)} units`) : null,
    el("span", { class: "sr" }, `Reorder level ${count(line)}`),
  ];
}

// ---------------------------------------------------------------------------
// Product list
// ---------------------------------------------------------------------------
function computeView(keep = null) {
  const text = $("search").value.trim().toLowerCase();
  const category = $("category").value.toLowerCase();
  const { key, dir } = state.sort;
  const list = state.products.filter((p) =>
    (!text || p.product_name.toLowerCase().includes(text) || String(p.product_id).includes(text)) &&
    (!category || p.category.toLowerCase() === category) &&
    (!state.lowOnly || isLow(p) || p.product_id === keep));
  if (key) {
    list.sort((a, b) => dir * (typeof a[key] === "string"
      ? a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: "base" })
      : a[key] - b[key]) || a.product_id - b.product_id);
  }
  state.view = list.map((p) => p.product_id);
}

function buildRow(product, marks) {
  const id = product.product_id;
  const cell = (className, ...children) => el("td", { role: "cell", class: className }, ...children);
  const classes = ["product", isLow(product) && "low", id === state.selected && "selected", id === state.changed && "changed"];
  return el("tr", {
    role: "row",
    id: `row-${id}`,
    class: classes.filter(Boolean).join(" "),
    onclick: () => select(id, { focus: true }),
  },
  cell("c-name", el("button", { type: "button", class: "pick", "aria-pressed": String(id === state.selected) },
    product.product_name, el("small", {}, String(id)))),
  cell("c-cat", product.category),
  cell("c-price num", money(product.unit_price)),
  cell("c-qty num", count(product.quantity)),
  cell("c-marks", ...drawMarks(product, marks)),
  cell("c-status", statusText(product)));
}

/** Redraw one row in place, so the list never jumps under the person using it. */
function refreshRow(id, marks) {
  const old = $(`row-${id}`);
  const product = find(id);
  if (!old || !product) return;
  const hadFocus = old.contains(document.activeElement);
  const fresh = buildRow(product, marks);
  old.replaceWith(fresh);
  if (hadFocus) fresh.querySelector("button").focus();
}

function renderCounts() {
  $("count-all").textContent = count(state.products.length);
  $("count-low").textContent = count(state.products.filter(isLow).length);
  const names = new Map(); // the API compares categories without case, so group them the same way
  for (const { category } of state.products) {
    if (!names.has(category.toLowerCase())) names.set(category.toLowerCase(), category);
  }
  const sorted = [...names.values()].sort((a, b) => a.localeCompare(b));
  const chosen = $("category").value.toLowerCase();
  const options = () => sorted.map((name) => el("option", { value: name }, name));
  $("category").replaceChildren(el("option", { value: "" }, "All categories"), ...options());
  $("category").value = names.get(chosen) ?? "";
  $("categories").replaceChildren(...options());
}

function renderList() {
  const focused = document.activeElement;
  const focusedRow = focused?.closest("tr.product")?.id;
  $("panel-home").append($("panel")); // keep the panel safe while rows are replaced
  $("rows").replaceChildren(...state.view.map((id) => buildRow(find(id))));
  $("table").setAttribute("aria-busy", "false");
  $("show-all").setAttribute("aria-pressed", String(!state.lowOnly));
  $("show-low").setAttribute("aria-pressed", String(state.lowOnly));
  renderSort();
  renderEmpty();
  placePanel();
  if (state.mode === "move") refreshMove(); // put back the preview of a typed quantity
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

function renderEmpty() {
  const box = $("empty");
  const nothing = state.view.length === 0;
  box.hidden = !nothing;
  $("table").hidden = nothing;
  if (!nothing) return;
  const text = $("search").value.trim();
  const show = (title, body, label, onclick, className = "") =>
    box.replaceChildren(el("h2", {}, title), el("p", {}, body), el("button", { type: "button", class: className, onclick }, label));
  if (state.products.length === 0) {
    show("No products yet", "Add the first product with its price, stock and reorder level.", "Add first product", startAdd, "main");
  } else if (state.lowOnly && !text && !$("category").value) {
    show("Nothing is low", "Every product is above its reorder level.", "Show all products", clearFilters);
  } else {
    show(text ? `No products match “${text}”` : "No products match these filters",
      "Check the spelling or clear the filters.", "Clear filters", clearFilters);
  }
}

function resetFilters() {
  $("search").value = "";
  $("category").value = "";
  state.lowOnly = false;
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
  const columns = ["c-name", "c-cat", "c-price", "c-qty", "c-marks"];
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
    const products = await api("GET", "/products");
    if (state.busy) return; // a save started meanwhile: its answer is newer
    state.products = products;
    state.loaded = true;
    $("notice").hidden = true;
    renderCounts();
    computeView(state.changed);
    renderList();
    if (state.mode === "move" && state.selected !== null && !current()) {
      state.selected = null;
      renderPanel();
    }
  } catch {
    if (!state.loaded) $("table").hidden = true;
    $("notice").replaceChildren(
      el("span", {}, state.loaded
        ? "The inventory server isn't responding. The figures below may be out of date."
        : "The inventory server isn't responding. Check that it is running, then try again."),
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
    row.after(el("tr", { role: "row", class: "panel-row" }, el("td", { role: "cell", colspan: "6" }, panel)));
  } else $("above-list").append(panel);
  oldRow?.remove();
  panel.classList.toggle("idle", state.mode === "move" && state.selected === null);
  if (focused) focused.focus({ preventScroll: true });
}

function formDirty() {
  const form = $("panel").querySelector("form.details");
  return Boolean(form) && FIELDS.some(({ name }) => form.elements[name].value !== form.elements[name].defaultValue);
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
  if (state.mode !== "move" || id !== state.selected) {
    if (!canLeave()) return;
    const previous = state.selected;
    state.selected = id;
    state.mode = "move";
    if (previous !== null) refreshRow(previous);
    renderPanel();
  }
  if (focus) $("quantity")?.focus();
}

function renderPanel() {
  const product = current();
  if (state.mode === "add") renderDetails(null);
  else if (state.mode === "edit" && product) renderDetails(product);
  else if (product) renderMove(product);
  else {
    const key = (name, text) => [el("dt", {}, name), el("dd", {}, text)];
    $("panel").replaceChildren(
      el("h2", {}, "Choose a product"),
      el("p", {}, "Select a row to sell or restock it."),
      el("dl", { class: "keys" },
        ...key("Up, Down", "Choose from the search box"),
        ...key("Enter", "Set a quantity, then save it"),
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
  const button = $("panel").querySelector("form .main");
  button.setAttribute("aria-disabled", String(on));
  for (const input of $("panel").querySelectorAll("input")) input.readOnly = on;
  button.textContent = label;
}

// --- Sell and restock ------------------------------------------------------
function renderMove(product) {
  const choice = (value, label) => el("label", {},
    el("input", {
      type: "radio", name: "action", value, checked: state.action === value,
      onchange: () => { state.action = value; state.result = null; refreshMove(); },
    }), el("span", {}, label));
  $("panel").replaceChildren(
    el("div", { class: "panel-head" },
      el("div", {}, el("h2", {}, product.product_name), el("p", { id: "facts" })),
      el("button", { type: "button", id: "edit", "aria-label": `Edit ${product.product_name}`, onclick: startEdit }, "Edit")),
    el("form", { class: "move", novalidate: true, onsubmit: saveMove },
      el("fieldset", { class: "seg" }, el("legend", { class: "sr" }, "What happened"), choice("sell", "Sell"), choice("restock", "Restock")),
      el("label", { for: "quantity" }, "Quantity"),
      el("input", {
        id: "quantity", inputmode: "numeric", autocomplete: "off", maxlength: "9", "aria-describedby": "message",
        oninput: () => { state.result = null; refreshMove(); },
      }),
      el("div", { class: "result" }, el("p", { id: "result-label" }), el("p", { id: "result" }), el("p", { id: "result-note" })),
      el("button", { type: "submit", class: "main", id: "save" }),
      el("p", { id: "message", class: "message", role: "alert" })));
  refreshMove();
}

/** Update the figures in the panel and the marks in the row for what is typed right now. */
function refreshMove() {
  const product = current();
  const input = $("quantity");
  if (!product || !input) return;
  const selling = state.action === "sell";
  const typed = input.value.trim();
  const amount = wholeNumber(typed) || null; // 0 is not a quantity to move
  const after = amount && product.quantity + (selling ? -amount : amount);
  const problem = typed === "" ? ""
    : !amount ? "Enter a whole number above 0."
      : after < 0 ? `Only ${count(product.quantity)} in stock.` : "";

  $("facts").textContent = `${product.product_id}, ${product.category}, ${money(product.unit_price)} each`;
  input.classList.toggle("bad", Boolean(problem));
  input.setAttribute("aria-invalid", String(Boolean(problem)));
  $("save").textContent = `${selling ? "Sell" : "Restock"}${amount ? ` ${count(amount)}` : ""}`;
  setMessage(problem, true);

  const show = (label, figures, note) => {
    $("result-label").textContent = label;
    $("result").replaceChildren(figures);
    $("result-note").textContent = note;
  };
  const saved = typed === "" && state.result?.id === product.product_id ? state.result : null;
  if (saved) show(saved.label, change(saved.before, saved.after), saved.note);
  else if (amount && !problem) {
    const total = selling ? `Total ${money((Math.round(product.unit_price * 100) * amount) / 100)}` : "";
    const low = after <= product.reorder_level
      ? `${after === 0 ? "Out of stock" : "Low"}: reorder level is ${count(product.reorder_level)}` : "";
    show(selling ? "Stock after sale" : "Stock after restock", change(product.quantity, after), [total, low].filter(Boolean).join(". "));
  } else show("In stock", count(product.quantity), `Reorder level ${count(product.reorder_level)}`);

  refreshRow(product.product_id, amount && !problem ? { to: after } : undefined);
}

async function saveMove(event) {
  event.preventDefault();
  const product = current();
  if (state.busy || !product) return;
  const amount = wholeNumber($("quantity").value);
  if (!amount) {
    setMessage("Enter a whole number above 0.", true);
    $("quantity").focus();
    return;
  }
  const { product_id: id, product_name: name } = product;
  const selling = state.action === "sell";
  const label = $("save").textContent;
  setBusy(true, selling ? "Selling…" : "Restocking…");
  try {
    const reply = await api("POST", `/products/${id}/${selling ? "sell" : "restock"}`, { quantity: amount });
    // Work back from the server's figure, so "before" is right even if this list was out of date.
    const after = selling ? reply.remaining_quantity : reply.new_quantity;
    const before = selling ? after + amount : after - amount;
    const note = selling ? `Total ${money(reply.total_amount)}` : "";
    const done = `${selling ? "sold" : "restocked"} ${count(amount)}`;
    const previous = state.changed;
    product.quantity = after;
    state.changed = id;
    state.result = { id, before, after, note, label: done[0].toUpperCase() + done.slice(1) };
    setBusy(false, label);
    $("quantity").value = "";
    if (previous !== null && previous !== id) refreshRow(previous);
    refreshMove();
    refreshRow(id, { from: before });
    renderCounts();
    addLog(`${name}, ${done}`, change(before, after), note);
    announce(`${name}, ${done}. Stock ${count(before)} to ${count(after)}. ${note}`);
    backToSearch();
  } catch (error) {
    setBusy(false, label);
    await explain(error, selling ? "sale" : "restock");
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
  if (error.status === 404 || error.status === 409 || error.status === 0) await load();
  if (error.status === 404) return showGone(error.message);
  setMessage(error.status === 0
    ? `The server didn't reply, so this ${what} may not have been saved. Check the list before trying again.`
    : error.status >= 500 ? `The server had a problem and couldn't save this ${what}. Try again.` : error.message, true);
  ($("quantity") ?? $("panel").querySelector("form input"))?.focus();
}

function showGone(message) {
  state.mode = "move";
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
  state.mode = "move";
  renderPanel();
  (adding ? $("add") : $("edit")).focus();
}

function renderDetails(product) {
  const hints = { quantity: product && "Only to correct a wrong count.", reorder_level: "Low at or below this number." };
  const field = ({ name, label, mode, list }) => el("div", { class: "field" },
    el("label", { for: `f-${name}` }, label),
    el("input", {
      id: `f-${name}`, name, list, inputmode: mode, autocomplete: "off",
      value: product ? String(product[name]) : "",
      "aria-describedby": `h-${name} e-${name}`,
      oninput: (event) => { showFieldError(event.target, ""); setMessage(""); },
    }),
    hints[name] ? el("small", { id: `h-${name}` }, hints[name]) : null,
    el("p", { id: `e-${name}`, class: "field-error" }));
  $("panel").replaceChildren(
    el("h2", {}, product ? "Edit product" : "Add product"),
    el("form", { class: "details", novalidate: true, onsubmit: (event) => saveDetails(event, product) },
      ...FIELDS.map(field),
      el("button", { type: "submit", class: "main" }, product ? "Save changes" : "Add product"),
      el("button", { type: "button", class: "wide", onclick: cancelDetails }, "Cancel"),
      el("p", { id: "message", class: "message", role: "alert" })));
  if (product) $("panel").append(renderDelete(product));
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
    const text = input.value.trim();
    let problem = text === "" ? `${label} is required.` : "";
    body[name] = text; // the price stays text, so the server gets the exact decimal
    if (!problem && name === "unit_price" && !(/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(text) && Number(text) > 0)) {
      problem = "Enter a price above 0, with at most 2 decimals.";
    }
    if (!problem && (name === "quantity" || name === "reorder_level")) {
      body[name] = wholeNumber(text);
      if (body[name] === null) problem = "Enter a whole number, 0 or more.";
    }
    showFieldError(input, problem);
    if (problem) first ??= input;
  }
  first?.focus();
  return first ? null : body;
}

async function saveDetails(event, product) {
  event.preventDefault();
  if (state.busy) return;
  const form = event.currentTarget;
  const body = readDetails(form);
  if (!body) return;
  if (product) {
    // Send only what was changed, so a sale made meanwhile isn't overwritten.
    for (const { name } of FIELDS) {
      if (form.elements[name].value.trim() === form.elements[name].defaultValue) delete body[name];
    }
    if (Object.keys(body).length === 0) return cancelDetails();
  }
  const label = product ? "Save changes" : "Add product";
  setBusy(true, product ? "Saving…" : "Adding…");
  try {
    const saved = product
      ? await api("PATCH", `/products/${product.product_id}`, body)
      : await api("POST", "/products", body);
    setBusy(false, label);
    const id = saved.product_id;
    const before = find(id)?.quantity;
    if (product) state.products = state.products.map((p) => (p.product_id === id ? saved : p));
    else state.products.push(saved);
    state.changed = id;
    state.selected = id;
    state.mode = "move";
    renderCounts();
    if (!product) {
      computeView();
      if (!state.view.includes(id)) { resetFilters(); computeView(); } // never hide what was just added
    }
    renderPanel();
    renderList();
    const corrected = product && body.quantity !== undefined;
    const text = `${saved.product_name}, ${corrected ? "count corrected" : product ? "details changed" : "added"}`;
    addLog(text, corrected ? change(before, saved.quantity) : product ? null : count(saved.quantity));
    announce(`${text}.`);
    $(`row-${id}`)?.scrollIntoView({ block: "nearest" });
    backToSearch();
  } catch (error) {
    setBusy(false, label);
    await explain(error, product ? "change" : "product");
  }
}

function renderDelete(product) {
  const box = el("section", { class: "delete", "aria-label": "Delete product" });
  const offer = () => el("button", { type: "button", class: "danger", onclick: ask }, "Delete this product");
  function ask() {
    const confirm = el("button", { type: "button", class: "danger solid", onclick: () => remove(product, box) }, "Delete product");
    const keep = el("button", { type: "button", onclick: () => { box.replaceChildren(offer()); box.firstChild.focus(); } }, "Keep it");
    box.replaceChildren(el("p", {}, `Delete ${product.product_name}? This can't be undone.`), confirm, keep);
    keep.focus();
  }
  box.append(product.quantity > 0
    ? el("p", {}, `You can delete this product once its stock is 0. It has ${count(product.quantity)} now.`)
    : offer());
  return box;
}

async function remove(product, box) {
  if (state.busy) return;
  state.busy = true;
  box.querySelector(".solid").textContent = "Deleting…";
  try {
    await api("DELETE", `/products/${product.product_id}`);
    state.busy = false;
    state.products = state.products.filter((p) => p.product_id !== product.product_id);
    state.selected = null;
    state.changed = null;
    state.mode = "move";
    renderCounts();
    renderPanel();
    applyFilters();
    addLog(`${product.product_name}, deleted`, null);
    announce(`${product.product_name} deleted.`);
    $("search").focus();
  } catch (error) {
    state.busy = false;
    await load();
    if (!current()) return showGone(error.status ? error.message : `Product ${product.product_id} not found`);
    box.replaceWith(renderDelete(current()));
    setMessage(error.status === 0
      ? "The server didn't reply, so the product may not have been deleted. Try again."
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
$("category").addEventListener("change", applyFilters);
$("show-all").addEventListener("click", () => { state.lowOnly = false; applyFilters(); });
$("show-low").addEventListener("click", () => { state.lowOnly = true; applyFilters(); });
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
    const product = current();
    announce(`${product.product_name}, ${count(product.quantity)} in stock. ${statusText(product)}`);
  } else if (event.key === "Enter") {
    event.preventDefault();
    select(at === -1 ? state.view[0] : state.selected, { focus: true }); // a listed selection wins, else the first match
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || state.busy || document.activeElement === $("search")) return;
  if (state.mode !== "move") {
    if (canLeave()) cancelDetails();
    return;
  }
  if ($("quantity")?.value) { $("quantity").value = ""; refreshMove(); }
  $("search").focus();
  $("search").select();
});

narrow.addEventListener("change", placePanel);
document.addEventListener("visibilitychange", () => {
  // Someone else may have sold stock while this tab was in the background.
  if (!document.hidden && state.loaded && !state.busy && state.mode === "move") load();
});
addEventListener("beforeunload", (event) => { if (formDirty()) event.preventDefault(); });

renderPanel();
load();
