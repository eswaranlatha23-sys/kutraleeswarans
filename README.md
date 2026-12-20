# FastAPI + CSV Homework (Cohort 2)

Two independent REST APIs built with FastAPI. Data is stored only in CSV files and read and written with Python's built-in `csv` module (`DictReader` and `DictWriter`).

| Activity | Folder | CSV file | Topic |
|---|---|---|---|
| 1 | `activity_1/` | `enrollments.csv` | Course enrollment management |
| 2 | `activity_2/` | `inventory.csv` | Inventory and stock management |

```
fastapi_homework/
├── activity_1/
│   ├── main.py
│   ├── enrollments.csv
│   ├── frontend/           # the enrollments screen: React + TypeScript source (Vite)
│   └── static/             # the built screen that main.py serves (made by npm run build)
├── activity_2/
│   ├── main.py
│   ├── inventory.csv
│   ├── frontend/           # the inventory screen: React + TypeScript source (Vite)
│   └── static/             # the built screen that main.py serves (made by npm run build)
├── tests/                  # pytest + FastAPI TestClient (bonus)
├── demo/                   # script that sends real success/failure requests
├── screenshots/            # evidence of successful and failed API requests
├── requirements.txt
└── README.md
```

## Environment setup

Requires Python 3.10+ (developed on Python 3.13).

```bash
python -m venv .venv
# Windows PowerShell:  .venv\Scripts\Activate.ps1
# macOS/Linux:         source .venv/bin/activate
pip install -r requirements.txt
```

## Run

Run each activity from its own folder, in its own terminal. Activity 2 uses port 8001 so both can run at the same time.

```bash
# Terminal 1
cd activity_1
uvicorn main:app --reload               # http://127.0.0.1:8000/docs, screen at http://127.0.0.1:8000/

# Terminal 2
cd activity_2
uvicorn main:app --reload --port 8001   # http://127.0.0.1:8001/docs, screen at http://127.0.0.1:8001/
```

> On Windows PowerShell, `curl` is an alias for `Invoke-WebRequest`. Use `curl.exe` for the curl examples below, or try the endpoints from Swagger UI at `/docs`.

## Front ends (React + TypeScript)

Each activity has a screen written in React and TypeScript in its `frontend/` folder, built with Vite. The built files are already in each `static/` folder, so the screens work with only uvicorn running. You need Node only to change a screen.

Requires Node 16 or newer (Vite 4 and React 18 are used so that Node 16 works).

```bash
cd activity_1/frontend      # or activity_2/frontend
npm install                 # once
npm run dev                 # live-reloading screen at http://localhost:5173/static/
npm run build               # type-check, then write the screen to ../static
```

`npm run dev` sends API calls to the running uvicorn server (port 8000 for Activity 1, port 8001 for Activity 2), so start uvicorn first. After changing a screen, run `npm run build` so that uvicorn serves the new version.

| File in `frontend/src/` | What it does |
|---|---|
| `App.tsx` | The screen: state, loading, saving, keyboard keys, and where the panel goes |
| `types.ts` | TypeScript interfaces for the API's replies and the screen's state |
| `api.ts` | `fetch` wrapper that turns refusals into an `ApiError` with the server's `detail` |
| `enrollments.ts`, `inventory.ts` | Rules previewed before saving: filters, sorting, form checks |
| `*Row.tsx`, `Marks.tsx` | One table row and its unit marks |
| `PayPanel.tsx`, `MovePanel.tsx`, `DetailsPanel.tsx` | The side panel: payment or sale, and the add/edit form |
| `hooks.ts` | `useStore` (one state object), `useMediaQuery`, `useAfterRender` (focus after a render) |
| `styles.css` | The shared design system (see DESIGN.md) |

## Run the tests

```bash
pytest -v
```

There are 42 tests, covering every item in the assignment's "Minimum test scenarios" list. Each test runs against its own temporary copy of the sample data, so the CSV files in `activity_1/` and `activity_2/` are never changed by the tests. A server restart is simulated by reloading the app on the same CSV files.

---

