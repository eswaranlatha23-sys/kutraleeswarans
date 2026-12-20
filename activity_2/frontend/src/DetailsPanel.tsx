import type { FormEvent } from "react";
import { count } from "./format";
import { FIELDS } from "./inventory";
import type { Draft, FieldErrors, FieldName, Message, Product } from "./types";

interface Props {
  product: Product | null; // null: adding a new product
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

/** Add a product, or edit and delete the chosen one. */
export function DetailsPanel(props: Props) {
  const { product, draft, fieldErrors, message, busyLabel } = props;
  const hints: Partial<Record<FieldName, string>> = {
    quantity: product ? "Only to correct a wrong count." : undefined,
    reorder_level: "Low at or below this number.",
  };

  return (
    <>
      <h2>{product ? "Edit product" : "Add product"}</h2>
      <form className="details" noValidate onSubmit={props.onSubmit}>
        {FIELDS.map(({ name, label, mode, list }) => {
          const error = fieldErrors[name] ?? "";
          return (
            <div className="field" key={name}>
              <label htmlFor={`f-${name}`}>{label}</label>
              <input
                id={`f-${name}`}
                name={name}
                list={list}
                inputMode={mode}
                autoComplete="off"
                aria-describedby={`h-${name} e-${name}`}
                className={error ? "bad" : undefined}
                aria-invalid={Boolean(error)}
                readOnly={busyLabel !== null}
                value={draft[name]}
                onChange={(event) => props.onField(name, event.target.value)}
              />
              {hints[name] && <small id={`h-${name}`}>{hints[name]}</small>}
              <p id={`e-${name}`} className="field-error">{error}</p>
            </div>
          );
        })}
        <button type="submit" className="main" aria-disabled={busyLabel !== null}>
          {busyLabel ?? (product ? "Save changes" : "Add product")}
        </button>
        <button type="button" className="wide" onClick={props.onCancel}>Cancel</button>
        <p id="message" className={message.bad ? "message bad" : "message"} role="alert">{message.text}</p>
      </form>

      {product && (
        <section className="delete" aria-label="Delete product">
          {product.quantity > 0 ? (
            <p>You can delete this product once its stock is 0. It has {count(product.quantity)} now.</p>
          ) : props.deleteAsk ? (
            <>
              <p>Delete {product.product_name}? This can't be undone.</p>
              <button type="button" className="danger solid" onClick={props.onDelete}>
                {props.deleting ? "Deleting…" : "Delete product"}
              </button>
              <button type="button" id="delete-keep" onClick={props.onKeep}>Keep it</button>
            </>
          ) : (
            <button type="button" className="danger" id="delete-offer" onClick={props.onAskDelete}>Delete this product</button>
          )}
        </section>
      )}
    </>
  );
}
