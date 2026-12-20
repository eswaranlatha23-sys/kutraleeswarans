import { count, money } from "./format";
import { isLow, statusText } from "./inventory";
import { Marks } from "./Marks";
import type { MarkOptions, Product } from "./types";

interface Props {
  product: Product;
  selected: boolean;
  changed: boolean;
  marks: MarkOptions;
  onPick: () => void;
}

export function ProductRow({ product, selected, changed, marks, onPick }: Props) {
  const id = product.product_id;
  const className = ["product", isLow(product) && "low", selected && "selected", changed && "changed"]
    .filter(Boolean).join(" ");
  return (
    <tr role="row" id={`row-${id}`} className={className} onClick={onPick}>
      <td role="cell" className="c-name">
        <button type="button" className="pick" aria-pressed={selected}>
          {product.product_name}
          <small>{id}</small>
        </button>
      </td>
      <td role="cell" className="c-cat">{product.category}</td>
      <td role="cell" className="c-price num">{money(product.unit_price)}</td>
      <td role="cell" className="c-qty num">{count(product.quantity)}</td>
      <td role="cell" className="c-marks"><Marks product={product} {...marks} /></td>
      <td role="cell" className="c-status">{statusText(product)}</td>
    </tr>
  );
}

const SKELETON_COLUMNS = ["c-name", "c-cat", "c-price", "c-qty", "c-marks"];

/** Grey placeholder rows while the first load is on its way. */
export function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 8 }, (_, row) => (
        <tr key={row} className="skeleton" aria-hidden="true">
          {SKELETON_COLUMNS.map((name) => <td key={name} className={name}><i /></td>)}
          <td className="c-status" />
        </tr>
      ))}
    </>
  );
}
