"""Send real successful and failing requests to both running APIs and save an HTML report per activity.

Start the servers first (see README "Run"):
    activity_1 on http://127.0.0.1:8000, activity_2 on http://127.0.0.1:8001
Then, from the project root:
    python demo/run_demo.py

Note: this changes the CSV files. Restore the sample data afterwards.
"""

import html
import json
from datetime import datetime
from pathlib import Path

import httpx

OUT_DIR = Path(__file__).parent
A1 = "http://127.0.0.1:8000"
A2 = "http://127.0.0.1:8001"


class Recorder:
    def __init__(self, base_url: str):
        self.client = httpx.Client(base_url=base_url, timeout=10)
        self.base_url = base_url
        self.entries = []

    def send(self, label: str, method: str, path: str, body=None, expect: int | None = None):
        response = self.client.request(method, path, json=body)
        try:
            data = response.json()
        except ValueError:
            data = None
        self.entries.append(
            {"label": label, "method": method, "path": path, "body": body,
             "status": response.status_code, "data": data, "expect": expect}
        )
        mark = "OK " if expect is None or expect == response.status_code else "!! "
        print(f"{mark}{response.status_code} {method:6} {path}  ({label})")
        return data


def activity_1() -> Recorder:
    r = Recorder(A1)
    r.send("List all enrollments", "GET", "/enrollments", expect=200)
    r.send("Filter (case-insensitive, AND)", "GET", "/enrollments?course=fastapi&status=completed", expect=200)
    new = r.send("Create enrollment (always starts Active)", "POST", "/enrollments",
                 {"student_name": "Divya", "email": "divya@example.com", "course": "FastAPI", "fee_paid": 5000},
                 expect=201)
    new_id = new["enrollment_id"]
    r.send("Pay in full and complete (PATCH)", "PATCH", f"/enrollments/{new_id}",
           {"fee_paid": 10000, "status": "Completed"}, expect=200)
    r.send("Replace all fields (PUT)", "PUT", "/enrollments/102",
           {"student_name": "Meena K", "email": "meena@example.com", "course": "Playwright",
            "fee_paid": 15000, "status": "Cancelled"}, expect=200)
    r.send("Unknown ID", "GET", "/enrollments/999", expect=404)
    r.send("Duplicate email (case-insensitive)", "POST", "/enrollments",
           {"student_name": "Arun 2", "email": "ARUN@example.com", "course": "Python", "fee_paid": 0}, expect=409)
    r.send("Invalid email and unknown course", "POST", "/enrollments",
           {"student_name": "Kavin", "email": "not-an-email", "course": "Java", "fee_paid": 100}, expect=422)
    r.send("Fee above course fee", "POST", "/enrollments",
           {"student_name": "Kavin", "email": "kavin@example.com", "course": "Python", "fee_paid": 20000},
           expect=422)
    r.send("Completed without full payment", "PATCH", "/enrollments/101",
           {"fee_paid": 5000, "status": "Completed"}, expect=422)
    r.send("Reactivate a Cancelled enrollment", "PATCH", "/enrollments/102", {"status": "Active"}, expect=409)
    r.send("Delete enrollment", "DELETE", f"/enrollments/{new_id}", expect=204)
    r.send("Delete it again", "DELETE", f"/enrollments/{new_id}", expect=404)
    return r


def activity_2() -> Recorder:
    r = Recorder(A2)
    r.send("List all products", "GET", "/products", expect=200)
    r.send("Low-stock filter (quantity <= reorder_level)", "GET", "/products?low_stock=true", expect=200)
    new = r.send("Create product", "POST", "/products",
                 {"product_name": "Webcam", "category": "Accessories", "unit_price": 2200,
                  "quantity": 10, "reorder_level": 3}, expect=201)
    new_id = new["product_id"]
    r.send("Sell 3 keyboards (total = 3 x 800)", "POST", "/products/201/sell", {"quantity": 3}, expect=200)
    r.send("Restock 10 mice (adds to stock)", "POST", "/products/202/restock", {"quantity": 10}, expect=200)
    r.send("Update price (PATCH)", "PATCH", "/products/203", {"unit_price": 9999.50}, expect=200)
    r.send("Unknown ID", "GET", "/products/999", expect=404)
    r.send("Duplicate product name (case-insensitive)", "POST", "/products",
           {"product_name": "keyboard", "category": "Accessories", "unit_price": 500,
            "quantity": 1, "reorder_level": 1}, expect=409)
    r.send("Negative price and non-integer quantity", "POST", "/products",
           {"product_name": "Cable", "category": "Accessories", "unit_price": -5,
            "quantity": "ten", "reorder_level": 1}, expect=422)
    r.send("Sell more than in stock", "POST", "/products/202/sell", {"quantity": 1000}, expect=409)
    r.send("Sell zero units", "POST", "/products/201/sell", {"quantity": 0}, expect=422)
    r.send("Delete a product that still has stock", "DELETE", "/products/203", expect=409)
    r.send("Set stock to 0 (PATCH)", "PATCH", f"/products/{new_id}", {"quantity": 0}, expect=200)
    r.send("Delete product with 0 stock", "DELETE", f"/products/{new_id}", expect=204)
    return r


