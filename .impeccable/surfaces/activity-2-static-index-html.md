---
version: 1
slug: "activity-2-static-index-html"
primary_target: "activity_2/static/index.html"
related_targets: ["activity_2/main.py"]
---

# Inventory screen

Mode: Operate. Desk or counter staff recording sales and restocks many times a day; keyboard first; up to about 200 products loaded at once.

Job: find a product, enter a quantity, see stock before and after, save, move on.

Constraints: static HTML/CSS/JS, local font, served by activity_2/main.py at `/`. Endpoints, rules and status codes unchanged. No history or undo in the API. Prices show no currency symbol.

Left out: enrollments, sign-in, reports, charts, summary tiles.

## Direction contract

- **THESIS:** Stock is something staff can count: every product's quantity is a row of unit marks with a line at its reorder level. Refuses the admin dashboard of tiles, badges and row buttons.
- **OWN-WORLD:** Isotype pictorial statistics. Bottle-green shell, pale green-grey ground, near-black marks, vermilion only for low stock and errors. Jost. Fixed-size marks; above 25 units a row states its scale (2, 5, 10, 20, 50... units per mark).
- **STORY:** Staff see what is low, pick a product, type a quantity, watch the marks change before saving, then get the before and after figures as proof.
- **FIRST VIEWPORT:** Green header with Add product; search, category and All/Low stock filters over a sortable table with unit marks; 360px panel on the right holding Sell/Restock, quantity, before and after at 46px, and the save button. Matches .impeccable/mocks/decision/unit-chart.html.
- **FORM:** Isotype unit chart, position 5 of 7 on the grounded list. seed:3ba55c46adcda2e0. Signature interaction: marks respond live while a quantity is typed; the saved row stays in place and stays lit.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
