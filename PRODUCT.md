# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Backend (existing): Python 3.10+, FastAPI, Pydantic, uvicorn. Data lives only in CSV files, read and written with the standard-library `csv` module.

Front end: React 18 + TypeScript, built with Vite 4 (Node 16 works). Each screen's source is in its activity's `frontend/` folder, and `npm run build` writes it to `static/`, which its own API serves at `/`: the enrollments screen (`activity_1/`) and the inventory screen (`activity_2/`). The built files are kept in the repository, so running a screen needs only uvicorn.

Backend changes allowed for the front end: small additions only, such as serving the UI files or enabling CORS. Endpoints, rules and status codes stay the same.

## Users

**Primary: a staff operator** who manages course enrollments or product stock day to day: finding records, adding and correcting them, recording fees and status changes, and selling or restocking products.

## Product Purpose

A week-1 cohort homework: two independent REST APIs that store data only in CSV files.

- **Activity 1, Course Enrollment API** (`activity_1/`, port 8000): manage student enrollments in Python, Playwright and FastAPI courses.
- **Activity 2, Inventory API** (`activity_2/`, port 8001): manage products, stock levels, sales and restocks.

Confirmed next step: build a **web front end for these APIs**, a dashboard to list, filter, create, edit, delete, sell and restock records through the existing endpoints.

## Operating Context

- Both servers run locally (`uvicorn`), each from its own folder, at the same time on ports 8000 and 8001. Swagger UI is at `/docs` on each.
- Evidence of behaviour is produced by `pytest -v` (40 tests) and `python demo/run_demo.py`, which writes HTML request reports to `demo/`. The demo changes the CSV files; sample data is restored with git.
- The README is the reviewer-facing explanation of rules, status codes and CSV design decisions.

## Capabilities and Constraints

**Activity 1, enrollments**
- Fields: `enrollment_id`, `student_name`, `email`, `course`, `fee_paid`, `status`.
- Courses and fees: Python 12000, Playwright 15000, FastAPI 10000.
- Status values: Active, Completed, Cancelled. New enrollments are always Active (POST does not accept `status`).
- Rules: unique email (case-insensitive, 409); `fee_paid` is a whole number from 0 to the course fee (422); Completed only when the fee is paid in full (422); a Cancelled enrollment can't return to Active or Completed (409).
- List filters: `course`, `status`, `search` (part of the student name), all case-insensitive and combined with AND; `skip`/`limit` pagination.
- PUT needs all five editable fields; PATCH merges only the sent fields and re-validates.

**Activity 2, inventory**
- Fields: `product_id`, `product_name`, `category`, `unit_price`, `quantity`, `reorder_level`.
- Rules: unique product name (case-insensitive, 409); `unit_price` above 0 with at most 2 decimals; quantity and reorder level whole numbers of 0 or more.
- **Low stock** means `quantity <= reorder_level`; `low_stock=true|false` filters on it.
- Sell: positive quantity, 409 if it exceeds stock, response includes `total_amount = quantity × unit_price`. Restock adds to stock, never replaces it.
- Delete is allowed only when quantity is 0 (409 otherwise).

**Shared**
- Status codes: 201 create, 204 delete (no body), 404 unknown ID, 409 conflict with stored data, 422 invalid body or broken rule. Every error carries a `detail` message, and nothing is saved when a request fails. A front end should surface these `detail` messages rather than invent its own.
- IDs are never reused. Writes are atomic. Concurrency is safe within one process only.
- The two APIs run on different origins (ports). A browser front end calling both will need CORS or same-origin serving; neither API enables CORS today. Each screen is served by its own API, so neither needs CORS.

## Evidence on Hand

- Sample data: `activity_1/enrollments.csv`, `activity_2/inventory.csv`.
- Screenshots: `screenshots/` (request reports for both activities, Swagger UI for both, pytest results).
- Generated request reports: `demo/activity_1_requests.html`, `demo/activity_2_requests.html`.
- No real users, testimonials, metrics or deployment exist. Do not fabricate any.

## Product Principles

1. **The API's rules are the truth.** The front end mirrors the backend's validation and conflict rules and shows the server's `detail` messages; it never relaxes or reinvents them.
2. **Every outcome is visible.** Success and each failure type (404, 409, 422) should be clear to whoever is using the screen.
3. **Two activities, kept independent.** Enrollments and inventory are separate APIs with separate data; the UI may sit side by side but must not merge their concepts.
