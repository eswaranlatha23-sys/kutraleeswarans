"""Activity 2: Inventory and Stock Management API (data stored in inventory.csv).

Run from this folder:
    uvicorn main:app --reload
Swagger docs: http://127.0.0.1:8000/docs
Inventory screen: http://127.0.0.1:8000/
"""

import csv
import os
import threading
from contextlib import asynccontextmanager
from decimal import Decimal
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

# ---------------------------------------------------------------------------
# Storage settings
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).parent
CSV_FILE = BASE_DIR / "inventory.csv"
COUNTER_FILE = BASE_DIR / "inventory_last_id.txt"  # last ID ever issued
HEADER = ["product_id", "product_name", "category", "unit_price", "quantity", "reorder_level"]
FIRST_ID = 201

# One write at a time inside this process (see README: CSV limitations).
write_lock = threading.Lock()

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------
Text = Annotated[str, Field(min_length=1)]
Price = Annotated[Decimal, Field(gt=0, max_digits=12, decimal_places=2, examples=[2200])]
Count = Annotated[int, Field(strict=True, ge=0, examples=[10])]
PositiveCount = Annotated[int, Field(strict=True, gt=0, examples=[3])]


class ProductCreate(BaseModel):
    """POST and PUT body: every field is required."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    product_name: Text
    category: Text
    unit_price: Price
    quantity: Count
    reorder_level: Count


class ProductPatch(BaseModel):
    """PATCH body: send only the fields you want to change."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    product_name: Text | None = None
    category: Text | None = None
    unit_price: Price | None = None
    quantity: Count | None = None
    reorder_level: Count | None = None

    @model_validator(mode="after")
    def no_null_values(self):
        nulls = [name for name in self.model_fields_set if getattr(self, name) is None]
        if nulls:
            raise ValueError(f"Fields cannot be null: {', '.join(sorted(nulls))}")
        return self


class QuantityRequest(BaseModel):
    """Body for /sell and /restock."""

    model_config = ConfigDict(extra="forbid")
    quantity: PositiveCount


class Product(BaseModel):
    product_id: int
    product_name: str
    category: str
    unit_price: float
    quantity: int
    reorder_level: int


class SaleResult(BaseModel):
    product_id: int
    sold_quantity: int
    remaining_quantity: int
    total_amount: float


class RestockResult(BaseModel):
    product_id: int
    added_quantity: int
    new_quantity: int


# ---------------------------------------------------------------------------
# CSV helpers
# ---------------------------------------------------------------------------
def to_record(row: dict) -> dict:
    """CSV values are strings: convert them to the right Python types."""
    return {
        "product_id": int(row["product_id"]),
        "product_name": row["product_name"],
        "category": row["category"],
        "unit_price": Decimal(row["unit_price"]),
        "quantity": int(row["quantity"]),
        "reorder_level": int(row["reorder_level"]),
    }


def price_text(price: Decimal) -> str:
    """800 -> '800', 2200.5 -> '2200.50'."""
    return str(int(price)) if price == price.to_integral_value() else f"{price:.2f}"


def read_rows() -> list[dict]:
    if not CSV_FILE.exists():
        write_rows([])
    with open(CSV_FILE, newline="", encoding="utf-8") as f:
        return [to_record(row) for row in csv.DictReader(f)]


def write_rows(rows: list[dict]) -> None:
    """Write the whole file to a temp file, then swap it in, so a crash never leaves half a CSV."""
    temp_file = CSV_FILE.with_name(CSV_FILE.name + ".tmp")
    with open(temp_file, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=HEADER)
        writer.writeheader()  # header is always written, even with zero rows
        for row in rows:
            writer.writerow({**row, "unit_price": price_text(row["unit_price"])})
    os.replace(temp_file, CSV_FILE)


def read_last_id(rows: list[dict]) -> int:
    """Last issued ID: the counter file or the biggest ID in the CSV, whichever is larger."""
    last = max((row["product_id"] for row in rows), default=FIRST_ID - 1)
    if COUNTER_FILE.exists():
        last = max(last, int(COUNTER_FILE.read_text().strip() or 0))
    return last


def save_last_id(value: int) -> None:
    temp_file = COUNTER_FILE.with_name(COUNTER_FILE.name + ".tmp")
    temp_file.write_text(str(value))
    os.replace(temp_file, COUNTER_FILE)


def next_id(rows: list[dict]) -> int:
    """New ID that was never used before, even if rows were deleted or the server restarted."""
    new_id = read_last_id(rows) + 1
    save_last_id(new_id)
    return new_id


