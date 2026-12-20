import type { FormEvent, ReactNode } from "react";
import { Change } from "./Change";
import { count, money } from "./format";
import { previewMove } from "./inventory";
import type { Action, Message, Product, SavedResult } from "./types";

interface Props {
  product: Product;
  action: Action;
  qty: string;
  result: SavedResult | null;
  message: Message;
  busyLabel: string | null;
  onAction: (action: Action) => void;
  onQty: (text: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onEdit: () => void;
}

/** Sell or restock the chosen product. */
export function MovePanel({ product, action, qty, result, message, busyLabel, onAction, onQty, onSubmit, onEdit }: Props) {
  const selling = action === "sell";
  const { amount, after, problem, ok } = previewMove(product, action, qty);
  const shown: Message = problem ? { text: problem, bad: true } : message;

  // The figures under the input: the saved change, a preview of the typed one, or the stock now.
  let label: string;
  let figures: ReactNode;
  let note: string;
  const saved = qty.trim() === "" && result?.id === product.product_id ? result : null;
  if (saved) {
    label = saved.label;
    figures = <Change before={saved.before} after={saved.after} />;
    note = saved.note;
  } else if (ok && amount !== null && after !== null) {
    const total = selling ? `Total ${money((Math.round(product.unit_price * 100) * amount) / 100)}` : "";
    const low = after <= product.reorder_level
      ? `${after === 0 ? "Out of stock" : "Low"}: reorder level is ${count(product.reorder_level)}` : "";
    label = selling ? "Stock after sale" : "Stock after restock";
    figures = <Change before={product.quantity} after={after} />;
    note = [total, low].filter(Boolean).join(". ");
  } else {
    label = "In stock";
    figures = count(product.quantity);
    note = `Reorder level ${count(product.reorder_level)}`;
  }

  return (
    <>
      <div className="panel-head">
        <div>
          <h2>{product.product_name}</h2>
          <p id="facts">{`${product.product_id}, ${product.category}, ${money(product.unit_price)} each`}</p>
        </div>
        <button type="button" id="edit" aria-label={`Edit ${product.product_name}`} onClick={onEdit}>Edit</button>
      </div>
      <form className="move" noValidate onSubmit={onSubmit}>
        <fieldset className="seg">
          <legend className="sr">What happened</legend>
          {(["sell", "restock"] as const).map((value) => (
            <label key={value}>
              <input type="radio" name="action" value={value} checked={action === value} onChange={() => onAction(value)} />
              <span>{value === "sell" ? "Sell" : "Restock"}</span>
            </label>
          ))}
        </fieldset>
        <label htmlFor="quantity">Quantity</label>
        <input
          id="quantity"
          inputMode="numeric"
          autoComplete="off"
          maxLength={9}
          aria-describedby="message"
          className={problem ? "bad" : undefined}
          aria-invalid={Boolean(problem)}
          readOnly={busyLabel !== null}
          value={qty}
          onChange={(event) => onQty(event.target.value)}
        />
        <div className="result">
          <p id="result-label">{label}</p>
          <p id="result">{figures}</p>
          <p id="result-note">{note}</p>
        </div>
        <button type="submit" className="main" id="save" aria-disabled={busyLabel !== null}>
          {busyLabel ?? `${selling ? "Sell" : "Restock"}${amount ? ` ${count(amount)}` : ""}`}
        </button>
        <p id="message" className={shown.bad ? "message bad" : "message"} role="alert">{shown.text}</p>
      </form>
    </>
  );
}
