"""Activity 1 tests: one test per item of the assignment's minimum test scenarios, plus extras."""

import csv
import io

NEW = {"student_name": "Divya", "email": "divya@example.com", "course": "FastAPI", "fee_paid": 5000}


def csv_rows(app):
    return list(csv.DictReader(io.StringIO(app.csv_text())))


# --- Minimum test scenarios -------------------------------------------------
def test_list_all_enrollments(enrollments_app):
    response = enrollments_app.client.get("/enrollments")
    assert response.status_code == 200
    assert [r["enrollment_id"] for r in response.json()] == [101, 102, 103]


def test_filter_active_fastapi_enrollments(enrollments_app):
    client = enrollments_app.client
    client.post("/enrollments", json=NEW)  # Active FastAPI
    response = client.get("/enrollments", params={"course": "FastAPI", "status": "Active"})
    assert response.status_code == 200
    assert [r["student_name"] for r in response.json()] == ["Divya"]  # Ravi is Completed


def test_search_is_partial_and_case_insensitive(enrollments_app):
    response = enrollments_app.client.get("/enrollments", params={"search": "EEN"})
    assert [r["student_name"] for r in response.json()] == ["Meena"]


def test_create_valid_enrollment(enrollments_app):
    response = enrollments_app.client.post("/enrollments", json=NEW)
    assert response.status_code == 201
    assert response.json() == {"enrollment_id": 104, **NEW, "status": "Active"}
    assert csv_rows(enrollments_app)[-1] == {
        "enrollment_id": "104", "student_name": "Divya", "email": "divya@example.com",
        "course": "FastAPI", "fee_paid": "5000", "status": "Active",
    }


def test_reject_duplicate_email(enrollments_app):
    before = enrollments_app.csv_text()
    response = enrollments_app.client.post("/enrollments", json={**NEW, "email": "ARUN@example.com"})
    assert response.status_code == 409
    assert "already enrolled" in response.json()["detail"]
    assert enrollments_app.csv_text() == before


def test_reject_fee_greater_than_course_fee(enrollments_app):
    before = enrollments_app.csv_text()
    response = enrollments_app.client.post("/enrollments", json={**NEW, "fee_paid": 10001})
    assert response.status_code == 422
    assert "exceeds" in response.json()["detail"]
    assert enrollments_app.csv_text() == before


def test_reject_completed_without_full_fee(enrollments_app):
    response = enrollments_app.client.patch("/enrollments/101", json={"fee_paid": 5000, "status": "Completed"})
    assert response.status_code == 422
    assert "Cannot mark Completed" in response.json()["detail"]
    assert enrollments_app.client.get("/enrollments/101").json()["status"] == "Active"


def test_put_updates_all_editable_fields(enrollments_app):
    body = {"student_name": "Arun K", "email": "arun.k@example.com", "course": "FastAPI",
            "fee_paid": 10000, "status": "Completed"}
    response = enrollments_app.client.put("/enrollments/101", json=body)
    assert response.status_code == 200
    assert response.json() == {"enrollment_id": 101, **body}
    assert enrollments_app.client.get("/enrollments/101").json() == {"enrollment_id": 101, **body}


def test_put_requires_every_field(enrollments_app):
    response = enrollments_app.client.put("/enrollments/101", json={"fee_paid": 12000})
    assert response.status_code == 422


def test_patch_updates_only_fee_paid(enrollments_app):
    client = enrollments_app.client
    created = client.post("/enrollments", json=NEW).json()
    response = client.patch(f"/enrollments/{created['enrollment_id']}", json={"fee_paid": 8000})
    assert response.status_code == 200
    assert response.json() == {**created, "fee_paid": 8000}


def test_patch_course_checks_fee_against_new_course(enrollments_app):
    # Meena paid 15000 for Playwright; FastAPI only costs 10000.
    response = enrollments_app.client.patch("/enrollments/102", json={"course": "FastAPI"})
    assert response.status_code == 422
    assert "FastAPI course fee of 10000" in response.json()["detail"]


