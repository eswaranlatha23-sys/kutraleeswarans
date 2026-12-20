---
version: 1
slug: "activity-1-static-index-html"
primary_target: "activity_1/static/index.html"
related_targets: ["activity_1/main.py"]
---

# Enrollments screen

Mode: Operate. Desk staff recording course fee payments many times a day; keyboard first; up to about 200 enrollments loaded at once.

Job: find a student, type the amount paid, see the fee paid before and after against the course fee, save, move on. Add, edit (including status) and delete stay available.

Constraints: static HTML/CSS/JS, local font, served by activity_1/main.py at `/`. Endpoints, rules and status codes unchanged. The API has no payment endpoint: a payment is a PATCH of fee_paid to the new total. No history or undo in the API. Fees show no currency symbol.

Left out: inventory, sign-in, reports, charts, summary tiles.

## Direction contract

- **THESIS:** A fee is something staff can count: each enrollment's payment is a row of unit marks, one per 1,000, ending at a line where the course fee is paid in full. Refuses the admin table of badges, progress bars and row buttons.
- **OWN-WORLD:** The Inventory world unchanged: bottle-green shell, pale green-grey ground, near-black marks, Jost, fixed-size marks. Outlined vermilion marks are the fee still owed on an Active enrollment; Cancelled rows go quiet in ink-soft with no red.
- **STORY:** Staff see who still owes, pick a student, type the amount paid, watch the owed marks fill before saving, then get paid before and after as proof; when a payment completes the fee they can mark the course Completed in the same save.
- **FIRST VIEWPORT:** Green header titled Enrollments with Add enrollment; search, course and status selects and All/Owing toggle over a sortable table of student, course, paid, fee marks and status; 360px panel on the right with the amount input, paid before and after at 46px, what remains, and the save button.
- **FORM:** Isotype unit chart, carried over from the Inventory screen. seed: none (pinned) "similar to activity_2". Signature interaction: owed marks turn pending green live as an amount is typed; the saved row stays in place and stays lit.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
