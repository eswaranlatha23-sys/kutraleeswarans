import { useEffect, useMemo, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { api, asApiError, type ApiError } from "./api";
import { Change } from "./Change";
import { DetailsPanel } from "./DetailsPanel";
import { count, money, wholeNumber } from "./format";
import { useAfterRender, useMediaQuery, useStore } from "./hooks";
import { categoryNames, computeView, FIELDS, isFieldName, isLow, previewMove, readDetails, statusText } from "./inventory";
import { MovePanel } from "./MovePanel";
import { ProductRow, SkeletonRows } from "./ProductRow";
import type {
  Action, Draft, FieldErrors, FieldName, Filters, LogEntry, MarkOptions, Message, Mode,
  Product, RestockResult, SaleResult, SavedResult, Sort, SortKey,
} from "./types";

const NO_MESSAGE: Message = { text: "", bad: false };
const NO_FILTERS: Filters = { search: "", category: "", lowOnly: false };
const EMPTY_DRAFT = Object.fromEntries(FIELDS.map((f) => [f.name, ""])) as Draft;

interface State {
  products: Product[];
  loaded: boolean;
  loadFailed: boolean;
  filters: Filters;
  sort: Sort;
  view: number[];               // product IDs in the order shown; only filters, sorting and loading change it
  selected: number | null;
  mode: Mode;
  action: Action;
  changed: number | null;       // last saved product: its row stays lit until the next save
  result: SavedResult | null;   // last saved sale or restock, shown in the panel until the next input
  replay: { id: number; from: number } | null; // the saved change, drawn once in its row
  busyLabel: string | null;     // not null while a save is on its way
  deleting: boolean;
  deleteAsk: boolean;
  qty: string;
  draft: Draft;
  start: Draft;                 // the form's values when it opened, to tell what changed
  fieldErrors: FieldErrors;
  message: Message;
  gone: string | null;          // the chosen product was deleted somewhere else
  log: LogEntry[];
  live: string;                 // read out by screen readers
}

const INITIAL: State = {
  products: [], loaded: false, loadFailed: false,
  filters: NO_FILTERS, sort: { key: null, dir: 1 }, view: [],
  selected: null, mode: "move", action: "sell",
  changed: null, result: null, replay: null,
  busyLabel: null, deleting: false, deleteAsk: false,
  qty: "", draft: EMPTY_DRAFT, start: EMPTY_DRAFT, fieldErrors: {},
  message: NO_MESSAGE, gone: null, log: [], live: "",
};

const COLUMNS: { key: SortKey | null; label: ReactNode; className: string }[] = [
  { key: "product_name", label: "Product", className: "c-name" },
  { key: "category", label: "Category", className: "c-cat" },
  { key: "unit_price", label: "Price", className: "c-price num" },
  { key: "quantity", label: "Stock", className: "c-qty num" },
  { key: null, label: "Line marks reorder level", className: "c-marks" },
  { key: null, label: "Status", className: "c-status" },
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
  const find = (id: number | null) => get().products.find((p) => p.product_id === id);
  const focusId = (id: string) => after(() => document.getElementById(id)?.focus());
  const focusSearch = () => after(() => { searchRef.current?.focus(); searchRef.current?.select(); });
  const scrollToRow = (id: number) => after(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: "nearest" }));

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

  // --- Loading ---------------------------------------------------------------
  async function load() {
    if (!get().loaded) update({ loadFailed: false });
    try {
      const products = await api<Product[]>("GET", "/products");
      const st = get();
      if (st.busyLabel !== null || st.deleting) return; // a save started meanwhile: its answer is newer
      const stillThere = products.some((p) => p.product_id === st.selected);
      update({
        products, loaded: true, loadFailed: false, replay: null,
        view: computeView(products, st.filters, st.sort, st.changed),
        selected: st.mode === "move" && !stillThere ? null : st.selected,
      });
    } catch {
      update({ loadFailed: true });
    }
  }

  // --- Filters ---------------------------------------------------------------
  function applyFilters(patch: Partial<Filters>, sort = get().sort) {
    const st = get();
    const filters = { ...st.filters, ...patch };
    update({ filters, sort, replay: null, view: st.loaded ? computeView(st.products, filters, sort) : st.view });
  }

  function clearFilters() {
    applyFilters(NO_FILTERS);
    focusId("search");
  }

  function sortBy(key: SortKey) {
    const { sort } = get();
    applyFilters({}, { key, dir: sort.key === key ? (-sort.dir as 1 | -1) : 1 });
  }

  // --- Choosing a product ----------------------------------------------------
  function formDirty(st = get()) {
    return st.mode !== "move" && FIELDS.some(({ name }) => st.draft[name] !== st.start[name]);
  }

  /** With unsaved values in the form, ask for a decision instead of dropping them. */
  function canLeave() {
    const st = get();
    if (st.busyLabel !== null || st.deleting) return false;
    if (!formDirty(st)) return true;
    update({ message: { text: "Save or cancel these changes first.", bad: true } });
    after(() => document.querySelector<HTMLElement>("#panel form .main")?.focus());
    return false;
  }

  function select(id: number, focus = false) {
    const st = get();
    if (st.mode !== "move" || id !== st.selected) {
      if (!canLeave()) return;
      update({ selected: id, mode: "move", qty: "", message: NO_MESSAGE, gone: null, replay: null });
    }
    if (focus) focusId("quantity");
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
      const product = find(next);
      if (product) announce(`${product.product_name}, ${count(product.quantity)} in stock. ${statusText(product)}`);
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(at === -1 ? st.view[0] : st.view[at], true); // a listed selection wins, else the first match
    }
  }

  // --- Sell and restock ------------------------------------------------------
  async function saveMove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const st = get();
    const product = find(st.selected);
    if (st.busyLabel !== null || !product) return;
    const amount = wholeNumber(st.qty);
    if (!amount) {
      update({ message: { text: "Enter a whole number above 0.", bad: true } });
      focusId("quantity");
      return;
    }
    const { product_id: id, product_name: name } = product;
    const selling = st.action === "sell";
    update({ busyLabel: selling ? "Selling…" : "Restocking…" });
    try {
      // Work back from the server's figure, so "before" is right even if this list was out of date.
      let afterQty: number;
      let note = "";
      if (selling) {
        const reply = await api<SaleResult>("POST", `/products/${id}/sell`, { quantity: amount });
        afterQty = reply.remaining_quantity;
        note = `Total ${money(reply.total_amount)}`;
      } else {
        const reply = await api<RestockResult>("POST", `/products/${id}/restock`, { quantity: amount });
        afterQty = reply.new_quantity;
      }
      const before = selling ? afterQty + amount : afterQty - amount;
      const done = `${selling ? "sold" : "restocked"} ${count(amount)}`;
      update((now) => ({
        busyLabel: null,
        products: now.products.map((p) => (p.product_id === id ? { ...p, quantity: afterQty } : p)),
        changed: id,
        result: { id, before, after: afterQty, note, label: done[0].toUpperCase() + done.slice(1) },
        replay: { id, from: before },
        qty: "",
        message: NO_MESSAGE,
      }));
      addLog(`${name}, ${done}`, { before, after: afterQty }, note);
      announce(`${name}, ${done}. Stock ${count(before)} to ${count(afterQty)}. ${note}`);
      backToSearch();
    } catch (error) {
      update({ busyLabel: null });
      await explain(asApiError(error), selling ? "sale" : "restock");
    }
  }

  /** Say what went wrong. After a conflict or a lost reply, fetch the true figures first. */
  async function explain(error: ApiError, what: string) {
    if (error.fields.length) {
      const st = get();
      const fieldErrors = { ...st.fieldErrors };
      let message = st.message;
      let first: FieldName | null = null;
      for (const { loc = [], msg } of error.fields) {
        const name = String(loc[loc.length - 1]);
        if (st.mode !== "move" && isFieldName(name)) {
          fieldErrors[name] = msg;
          first ??= name;
        } else message = { text: msg, bad: true };
      }
      update({ fieldErrors, message });
      if (first) focusId(`f-${first}`);
      return;
    }
    if (error.status === 404 || error.status === 409 || error.status === 0) await load();
    if (error.status === 404) return showGone(error.message);
    update({
      message: {
        bad: true,
        text: error.status === 0
          ? `The server didn't reply, so this ${what} may not have been saved. Check the list before trying again.`
          : error.status >= 500 ? `The server had a problem and couldn't save this ${what}. Try again.` : error.message,
      },
    });
    after(() => (document.getElementById("quantity") ?? document.querySelector<HTMLElement>("#panel form input"))?.focus());
  }

  function showGone(message: string) {
    update({ mode: "move", selected: null, qty: "", fieldErrors: {}, message: NO_MESSAGE, gone: `${message}. It is no longer in the list.` });
    focusId("search");
  }

  // --- Add, edit and delete --------------------------------------------------
  function openDetails(mode: "add" | "edit") {
    const st = get();
    const product = mode === "edit" ? find(st.selected) : undefined;
    const start = Object.fromEntries(FIELDS.map(({ name }) => [name, product ? String(product[name]) : ""])) as Draft;
    update({
      mode, selected: mode === "add" ? null : st.selected, draft: start, start,
      result: null, replay: null, qty: "", fieldErrors: {}, message: NO_MESSAGE, gone: null, deleteAsk: false,
    });
    after(() => document.querySelector<HTMLElement>("#panel input")?.focus());
  }

  const startAdd = () => { if (get().loaded && canLeave()) openDetails("add"); };
  const startEdit = () => { if (get().busyLabel === null) openDetails("edit"); };

  function cancelDetails() {
    const st = get();
    if (st.busyLabel !== null || st.deleting) return;
    update({ mode: "move", message: NO_MESSAGE, fieldErrors: {}, deleteAsk: false });
    focusId(st.mode === "add" ? "add" : "edit");
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const st = get();
    if (st.busyLabel !== null) return;
    const editing = st.mode === "edit" ? find(st.selected) ?? null : null;
    const { body, errors, first } = readDetails(st.draft);
    update({ fieldErrors: errors });
    if (first) return focusId(`f-${first}`);
    if (editing) {
      // Send only what was changed, so a sale made meanwhile isn't overwritten.
      for (const { name } of FIELDS) if (st.draft[name].trim() === st.start[name]) delete body[name];
      if (Object.keys(body).length === 0) return cancelDetails();
    }
    update({ busyLabel: editing ? "Saving…" : "Adding…", message: NO_MESSAGE });
    try {
      const saved = editing
        ? await api<Product>("PATCH", `/products/${editing.product_id}`, body)
        : await api<Product>("POST", "/products", body);
      const now = get();
      const id = saved.product_id;
      const before = find(id)?.quantity;
      const products = editing ? now.products.map((p) => (p.product_id === id ? saved : p)) : [...now.products, saved];
      let { filters, view } = now;
      if (!editing) {
        view = computeView(products, filters, now.sort);
        if (!view.includes(id)) { // never hide what was just added
          filters = NO_FILTERS;
          view = computeView(products, filters, now.sort);
        }
      }
      update({
        busyLabel: null, products, filters, view,
        changed: id, selected: id, mode: "move", qty: "", replay: null, message: NO_MESSAGE, fieldErrors: {},
      });
      const corrected = editing !== null && body.quantity !== undefined;
      const text = `${saved.product_name}, ${corrected ? "count corrected" : editing ? "details changed" : "added"}`;
      addLog(text, corrected && before !== undefined ? { before, after: saved.quantity } : editing ? null : count(saved.quantity));
      announce(`${text}.`);
      scrollToRow(id);
      backToSearch();
    } catch (error) {
      update({ busyLabel: null });
      await explain(asApiError(error), editing ? "change" : "product");
    }
  }

  async function remove() {
    const st = get();
    const product = find(st.selected);
    if (st.busyLabel !== null || st.deleting || !product) return;
    update({ deleting: true });
    try {
      await api<null>("DELETE", `/products/${product.product_id}`);
      const now = get();
      const products = now.products.filter((p) => p.product_id !== product.product_id);
      update({
        deleting: false, deleteAsk: false, products, selected: null, changed: null, mode: "move",
        view: computeView(products, now.filters, now.sort), replay: null, message: NO_MESSAGE,
      });
      addLog(`${product.product_name}, deleted`, null);
      announce(`${product.product_name} deleted.`);
      focusId("search");
    } catch (caught) {
      const error = asApiError(caught);
      update({ deleting: false, deleteAsk: false });
      await load();
      if (!find(get().selected)) return showGone(error.status ? error.message : `Product ${product.product_id} not found`);
      update({
        message: {
          bad: true,
          text: error.status === 0 ? "The server didn't reply, so the product may not have been deleted. Try again." : error.message,
        },
      });
    }
  }

  // --- Page-wide events ------------------------------------------------------
  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      const st = get();
      if (event.key !== "Escape" || st.busyLabel !== null || st.deleting || document.activeElement === searchRef.current) return;
      if (st.mode !== "move") {
        if (canLeave()) cancelDetails();
        return;
      }
      if (st.qty) update({ qty: "", replay: null });
      focusSearch();
    }
    function onVisible() {
      // Someone else may have sold stock while this tab was in the background.
      const st = get();
      if (!document.hidden && st.loaded && st.busyLabel === null && st.mode === "move") load();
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
  const categories = useMemo(() => categoryNames(s.products), [s.products]);
  const categoryValue = categories.find((name) => name.toLowerCase() === s.filters.category.toLowerCase()) ?? "";
  const byId = useMemo(() => new Map(s.products.map((p) => [p.product_id, p])), [s.products]);
  const product = s.selected === null ? undefined : byId.get(s.selected);

  function marksFor(p: Product): MarkOptions {
    if (s.mode === "move" && p.product_id === s.selected) {
      const preview = previewMove(p, s.action, s.qty);
      if (preview.ok && preview.after !== null) return { to: preview.after };
    }
    if (s.replay?.id === p.product_id) return { from: s.replay.from };
    return {};
  }

  let panelBody: ReactNode;
  if (s.mode === "add" || (s.mode === "edit" && product)) {
    panelBody = (
      <DetailsPanel
        product={s.mode === "edit" ? product ?? null : null}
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
  } else if (product) {
    panelBody = (
      <MovePanel
        product={product}
        action={s.action}
        qty={s.qty}
        result={s.result}
        message={s.message}
        busyLabel={s.busyLabel}
        onAction={(action) => update({ action, result: null, message: NO_MESSAGE })}
        onQty={(qty) => update({ qty, result: null, replay: null, message: NO_MESSAGE })}
        onSubmit={saveMove}
        onEdit={startEdit}
      />
    );
  } else {
    panelBody = (
      <>
        {s.gone && <p className="message bad" role="alert">{s.gone}</p>}
        <h2>Choose a product</h2>
        <p>Select a row to sell or restock it.</p>
        <dl className="keys">
          <dt>Up, Down</dt><dd>Choose from the search box</dd>
          <dt>Enter</dt><dd>Set a quantity, then save it</dd>
          <dt>Esc</dt><dd>Go back to search</dd>
        </dl>
      </>
    );
  }
  const idle = s.mode === "move" && !product && !s.gone;
  const panel = <div id="panel" className={idle ? "idle" : undefined}>{panelBody}</div>;

  // On a wide screen the panel sits beside the list. On a narrow one it opens under the chosen row.
  const nothing = s.loaded && s.view.length === 0;
  const underRow = narrow && s.mode !== "add" && s.selected !== null && s.view.includes(s.selected) ? s.selected : null;
  const place = !narrow ? "home" : underRow !== null ? "row" : "above";

  const rows = s.view.flatMap((id) => {
    const p = byId.get(id);
    if (!p) return [];
    const row = (
      <ProductRow
        key={id}
        product={p}
        selected={id === s.selected}
        changed={id === s.changed}
        marks={marksFor(p)}
        onPick={() => select(id, true)}
      />
    );
    if (place !== "row" || id !== underRow) return [row];
    return [row, <tr key="panel" role="row" className="panel-row"><td role="cell" colSpan={6}>{panel}</td></tr>];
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
    if (s.products.length === 0) {
      return show("No products yet", "Add the first product with its price, stock and reorder level.", "Add first product", startAdd, "main");
    }
    if (s.filters.lowOnly && !text && !s.filters.category) {
      return show("Nothing is low", "Every product is above its reorder level.", "Show all products", clearFilters);
    }
    return show(text ? `No products match “${text}”` : "No products match these filters",
      "Check the spelling or clear the filters.", "Clear filters", clearFilters);
  }

  return (
    <>
      <svg className="defs" aria-hidden="true">
        <symbol id="arrow" viewBox="0 0 28 16"><path d="M1 8h25M19 1.5 26 8l-7 6.5" fill="none" stroke="currentColor" strokeWidth="2.5" /></symbol>
        <symbol id="sort" viewBox="0 0 10 10"><path d="M1.5 7 5 3.5 8.5 7" fill="none" stroke="currentColor" strokeWidth="2" /></symbol>
      </svg>

      <header className="top">
        <h1>Inventory</h1>
        <button type="button" id="add" onClick={startAdd}>Add product</button>
      </header>

      <main>
        <section className="stock" aria-label="Product list">
          <div className="filters">
            <input
              ref={searchRef}
              id="search"
              type="search"
              aria-label="Search products by name or ID"
              placeholder="Search by name or ID"
              autoComplete="off"
              aria-describedby="search-help"
              autoFocus
              value={s.filters.search}
              onChange={(event) => applyFilters({ search: event.target.value })}
              onKeyDown={onSearchKey}
            />
            <p id="search-help" className="sr">Use the up and down arrow keys to choose a product, then press Enter to set a quantity.</p>
            <select id="category" aria-label="Category" value={categoryValue} onChange={(event) => applyFilters({ category: event.target.value })}>
              <option value="">All categories</option>
              {categories.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
            <div className="toggle" role="group" aria-label="Stock level">
              <button type="button" id="show-all" aria-pressed={!s.filters.lowOnly} onClick={() => applyFilters({ lowOnly: false })}>
                All <span id="count-all">{s.loaded ? count(s.products.length) : ""}</span>
              </button>
              <button type="button" id="show-low" aria-pressed={s.filters.lowOnly} onClick={() => applyFilters({ lowOnly: true })}>
                Low stock <span id="count-low">{s.loaded ? count(s.products.filter(isLow).length) : ""}</span>
              </button>
            </div>
          </div>

          {s.loadFailed && (
            <div id="notice" className="notice" role="alert">
              <span>
                {s.loaded
                  ? "The inventory server isn't responding. The figures below may be out of date."
                  : "The inventory server isn't responding. Check that it is running, then try again."}
              </span>
              <button type="button" onClick={load}>Try again</button>
            </div>
          )}
          <div id="above-list">{place === "above" && panel}</div>

          <div className="scroller">
            <table role="table" aria-label="Products" aria-busy={!s.loaded} id="table" hidden={nothing || (!s.loaded && s.loadFailed)}>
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

        <aside aria-label="Selected product and recent changes">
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
      <datalist id="categories">{categories.map((name) => <option key={name} value={name}>{name}</option>)}</datalist>
    </>
  );
}
