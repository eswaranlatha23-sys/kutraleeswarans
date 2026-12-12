"""Shared test setup: each test runs an app against its own temporary copy of the sample CSV."""

import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]

SAMPLE_ENROLLMENTS = """enrollment_id,student_name,email,course,fee_paid,status
101,Arun,arun@example.com,Python,12000,Active
102,Meena,meena@example.com,Playwright,15000,Active
103,Ravi,ravi@example.com,FastAPI,10000,Completed
"""

SAMPLE_INVENTORY = """product_id,product_name,category,unit_price,quantity,reorder_level
201,Keyboard,Accessories,800,15,5
202,Mouse,Accessories,450,4,5
203,Monitor,Displays,9500,8,2
"""


class AppRunner:
    """Loads an activity's main.py pointed at temp files. start() again = a server restart."""

    def __init__(self, activity: str, csv_name: str, counter_name: str, tmp_path: Path):
        self.activity = activity
        self.csv_file = tmp_path / csv_name
        self.counter_file = tmp_path / counter_name
        self.client = None

    def start(self) -> TestClient:
        self.stop()
        spec = importlib.util.spec_from_file_location(f"{self.activity}_main", ROOT / self.activity / "main.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.CSV_FILE = self.csv_file
        module.COUNTER_FILE = self.counter_file
        self.client = TestClient(module.app)
        self.client.__enter__()  # runs the startup (lifespan) code
        return self.client

    def stop(self) -> None:
        if self.client:
            self.client.__exit__(None, None, None)
            self.client = None

    def csv_text(self) -> str:
        return self.csv_file.read_text(encoding="utf-8")


@pytest.fixture
def enrollments_app(tmp_path):
    runner = AppRunner("activity_1", "enrollments.csv", "enrollments_last_id.txt", tmp_path)
    runner.csv_file.write_text(SAMPLE_ENROLLMENTS, encoding="utf-8")
    runner.start()
    yield runner
    runner.stop()


@pytest.fixture
def inventory_app(tmp_path):
    runner = AppRunner("activity_2", "inventory.csv", "inventory_last_id.txt", tmp_path)
    runner.csv_file.write_text(SAMPLE_INVENTORY, encoding="utf-8")
    runner.start()
    yield runner
    runner.stop()