def test_reject_reactivating_cancelled_enrollment(enrollments_app):
    client = enrollments_app.client
    assert client.patch("/enrollments/101", json={"status": "Cancelled"}).status_code == 200
    for status in ("Active", "Completed"):
        response = client.patch("/enrollments/101", json={"status": status})
        assert response.status_code == 409
    assert client.get("/enrollments/101").json()["status"] == "Cancelled"


def test_delete_enrollment(enrollments_app):
    client = enrollments_app.client
    response = client.delete("/enrollments/102")
    assert response.status_code == 204
    assert response.content == b""
    assert client.get("/enrollments/102").status_code == 404
    assert "meena" not in enrollments_app.csv_text()


# --- Both applications ------------------------------------------------------
def test_changes_survive_restart(enrollments_app):
    enrollments_app.client.post("/enrollments", json=NEW)
    enrollments_app.client.patch("/enrollments/101", json={"student_name": "Arun Kumar"})
    client = enrollments_app.start()  # restart
    assert client.get("/enrollments/104").json()["student_name"] == "Divya"
    assert client.get("/enrollments/101").json()["student_name"] == "Arun Kumar"


def test_unknown_id_returns_404(enrollments_app):
    client = enrollments_app.client
    assert client.get("/enrollments/999").status_code == 404
    assert client.put("/enrollments/999", json={**NEW, "status": "Active"}).status_code == 404
    assert client.patch("/enrollments/999", json={"fee_paid": 1}).status_code == 404
    assert client.delete("/enrollments/999").status_code == 404


def test_invalid_bodies_return_422(enrollments_app):
    client = enrollments_app.client
    bad_bodies = [
        {**NEW, "student_name": "   "},     # empty name
        {**NEW, "email": "not-an-email"},   # bad email
        {**NEW, "course": "Java"},          # unknown course
        {**NEW, "fee_paid": -1},            # negative fee
        {**NEW, "fee_paid": 50.5},          # not an integer
        {**NEW, "status": "Completed"},     # new enrollments are always Active
        {"student_name": "Divya"},          # missing fields
    ]
    for body in bad_bodies:
        assert client.post("/enrollments", json=body).status_code == 422, body
    assert client.patch("/enrollments/101", json={"fee_paid": None}).status_code == 422


# --- CSV and ID handling ----------------------------------------------------
def test_ids_are_not_reused_after_delete_and_restart(enrollments_app):
    client = enrollments_app.client
    assert client.post("/enrollments", json=NEW).json()["enrollment_id"] == 104
    client.delete("/enrollments/104")
    client = enrollments_app.start()  # restart
    second = client.post("/enrollments", json={**NEW, "email": "d2@example.com"}).json()
    assert second["enrollment_id"] == 105


def test_header_kept_when_all_rows_deleted(enrollments_app):
    for enrollment_id in (101, 102, 103):
        enrollments_app.client.delete(f"/enrollments/{enrollment_id}")
    assert enrollments_app.csv_text().strip() == (
        "enrollment_id,student_name,email,course,fee_paid,status"
    )
    assert enrollments_app.client.get("/enrollments").json() == []


def test_missing_csv_is_created_on_startup(enrollments_app):
    enrollments_app.csv_file.unlink()
    enrollments_app.start()
    assert enrollments_app.csv_text().startswith("enrollment_id,student_name,email")


def test_pagination(enrollments_app):
    response = enrollments_app.client.get("/enrollments", params={"skip": 1, "limit": 1})
    assert [r["enrollment_id"] for r in response.json()] == [102]


# --- Enrollments screen -----------------------------------------------------
def test_enrollments_screen_and_its_files_are_served(enrollments_app):
    client = enrollments_app.client
    page = client.get("/")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    assert '<div id="root">' in page.text and "/static/app.js" in page.text  # the built React app
    for path in ["/static/app.js", "/static/styles.css", "/static/icon.svg", "/static/fonts/jost-latin.woff2"]:
        assert client.get(path).status_code == 200, path


def test_enrollments_screen_is_not_part_of_the_api_docs(enrollments_app):
    paths = enrollments_app.client.get("/openapi.json").json()["paths"]
    assert set(paths) == {"/enrollments", "/enrollments/{enrollment_id}"}
