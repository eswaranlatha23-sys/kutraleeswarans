"""Activity 2 tests: one test per item of the assignment's minimum test scenarios, plus extras."""

NEW = {"product_name": "Webcam", "category": "Accessories", "unit_price": 2200, "quantity": 10, "reorder_level": 3}


def quantity_of(client, product_id):
    return client.get(f"/products/{product_id}").json()["quantity"]


# --- Minimum test scenarios -------------------------------------------------
def test_list_all_products(inventory_app):
    response = inventory_app.client.get("/products")
    assert response.status_code == 200
    assert [p["product_id"] for p in response.json()] == [201, 202, 203]


def test_filter_low_stock(inventory_app):
    client = inventory_app.client
    low = client.get("/products", params={"low_stock": "true"}).json()
    not_low = client.get("/products", params={"low_stock": "false"}).json()
    assert [p["product_name"] for p in low] == ["Mouse"]  # 4 <= 5
    assert [p["product_name"] for p in not_low] == ["Keyboard", "Monitor"]


def test_filter_category_case_insensitive(inventory_app):
    response = inventory_app.client.get("/products", params={"category": "accessories", "low_stock": "false"})
    assert [p["product_name"] for p in response.json()] == ["Keyboard"]


def test_create_valid_product(inventory_app):
    response = inventory_app.client.post("/products", json=NEW)
    assert response.status_code == 201
    assert response.json() == {"product_id": 204, **NEW}
    assert inventory_app.csv_text().splitlines()[-1] == "204,Webcam,Accessories,2200,10,3"


def test_reject_duplicate_product_name(inventory_app):
    before = inventory_app.csv_text()
    response = inventory_app.client.post("/products", json={**NEW, "product_name": "keyboard"})
    assert response.status_code == 409
    assert inventory_app.csv_text() == before


def test_reject_negative_quantity(inventory_app):
    before = inventory_app.csv_text()
    response = inventory_app.client.post("/products", json={**NEW, "quantity": -1})
    assert response.status_code == 422
    assert inventory_app.csv_text() == before


def test_sell_three_units(inventory_app):
    client = inventory_app.client
    response = client.post("/products/201/sell", json={"quantity": 3})
    assert response.status_code == 200
    assert response.json() == {"product_id": 201, "sold_quantity": 3, "remaining_quantity": 12, "total_amount": 2400}
    assert quantity_of(client, 201) == 12


def test_reject_sale_above_stock(inventory_app):
    before = inventory_app.csv_text()
    response = inventory_app.client.post("/products/202/sell", json={"quantity": 5})
    assert response.status_code == 409
    assert "Insufficient stock" in response.json()["detail"]
    assert inventory_app.csv_text() == before
    assert quantity_of(inventory_app.client, 202) == 4


def test_restock_ten_units(inventory_app):
    client = inventory_app.client
    response = client.post("/products/202/restock", json={"quantity": 10})
    assert response.status_code == 200
    assert response.json() == {"product_id": 202, "added_quantity": 10, "new_quantity": 14}
    assert quantity_of(client, 202) == 14


def test_put_replaces_details(inventory_app):
    body = {"product_name": "Mechanical Keyboard", "category": "Peripherals",
            "unit_price": 3499.99, "quantity": 20, "reorder_level": 6}
    response = inventory_app.client.put("/products/201", json=body)
    assert response.status_code == 200
    assert response.json() == {"product_id": 201, **body}
    assert "201,Mechanical Keyboard,Peripherals,3499.99,20,6" in inventory_app.csv_text()


def test_patch_changes_only_price(inventory_app):
    client = inventory_app.client
    before = client.get("/products/203").json()
    response = client.patch("/products/203", json={"unit_price": 9999.5})
    assert response.status_code == 200
    assert response.json() == {**before, "unit_price": 9999.5}


def test_reject_delete_when_stock_remains(inventory_app):
    response = inventory_app.client.delete("/products/201")
    assert response.status_code == 409
    assert inventory_app.client.get("/products/201").status_code == 200


def test_allow_delete_when_quantity_zero(inventory_app):
    client = inventory_app.client
    client.post("/products/202/sell", json={"quantity": 4})
    response = client.delete("/products/202")
    assert response.status_code == 204
    assert client.get("/products/202").status_code == 404
    assert "Mouse" not in inventory_app.csv_text()


# --- Both applications ------------------------------------------------------
def test_changes_survive_restart(inventory_app):
    inventory_app.client.post("/products", json=NEW)
    inventory_app.client.post("/products/201/sell", json={"quantity": 3})
    client = inventory_app.start()  # restart
    assert client.get("/products/204").json()["product_name"] == "Webcam"
    assert quantity_of(client, 201) == 12


def test_unknown_id_returns_404(inventory_app):
    client = inventory_app.client
    assert client.get("/products/999").status_code == 404
    assert client.put("/products/999", json=NEW).status_code == 404
    assert client.patch("/products/999", json={"unit_price": 1}).status_code == 404
    assert client.delete("/products/999").status_code == 404
    assert client.post("/products/999/sell", json={"quantity": 1}).status_code == 404
    assert client.post("/products/999/restock", json={"quantity": 1}).status_code == 404


def test_invalid_bodies_return_422(inventory_app):
    client = inventory_app.client
    bad_products = [
        {**NEW, "product_name": ""},        # empty name
        {**NEW, "category": "  "},          # empty category
        {**NEW, "unit_price": 0},           # price must be > 0
        {**NEW, "unit_price": 10.999},      # more than 2 decimals
        {**NEW, "quantity": 2.5},           # not an integer
        {**NEW, "reorder_level": -1},       # negative
        {"product_name": "Webcam"},         # missing fields
    ]
    for body in bad_products:
        assert client.post("/products", json=body).status_code == 422, body
    for qty in (0, -3, 1.5):
        assert client.post("/products/201/sell", json={"quantity": qty}).status_code == 422
        assert client.post("/products/201/restock", json={"quantity": qty}).status_code == 422


# --- CSV and ID handling ----------------------------------------------------
def test_ids_are_not_reused_after_delete_and_restart(inventory_app):
    client = inventory_app.client
    assert client.post("/products", json={**NEW, "quantity": 0}).json()["product_id"] == 204
    client.delete("/products/204")
    client = inventory_app.start()  # restart
    assert client.post("/products", json=NEW).json()["product_id"] == 205


def test_header_kept_when_all_rows_deleted(inventory_app):
    client = inventory_app.client
    for product_id in (201, 202, 203):
        client.patch(f"/products/{product_id}", json={"quantity": 0})
        client.delete(f"/products/{product_id}")
    assert inventory_app.csv_text().strip() == "product_id,product_name,category,unit_price,quantity,reorder_level"
    assert client.get("/products").json() == []


# --- Inventory screen -------------------------------------------------------
def test_inventory_screen_and_its_files_are_served(inventory_app):
    client = inventory_app.client
    page = client.get("/")
    assert page.status_code == 200
    assert page.headers["content-type"].startswith("text/html")
    assert '<div id="root">' in page.text and "/static/app.js" in page.text  # the built React app
    for path in ["/static/app.js", "/static/styles.css", "/static/icon.svg", "/static/fonts/jost-latin.woff2"]:
        assert client.get(path).status_code == 200, path


def test_inventory_screen_is_not_part_of_the_api_docs(inventory_app):
    paths = inventory_app.client.get("/openapi.json").json()["paths"]
    assert set(paths) == {
        "/products",
        "/products/{product_id}",
        "/products/{product_id}/sell",
        "/products/{product_id}/restock",
    }
