// Shapes of the API's replies (see the Pydantic models in main.py) and of the screen's own state.

export interface Product {
  product_id: number;
  product_name: string;
  category: string;
  unit_price: number;
  quantity: number;
  reorder_level: number;
}

export interface SaleResult {
  product_id: number;
  sold_quantity: number;
  remaining_quantity: number;
  total_amount: number;
}

export interface RestockResult {
  product_id: number;
  added_quantity: number;
  new_quantity: number;
}

export type FieldName = "product_name" | "category" | "unit_price" | "quantity" | "reorder_level";
export type Draft = Record<FieldName, string>;
export type FieldErrors = Partial<Record<FieldName, string>>;

export type Mode = "move" | "add" | "edit";
export type Action = "sell" | "restock";
export type SortKey = "product_name" | "category" | "unit_price" | "quantity";

export interface Sort {
  key: SortKey | null;
  dir: 1 | -1;
}

export interface Filters {
  search: string;
  category: string;
  lowOnly: boolean;
}

/** The last saved sale or restock, shown in the panel until the next input. */
export interface SavedResult {
  id: number;
  before: number;
  after: number;
  note: string;
  label: string;
}

/** `to` previews a quantity before saving; `from` replays the change once, right after it was saved. */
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
