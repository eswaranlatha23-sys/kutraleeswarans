---
name: Inventory
description: Stock and fees drawn as units you can count, with a line where action starts.
colors:
  bottle-green: "#0f5a4a"
  bottle-green-deep: "#0a4538"
  ground: "#eef2ef"
  panel: "#ffffff"
  ink: "#16211e"
  ink-soft: "#465651"
  rule: "#cbd6d1"
  edge: "#74877f"
  lit: "#cfe3da"
  pending: "#8fb5a6"
  vermilion-mark: "#d63a1e"
  vermilion-text: "#b32a12"
typography:
  figure: { fontFamily: "Jost, Century Gothic, system-ui, sans-serif", fontSize: "2.875rem", fontWeight: 600, lineHeight: 1.1 }
  headline: { fontFamily: "Jost, Century Gothic, system-ui, sans-serif", fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.2 }
  title: { fontFamily: "Jost, Century Gothic, system-ui, sans-serif", fontSize: "1.625rem", fontWeight: 600, lineHeight: 1.2 }
  body: { fontFamily: "Jost, Century Gothic, system-ui, sans-serif", fontSize: "1rem", fontWeight: 400, lineHeight: 1.4 }
  small: { fontFamily: "Jost, Century Gothic, system-ui, sans-serif", fontSize: "0.875rem", fontWeight: 400, lineHeight: 1.4 }
rounded:
  control: "4px"
components:
  button: { backgroundColor: "{colors.panel}", textColor: "{colors.ink}", rounded: "{rounded.control}", padding: "0 0.875rem", height: "2.5rem" }
  button-main: { backgroundColor: "{colors.bottle-green}", textColor: "{colors.panel}", rounded: "{rounded.control}", height: "3.25rem" }
  button-main-hover: { backgroundColor: "{colors.bottle-green-deep}" }
  button-danger: { backgroundColor: "{colors.vermilion-text}", textColor: "{colors.panel}", rounded: "{rounded.control}" }
  row-lit: { backgroundColor: "{colors.lit}", textColor: "{colors.ink}" }
  row-cancelled: { textColor: "{colors.ink-soft}" }
---

# Design System: Inventory

## Overview

**Creative North Star: "Countable stock"**

The look comes from 1930s Isotype pictorial statistics, where an amount is shown as a row of identical units. Flat colour, one typeface and one signature element, the unit marks. Every other control is a standard one.

Two screens share it: the inventory screen (`activity_2/static`) counts stock against a reorder level, and the enrollments screen (`activity_1/static`) counts fee paid against the full course fee.

**Key Characteristics:**
- One full-strength hue owns the header and the main actions.
- Marks show quantity; a figure always sits beside them.
- Red is reserved for states that need action: low stock, errors, deletion, and fee still owed on an Active enrollment.

## Colors

Cool green neutrals, one deep green and one vermilion.

### Primary
- **Bottle green** (#0f5a4a): header, main buttons, selected Sell/Restock, focus rings.

### Tertiary
- **Vermilion** (#d63a1e for marks, #b32a12 for text): low stock, errors, deletion, and fee still owed on an Active enrollment (outlined vermilion marks plus "Owes N" in the status cell).

### Neutral
- **Ground** (#eef2ef) behind the list and **panel** (#ffffff) for the working side.
- **Ink** (#16211e) for text and marks, **ink-soft** (#465651) for secondary text.
- **Lit** (#cfe3da) for the selected and last changed row, **pending** (#8fb5a6) for units about to move.
- **Edge** (#74877f) for control borders and quiet marks; **rule** (#cbd6d1) for row dividers and quiet outlines.

### Named Rules
**The Red Means Act Rule.** Vermilion never decorates. If nothing is low, wrong, being deleted or still owed on an Active enrollment, the screen has none. Cancelled and Completed enrollments never show red.

**The Quiet Row Rule.** A row that no longer needs anything (a cancelled enrollment) drops to the neutrals: marks in edge, missing-unit outlines in rule, the fee line in edge, and name, paid figure and status in ink-soft.

## Typography

**Font:** Jost (400 and 600), stored in each screen's `static/fonts`, with tabular figures.

### Hierarchy
- **Figure** (600, 2.875rem): before and after (stock, or fee paid). **Figure in a row** is 1.625rem.
- **Headline** (600, 1.75rem): screen title. **Title** (600, 1.625rem): panel heading.
- **Body** (400, 1rem) and **small** (400, 0.875rem): IDs, hints, mark scale, "Owes N".

## Layout

A 4.5rem header, then the list beside a 360px panel (320px below 1200px). The two sides scroll separately. Secondary columns drop out below 1340px and 1200px; their values remain in the panel. At 960px and below it becomes one column and the panel opens under the chosen row, with controls at least 2.75rem high. The panel is an inline-size container, so its before/after figure scales with the panel's width (min(1em, 10.5cqi)) and never overflows.

## Elevation & Depth

No shadows. The white panel against the tinted ground is the only layering.

## Shapes

Controls have a 4px radius and a 1px border. Marks are square-cornered, 11 by 24px on a 14px pitch.

## Components

### Unit marks (signature)
- The scale is always stated: in the column header on wide screens, and in a small key line above the list at 960px and below.
- **Inventory scale:** one mark is one unit up to 25; beyond that the smallest of 2, 5, 10, 20, 50 and so on that fits in 25 marks. A 2px ink line marks the reorder level; outlined marks are units missing below it.
- **Enrollment scale:** fixed, one mark is 1,000 paid. The 2px ink line is the full course fee, drawn over a 5px ground-coloured halo that turns lit on selected and changed rows. Outlined vermilion marks are fee still owed.
- Units about to move turn pending green while a quantity is typed. On saving they leave or arrive over 0.7s; with reduced motion the change is instant.

### Buttons
White with a thin border by default; green for the one main action. Hover tints to lit. While saving, the main button turns ink-soft and names what is happening.

### Inputs
White, thin border, 3px green focus ring. Errors turn the border vermilion and put the reason underneath. When the API refuses an edit about one field (a duplicate, a status rule, an amount over the limit), its own message goes under that field the same way.

### Search
A search input whose clear control is an authored 14px cross in ink-soft, never the browser default.

### List row
Same anatomy in every state. Selected and last changed rows are lit, and a saved row stays where it is. Cancelled enrollment rows follow the Quiet Row Rule.

## Do's and Don'ts

### Do:
- **Do** show the amount before and after with every change.
- **Do** pair colour with a figure or a word.
- **Do** show the API's own message when it refuses a request, under the field it is about when there is one.
- **Do** state the mark scale wherever marks appear.

### Don't:
- **Don't** change the size of a mark to show quantity; change the count or state a scale.
- **Don't** use vermilion for anything except low stock, errors, deletion and fee still owed on an Active enrollment.
- **Don't** move a row because it was just saved.