CSS = """
body{font-family:Segoe UI,Arial,sans-serif;background:#f4f5f7;margin:0;padding:24px;color:#1f2328}
h1{font-size:22px;margin:0 0 4px} .meta{color:#57606a;font-size:13px;margin-bottom:16px}
.summary{display:inline-block;margin-right:12px;padding:4px 10px;border-radius:12px;font-size:13px;font-weight:600}
.s-ok{background:#dafbe1;color:#1a7f37} .s-err{background:#ffebe9;color:#cf222e}
.req{display:grid;grid-template-columns:36px 1fr 1fr;gap:12px;background:#fff;border:1px solid #d0d7de;
     border-left:6px solid #1a7f37;border-radius:6px;padding:10px 12px;margin:8px 0}
.req.fail{border-left-color:#cf222e}
.n{color:#57606a;font-weight:600} .label{font-weight:600;font-size:14px;margin-bottom:4px}
.line{font-family:Consolas,monospace;font-size:13px}
.m{font-weight:700;padding:1px 6px;border-radius:4px;color:#fff;margin-right:6px}
.GET{background:#0969da}.POST{background:#1a7f37}.PUT{background:#9a6700}.PATCH{background:#8250df}.DELETE{background:#cf222e}
.code{font-family:Consolas,monospace;font-weight:700;padding:1px 8px;border-radius:4px;font-size:13px}
.c2{background:#dafbe1;color:#1a7f37}.c4{background:#ffebe9;color:#cf222e}
pre{margin:4px 0 0;background:#f6f8fa;border-radius:4px;padding:6px 8px;font-size:12px;white-space:pre-wrap;
    word-break:break-word;max-height:none}
"""


def render(title: str, rec: Recorder, path: Path) -> None:
    ok = sum(1 for e in rec.entries if e["status"] < 400)
    rows = []
    for i, e in enumerate(rec.entries, 1):
        good = e["status"] < 400
        body = f"<pre>{html.escape(json.dumps(e['body'], indent=1))}</pre>" if e["body"] is not None else ""
        resp = (html.escape(json.dumps(e["data"], indent=1)) if e["data"] is not None else "(no body)")
        rows.append(f"""
<div class="req {'ok' if good else 'fail'}">
  <div class="n">#{i}</div>
  <div><div class="label">{html.escape(e['label'])}</div>
       <div class="line"><span class="m {e['method']}">{e['method']}</span>{html.escape(e['path'])}</div>{body}</div>
  <div><div class="label">Response <span class="code {'c2' if good else 'c4'}">{e['status']}</span>
       {'SUCCESS' if good else 'FAILED (expected)'}</div><pre>{resp}</pre></div>
</div>""")
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<style>{CSS}</style></head><body>
<h1>{html.escape(title)}</h1>
<div class="meta">Live requests against {rec.base_url} &middot; {datetime.now():%Y-%m-%d %H:%M}</div>
<span class="summary s-ok">{ok} successful</span><span class="summary s-err">{len(rec.entries) - ok} failed as designed</span>
{''.join(rows)}
</body></html>"""
    path.write_text(page, encoding="utf-8")
    print(f"-> wrote {path}")


if __name__ == "__main__":
    print("Activity 1: Course Enrollment API")
    render("Activity 1: Course Enrollment API", activity_1(), OUT_DIR / "activity_1_requests.html")
    print("\nActivity 2: Inventory API")
    render("Activity 2: Inventory API", activity_2(), OUT_DIR / "activity_2_requests.html")