## Activity 1: Course Enrollment API

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/enrollments?course=&status=&search=&skip=&limit=` | 200 | 422 |
| GET | `/enrollments/{enrollment_id}` | 200 | 404 |
| POST | `/enrollments` | 201 | 409 duplicate email, 422 |
| PUT | `/enrollments/{enrollment_id}` | 200 | 404, 409, 422 |
| PATCH | `/enrollments/{enrollment_id}` | 200 | 404, 409, 422 |
| DELETE | `/enrollments/{enrollment_id}` | 204 | 404 |

Course fees: Python 12000, Playwright 15000, FastAPI 10000.

How the rules are enforced:
- **Field values** are checked by Pydantic (422): the name can't be empty, the email must be valid, the course must be one of the three, and `fee_paid` must be a whole number of 0 or more.
- **Status on create:** POST does not accept `status`. Every new enrollment is saved as `Active`.
- **Duplicate email:** compared case-insensitively against every other row, returns 409.
- **Fee limit:** `fee_paid` above the course fee returns 422. On a PATCH that changes the course, the fee (existing or newly sent) is checked against the new course's fee.
- **Completed:** only allowed when `fee_paid` equals the full course fee, otherwise 422.
- **Cancelled:** a Cancelled enrollment can't be moved back to Active or Completed, returns 409.
- **PUT vs PATCH:** PUT requires all five editable fields. PATCH merges only the fields that were sent and validates the merged result against the same rules.
- **Filters** (`course`, `status`, `search`) are case-insensitive and combine with AND. `search` matches part of the student name.

Example requests:
```bash
curl -X POST http://127.0.0.1:8000/enrollments -H "Content-Type: application/json" \
     -d '{"student_name":"Divya","email":"divya@example.com","course":"FastAPI","fee_paid":5000}'
curl "http://127.0.0.1:8000/enrollments?course=FastAPI&status=Active"
curl -X PATCH http://127.0.0.1:8000/enrollments/104 -H "Content-Type: application/json" \
     -d '{"fee_paid":10000,"status":"Completed"}'
curl -X DELETE http://127.0.0.1:8000/enrollments/104
```

### Enrollments screen

Open `http://127.0.0.1:8000/` while Activity 1 is running. Like the inventory screen, it is a React + TypeScript app in `activity_1/frontend/`, built into `activity_1/static/` and served by the same app, so there is no CORS setup. It only uses the endpoints above.

- **Record a payment:** type part of a name, email or ID, press Enter, type the amount paid, press Enter. The fee paid before and after is shown before anything is saved. The API has no payment endpoint, so the screen reads the latest figure and sends a PATCH with the new `fee_paid` total.
- **Fee marks:** one mark is 1,000 paid and the line is the full course fee. Outlined red marks are what an Active enrollment still owes. **Owing** lists only those.
- **Completed:** when a payment clears the fee, the same save can mark the course Completed. A fully paid Active enrollment gets a **Mark Completed** button.
- **Cancelled** enrollments take no payments; status changes, corrections and deletion are under **Edit**.
- **Errors:** the screen shows the API's own `detail` messages (409 duplicate email, 422 fee rules and so on).
- **Recent changes** are kept only until the page is reloaded, because the API stores no history.

## Activity 2: Inventory API

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/products?category=&low_stock=&skip=&limit=` | 200 | 422 |
| GET | `/products/{product_id}` | 200 | 404 |
| POST | `/products` | 201 | 409 duplicate name, 422 |
| PUT | `/products/{product_id}` | 200 | 404, 409, 422 |
| PATCH | `/products/{product_id}` | 200 | 404, 409, 422 |
| DELETE | `/products/{product_id}` | 204 | 404, 409 stock remains |
| POST | `/products/{product_id}/sell` | 200 | 404, 409 insufficient stock, 422 |
| POST | `/products/{product_id}/restock` | 200 | 404, 422 |

How the rules are enforced:
- **Field values** are checked by Pydantic (422): name and category can't be empty, `unit_price` must be above 0 with at most 2 decimal places, and quantity and reorder level must be whole numbers of 0 or more.
- **Duplicate product name:** compared case-insensitively, returns 409.
- **Low stock** means `quantity <= reorder_level`. `low_stock=true` returns only low-stock products and `low_stock=false` returns only the others.
- **Sell:** the quantity must be a positive whole number. If it is more than the stock, the API returns 409 and the CSV is not touched. The response includes `total_amount = quantity × unit_price`.
- **Restock:** adds the quantity to the current stock. It never replaces it.
- **DELETE:** only allowed when the quantity is 0, otherwise 409.
- **Prices** are handled as `Decimal` internally, so totals have no floating-point rounding errors.

Example requests:
```bash
curl -X POST http://127.0.0.1:8001/products -H "Content-Type: application/json" \
     -d '{"product_name":"Webcam","category":"Accessories","unit_price":2200,"quantity":10,"reorder_level":3}'
curl "http://127.0.0.1:8001/products?low_stock=true"
curl -X POST http://127.0.0.1:8001/products/201/sell -H "Content-Type: application/json" -d '{"quantity":3}'
curl -X POST http://127.0.0.1:8001/products/202/restock -H "Content-Type: application/json" -d '{"quantity":10}'
```

### Inventory screen

Open `http://127.0.0.1:8001/` while Activity 2 is running. It is a React + TypeScript app in `activity_2/frontend/`, built into `activity_2/static/` and served by the same app, so there is no CORS setup. It only uses the endpoints above.

