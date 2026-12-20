// Rules the screen previews before sending anything. The server still checks every save.
import { count, wholeNumber } from "./format";
import type { Action, Draft, FieldErrors, FieldName, Filters, Product, Sort } from "./types";

export interface Field {
  name: FieldName;
  label: string;
  mode?: "decimal" | "numeric";
  list?: string;
}

export const FIELDS: Field[] = [
  { name: "product_name", label: "Product name" },
  { name: "category", label: "Category", list: "categories" },
  { name: "unit_price", label: "Price", mode: "decimal" },
  { name: "quantity", label: "Stock", mode: "numeric" },
  { name: "reorder_level", label: "Reorder level", mode: "numeric" },
];

export const isLow = (p: Product) => p.quantity <= p.reorder_level;
export const statusText = (p: Product) => (p.quantity === 0 ? "Out of stock" : isLow(p) ? "Low" : "");
export const isFieldName = (name: string): name is FieldName => FIELDS.some((f) => f.name === name);

/** The product IDs to show, in order. Only filters, sorting and loading change it. */
export function computeView(products: Product[], filters: Filters, sort: Sort, keep: number | null = null): number[] {
  const text = filters.search.trim().toLowerCase();
  const category = filters.category.toLowerCase();
  const list = products.filter((p) =>
    (!text || p.product_name.toLowerCase().includes(text) || String(p.product_id).includes(text)) &&
    (!category || p.category.toLowerCase() === category) &&
    (!filters.lowOnly || isLow(p) || p.product_id === keep));
  const { key, dir } = sort;
  if (key) {
    list.sort((a, b) => {
      const x = a[key];
      const y = b[key];
      const order = typeof x === "string" && typeof y === "string"
        ? x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" })
        : Number(x) - Number(y);
      return dir * order || a.product_id - b.product_id;
    });
  }
  return list.map((p) => p.product_id);
}

/** Category names once each: the API compares them without case, so group them the same way. */
export function categoryNames(products: Product[]): string[] {
  const names = new Map<string, string>();
  for (const { category } of products) {
    if (!names.has(category.toLowerCase())) names.set(category.toLowerCase(), category);
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b));
}

export interface MovePreview {
  amount: number | null;
  after: number | null;
  problem: string;
  ok: boolean;
}

/** What the typed quantity would do to the stock, or why it can't be saved. */
export function previewMove(product: Product, action: Action, typed: string): MovePreview {
  const text = typed.trim();
  const amount = wholeNumber(text) || null; // 0 is not a quantity to move
  const after = amount === null ? null : product.quantity + (action === "sell" ? -amount : amount);
  const problem = text === "" ? ""
    : amount === null ? "Enter a whole number above 0."
      : after !== null && after < 0 ? `Only ${count(product.quantity)} in stock.` : "";
  return { amount, after, problem, ok: amount !== null && !problem };
}

export type ProductBody = Partial<Record<FieldName, string | number>>;

/** Check the form. Returns the body to send, or the problem under each field. */
export function readDetails(draft: Draft): { body: ProductBody; errors: FieldErrors; first: FieldName | null } {
  const body: ProductBody = {};
  const errors: FieldErrors = {};
  let first: FieldName | null = null;
  for (const { name, label } of FIELDS) {
    const text = draft[name].trim();
    let problem = text === "" ? `${label} is required.` : "";
    body[name] = text; // the price stays text, so the server gets the exact decimal
    if (!problem && name === "unit_price" && !(/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(text) && Number(text) > 0)) {
      problem = "Enter a price above 0, with at most 2 decimals.";
    }
    if (!problem && (name === "quantity" || name === "reorder_level")) {
      const value = wholeNumber(text);
      if (value === null) problem = "Enter a whole number, 0 or more.";
      else body[name] = value;
    }
    if (problem) {
      errors[name] = problem;
      first ??= name;
    }
  }
  return { body, errors, first };
}
