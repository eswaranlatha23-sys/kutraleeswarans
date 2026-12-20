"""Activity 1: Course Enrollment Management API (data stored in enrollments.csv).

Run from this folder:
    uvicorn main:app --reload
Swagger docs: http://127.0.0.1:8000/docs
Enrollments screen: http://127.0.0.1:8000/
"""

import csv
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, model_validator

# ---------------------------------------------------------------------------
# Storage settings
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).parent
CSV_FILE = BASE_DIR / "enrollments.csv"
COUNTER_FILE = BASE_DIR / "enrollments_last_id.txt"  # last ID ever issued
HEADER = ["enrollment_id", "student_name", "email", "course", "fee_paid", "status"]
FIRST_ID = 101

COURSE_FEES = {"Python": 12000, "Playwright": 15000, "FastAPI": 10000}

# One write at a time inside this process (see README: CSV limitations).
write_lock = threading.Lock()

# ---------------------------------------------------------------------------
# Pydantic models
# ---------------------------------------------------------------------------
Course = Literal["Python", "Playwright", "FastAPI"]
Status = Literal["Active", "Completed", "Cancelled"]
Name = Annotated[str, Field(min_length=1, examples=["Divya"])]
Email = Annotated[str, Field(pattern=r"^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$", examples=["divya@example.com"])]
Fee = Annotated[int, Field(strict=True, ge=0, examples=[5000])]


class EnrollmentCreate(BaseModel):
    """POST body. Status is not accepted: new enrollments always start Active."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    student_name: Name
    email: Email
    course: Course
    fee_paid: Fee


class EnrollmentReplace(EnrollmentCreate):
    """PUT body: every editable field is required."""

    status: Status


class EnrollmentPatch(BaseModel):
    """PATCH body: send only the fields you want to change."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    student_name: Name | None = None
    email: Email | None = None
    course: Course | None = None
    fee_paid: Fee | None = None
    status: Status | None = None

    @model_validator(mode="after")
    def no_null_values(self):
        nulls = [name for name in self.model_fields_set if getattr(self, name) is None]
        if nulls:
            raise ValueError(f"Fields cannot be null: {', '.join(sorted(nulls))}")
        return self


class Enrollment(BaseModel):
    enrollment_id: int
    student_name: str
    email: str
    course: str
    fee_paid: int
    status: str


# ---------------------------------------------------------------------------
# CSV helpers
# ---------------------------------------------------------------------------
def to_record(row: dict) -> dict:
    """CSV values are strings: convert them to the right Python types."""
    return {
        "enrollment_id": int(row["enrollment_id"]),
        "student_name": row["student_name"],
        "email": row["email"],
        "course": row["course"],
        "fee_paid": int(row["fee_paid"]),
        "status": row["status"],
    }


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
        writer.writerows(rows)
    os.replace(temp_file, CSV_FILE)


def read_last_id(rows: list[dict]) -> int:
    """Last issued ID: the counter file or the biggest ID in the CSV, whichever is larger."""
    last = max((row["enrollment_id"] for row in rows), default=FIRST_ID - 1)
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


def find_index(rows: list[dict], enrollment_id: int) -> int:
    for index, row in enumerate(rows):
        if row["enrollment_id"] == enrollment_id:
            return index
    raise HTTPException(status_code=404, detail=f"Enrollment {enrollment_id} not found")


# ---------------------------------------------------------------------------
# Business rules
# ---------------------------------------------------------------------------
def check_rules(new: dict, rows: list[dict], current: dict | None = None) -> None:
    """Raise HTTPException if `new` breaks a business rule. `current` is the row being edited."""
    for row in rows:
        if current and row["enrollment_id"] == current["enrollment_id"]:
            continue
        if row["email"].lower() == new["email"].lower():
            raise HTTPException(status_code=409, detail=f"Email {new['email']} is already enrolled")

    course_fee = COURSE_FEES[new["course"]]
    if new["fee_paid"] > course_fee:
        raise HTTPException(
            status_code=422,
            detail=f"fee_paid {new['fee_paid']} exceeds the {new['course']} course fee of {course_fee}",
        )

    if current and current["status"] == "Cancelled" and new["status"] != "Cancelled":
        raise HTTPException(
            status_code=409,
            detail=f"Enrollment {current['enrollment_id']} is Cancelled and cannot be changed to {new['status']}",
        )

    if new["status"] == "Completed" and new["fee_paid"] != course_fee:
        raise HTTPException(
            status_code=422,
            detail=f"Cannot mark Completed: fee_paid {new['fee_paid']} is less than the full "
            f"{new['course']} fee of {course_fee}",
        )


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


app = FastAPI(title="Course Enrollment Management API", lifespan=lifespan)

# The enrollments screen: a React + TypeScript app (source in frontend/, built into static/
# with `npm run build`) that calls the endpoints below.
STATIC_DIR = BASE_DIR / "static"
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/", include_in_schema=False)
def enrollments_screen():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/enrollments", response_model=list[Enrollment])
def list_enrollments(
    course: str | None = None,
    status: str | None = None,
    search: Annotated[str | None, Query(description="Part of the student name")] = None,
    skip: Annotated[int, Query(ge=0, description="Pagination: rows to skip")] = 0,
    limit: Annotated[int | None, Query(ge=1, description="Pagination: max rows to return")] = None,
):
    """List enrollments. Filters are combined with AND and are case-insensitive."""
    rows = read_rows()
    if course:
        rows = [r for r in rows if r["course"].lower() == course.strip().lower()]
    if status:
        rows = [r for r in rows if r["status"].lower() == status.strip().lower()]
    if search:
        rows = [r for r in rows if search.strip().lower() in r["student_name"].lower()]
    end = skip + limit if limit else None
    return rows[skip:end]


@app.get("/enrollments/{enrollment_id}", response_model=Enrollment)
def get_enrollment(enrollment_id: int):
    rows = read_rows()
    return rows[find_index(rows, enrollment_id)]


@app.post("/enrollments", response_model=Enrollment, status_code=201)
def create_enrollment(body: EnrollmentCreate):
    with write_lock:
        rows = read_rows()
        new = {**body.model_dump(), "status": "Active"}
        check_rules(new, rows)
        new = {"enrollment_id": next_id(rows), **new}
        rows.append(new)
        write_rows(rows)
    return new


@app.put("/enrollments/{enrollment_id}", response_model=Enrollment)
def replace_enrollment(enrollment_id: int, body: EnrollmentReplace):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, enrollment_id)
        new = {"enrollment_id": enrollment_id, **body.model_dump()}
        check_rules(new, rows, current=rows[index])
        rows[index] = new
        write_rows(rows)
    return new


@app.patch("/enrollments/{enrollment_id}", response_model=Enrollment)
def update_enrollment(enrollment_id: int, body: EnrollmentPatch):
    with write_lock:
        rows = read_rows()
        index = find_index(rows, enrollment_id)
        # Merge: supplied fields win, everything else stays as it was.
        new = {**rows[index], **body.model_dump(exclude_unset=True)}
        check_rules(new, rows, current=rows[index])
        rows[index] = new
        write_rows(rows)
    return new


@app.delete("/enrollments/{enrollment_id}", status_code=204)
def delete_enrollment(enrollment_id: int):
    with write_lock:
        rows = read_rows()
        rows.pop(find_index(rows, enrollment_id))
        write_rows(rows)
    return Response(status_code=204)