def find_index(rows: list[dict], product_id: int) -> int:
    for index, row in enumerate(rows):
        if row["product_id"] == product_id:
            return index
    raise HTTPException(status_code=404, detail=f"Product {product_id} not found")


def is_low_stock(row: dict) -> bool:
    return row["quantity"] <= row["reorder_level"]


# ---------------------------------------------------------------------------
# Business rules
# ---------------------------------------------------------------------------
def check_unique_name(new: dict, rows: list[dict], current: dict | None = None) -> None:
    for row in rows:
        if current and row["product_id"] == current["product_id"]:
            continue
        if row["product_name"].lower() == new["product_name"].lower():
            raise HTTPException(status_code=409, detail=f"Product {new['product_name']} already exists")


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    # On startup: create the CSV with its header if missing, and the ID counter.
    rows = read_rows()
    if not COUNTER_FILE.exists():
        save_last_id(read_last_id(rows))
    yield


app = FastAPI(title="Inventory and Stock Management API", lifespan=lifespan)

# The inventory screen: a React + TypeScript app (source in frontend/, built into static/
# with `npm run build`) that calls the endpoints below.
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def inventory_screen():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/products", response_model=list[Product])
def list_products(
    category: Annotated[str | None, Query(description="Exact category, case-insensitive")] = None,
    low_stock: Annotated[bool | None, Query(description="true: quantity <= reorder_level")] = None,
    skip: Annotated[int, Query(ge=0, description="Pagination: rows to skip")] = 0,
    limit: Annotated[int | None, Query(ge=1, description="Pagination: max rows to return")] = None,
):
    """List products. Filters are combined with AND."""
    rows = read_rows()
    if category:
        rows = [r for r in rows if r["category"].lower() == category.strip().lower()]
    if low_stock is not None:
        rows = [r for r in rows if is_low_stock(r) == low_stock]
    end = skip + limit if limit else None
    return rows[skip:end]


@app.get("/products/{product_id}", response_model=Product)
def get_product(product_id: int):
    rows = read_rows()
    return rows[find_index(rows, product_id)]


@app.post("/products", response_model=Product, status_code=201)
def create_product(body: ProductCreate):
    with write_lock:
        rows = read_rows()
        new = body.model_dump()
        check_unique_name(new, rows)
        new = {"product_id": next_id(rows), **new}
        rows.append(new)
        write_rows(rows)
    return new


@app.put("/products/{product_id}", response_model=Product)
def replace_product(product_id: int, body: ProductCreate):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, product_id)
        new = {"product_id": product_id, **body.model_dump()}
        check_unique_name(new, rows, current=rows[index])
        rows[index] = new
        write_rows(rows)
    return new


@app.patch("/products/{product_id}", response_model=Product)
def update_product(product_id: int, body: ProductPatch):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, product_id)
        # Merge: supplied fields win, everything else stays as it was.
        new = {**rows[index], **body.model_dump(exclude_unset=True)}
        check_unique_name(new, rows, current=rows[index])
        rows[index] = new
        write_rows(rows)
    return new


@app.delete("/products/{product_id}", status_code=204)
def delete_product(product_id: int):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, product_id)
        if rows[index]["quantity"] != 0:
            raise HTTPException(
                status_code=409,
                detail=f"Product {product_id} still has {rows[index]['quantity']} in stock; "
                "only products with quantity 0 can be deleted",
            )
        rows.pop(index)
        write_rows(rows)
    return Response(status_code=204)


@app.post("/products/{product_id}/sell", response_model=SaleResult)
def sell_product(product_id: int, body: QuantityRequest):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, product_id)
        product = rows[index]
        if body.quantity > product["quantity"]:
            raise HTTPException(
                status_code=409,
                detail=f"Insufficient stock: requested {body.quantity}, available {product['quantity']}",
            )
        product["quantity"] -= body.quantity
        write_rows(rows)
    return {
        "product_id": product_id,
        "sold_quantity": body.quantity,
        "remaining_quantity": product["quantity"],
        "total_amount": body.quantity * product["unit_price"],
    }


@app.post("/products/{product_id}/restock", response_model=RestockResult)
def restock_product(product_id: int, body: QuantityRequest):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, product_id)
        rows[index]["quantity"] += body.quantity  # add to stock, never replace it
        write_rows(rows)
    return {
        "product_id": product_id,
        "added_quantity": body.quantity,
        "new_quantity": rows[index]["quantity"],
    }