- **Sell or restock:** type part of a name, press Enter, type a quantity, press Enter. The stock before and after is shown before anything is saved.
- **Stock marks:** one mark is one unit, and the line is the reorder level. Above 25 units a row switches to 2, 5, 10, 20, 50 or more units per mark, whichever is the smallest that fits, and says so.
- **Errors:** the screen shows the API's own `detail` messages.
- **Recent changes** are kept only until the page is reloaded, because the API stores no history.

---

## Status code choices

| Code | Used when |
|---|---|
| 201 | A record was created (POST) |
| 204 | A record was deleted. The response has no body |
| 404 | The ID does not exist |
| 409 | The request conflicts with stored data: duplicate email or name, reactivating a Cancelled enrollment, selling more than the stock, deleting a product that still has stock |
| 422 | The body is invalid: a wrong type, a missing or unknown field, or a value that breaks a rule (fee above the course fee, Completed without full payment) |

Every error has a `detail` message that explains what went wrong. Nothing is saved when a request fails.

## CSV design decisions

1. **Header on startup.** If the CSV file is missing, the app creates it with the exact header on startup (the FastAPI `lifespan` hook), and also on first read.
2. **Types.** Every value read from the CSV is a string. `to_record()` converts IDs, fees and quantities to `int` and prices to `Decimal` before any calculation or response.
3. **Full rewrite on change.** Every POST, PUT, PATCH, DELETE, sell and restock rewrites the whole file with `DictWriter`, in the exact header order. The header is always written once, and it stays even when every row has been deleted.
4. **Atomic writes.** Data is written to `<name>.csv.tmp` first, then swapped in with `os.replace()`. That swap is atomic, so a crash halfway through a write can't leave a half-written CSV. Readers always see either the old file or the new one.
5. **Validate first, then write.** All validation and business rules run before the file is touched.
6. **IDs are never reused.** Each activity keeps a small counter file (`enrollments_last_id.txt` or `inventory_last_id.txt`) that holds the last ID issued. It is created on first startup from the highest ID in the CSV. A new ID is `max(counter, highest ID in the CSV) + 1`. Deleting the newest row and restarting the server therefore never gives that ID out again, and a counter file that goes missing can't produce a duplicate.
7. **Pagination (bonus).** The list endpoints accept optional `skip` and `limit` parameters.

## Limitation: concurrent writes

FastAPI runs these endpoints in a thread pool, so two requests can try to read, change and write the CSV at the same moment, and one change would be lost. Inside one server process this is prevented by a `threading.Lock` around every read-change-write sequence. Reads need no lock, because the atomic file swap means they never see a partial file.

The lock does **not** protect against several processes, for example `uvicorn --workers 4` or two servers sharing one file. A CSV file also has to be rewritten in full for every change, which gets slow as the file grows.

**In production** I would move the data to a database such as PostgreSQL or SQLite. The database handles transactions, row locking and unique constraints on email and product name, and generates IDs itself. If CSV storage had to stay, I would use a cross-process file lock (for example the `filelock` package) around each read-change-write sequence and run a single writer process.

## Demonstration

Screenshots of real HTTP requests against the running servers are in [`screenshots/`](screenshots/). Each request shows the method, URL, body, status code and response, with successful (2xx) and failed (4xx) requests marked.

| Screenshot | Shows |
|---|---|
| [`activity_1_requests.png`](screenshots/activity_1_requests.png) | Enrollment API: list, filter, create, PATCH, PUT, DELETE, plus 404, 409 and 422 failures |
| [`activity_2_requests.png`](screenshots/activity_2_requests.png) | Inventory API: list, low-stock filter, create, sell, restock, DELETE, plus 404, 409 and 422 failures |
| [`swagger_activity_1.png`](screenshots/swagger_activity_1.png) / [`swagger_activity_2.png`](screenshots/swagger_activity_2.png) | Swagger UI listing every endpoint |
| [`pytest_results.png`](screenshots/pytest_results.png) | `pytest -v`: the original 38 tests passing |

To reproduce the request screenshots, start both servers (see **Run**), then from the project root:

```bash
python demo/run_demo.py      # writes demo/activity_1_requests.html and demo/activity_2_requests.html
```

The demo changes the CSV files, so restore the sample data afterwards (for example `git checkout -- activity_1/enrollments.csv activity_2/inventory.csv`).

You can also run either app and open `/docs`: every endpoint can be tried from Swagger UI with **Try it out**.
