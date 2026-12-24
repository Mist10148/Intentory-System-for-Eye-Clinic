---
name: Optical Operations
description: Calm, sharp screens for running a multi-branch eye clinic.
colors:
  navy: "#101c3d"
  navy-hover: "#1a2a5c"
  accent: "#1d3f9e"
  accent-soft: "#e3edff"
  accent-line: "#9db8f0"
  focus: "#3461bf"
  bg: "#f4f6fa"
  surface: "#ffffff"
  board: "#eaeef5"
  hover: "#f1f5fb"
  lens: "#eef2fb"
  border: "#e3e8f0"
  border-strong: "#d1d9e6"
  ink: "#18233f"
  label: "#44506b"
  muted: "#64708a"
  good: "#1d6b3a"
  good-soft: "#dff5e6"
  low: "#7a5200"
  low-soft: "#fff4d6"
  late: "#a12626"
  late-soft: "#ffe5e5"
  info: "#27407c"
  info-soft: "#e8edf7"
  chart: "#0e6b66"
typography:
  figure:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.4
    letterSpacing: "-0.005em"
  body:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  table:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.55
  action:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 600
    lineHeight: 1.55
  label:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.55
  caption:
    fontFamily: "Figtree, Segoe UI, system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 600
    lineHeight: 1.55
  data:
    fontFamily: "IBM Plex Mono, ui-monospace, Consolas, monospace"
    fontSize: "15px"
    fontWeight: 500
rounded:
  control: "10px"
  inset: "12px"
  card: "14px"
  board: "16px"
  pill: "999px"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.navy-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.navy}"
    typography: "{typography.action}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "44px"
  button-secondary-hover:
    backgroundColor: "{colors.bg}"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    height: "44px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "20px"
  filter-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.navy}"
    height: "40px"
    padding: "8px 14px"
  filter-chip-selected:
    backgroundColor: "{colors.navy}"
    textColor: "{colors.surface}"
  nav-link:
    textColor: "{colors.label}"
    rounded: "{rounded.control}"
    padding: "0 12px"
    height: "42px"
  nav-link-current:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent}"
  badge-good:
    backgroundColor: "{colors.good-soft}"
    textColor: "{colors.good}"
    typography: "{typography.caption}"
    rounded: "{rounded.pill}"
    padding: "3px 10px"
  badge-low:
    backgroundColor: "{colors.low-soft}"
    textColor: "{colors.low}"
  badge-late:
    backgroundColor: "{colors.late-soft}"
    textColor: "{colors.late}"
  badge-info:
    backgroundColor: "{colors.info-soft}"
    textColor: "{colors.info}"
---

# Design System: Optical Operations

This file records how the app looks today. Requirements and screen behavior stay in [docs/UX-UI.md](docs/UX-UI.md), which wins if the two disagree. Colors are defined in [web/src/tokens.css](web/src/tokens.css).

## Overview

**Creative North Star: "The Clear Lens"**

The interface works like a clean lens: it brings the work into focus and stays out of the way. White cards sit on a cool gray page, text is dark navy, and most of each screen is quiet. When color appears, it means something needs a look.

It is calm but not cold. Readable text, plain words and gently rounded shapes keep it approachable. It is dense enough for real clinic work but never crowded, because spacing and type weight do the organizing.

It avoids four looks: the generic AI style (purple gradients, glow, glass cards, decorative icons), the crowded old ERP (tiny gray text, packed toolbars), cold hospital software (harsh and lifeless), and the playful consumer app (bouncy motion, cartoons, loud colors).

**Key Characteristics:**

- White cards on a cool gray page
- Navy for text and main actions
- Color saved for status, selection and charts
- Monospace figures for stock and prescription values
- Thin borders with almost no shadow

## Colors

A cool, mostly neutral palette led by deep navy, with four paired status colors.

### Primary

- **Deep Navy** (#101c3d): main buttons, selected filters, secondary button outlines and lens rings. Hover uses the lighter navy (#1a2a5c).
- **Clear Blue** (#1d3f9e): the current page and selected chart branches, always on pale blue (#e3edff). It marks where you are, not what to press.
- **Focus Blue** (#3461bf): the keyboard focus ring only.

### Secondary

- **Clinic Teal** (#0e6b66): the sales line on charts. It is not used for buttons or status.

### Tertiary

Each status color is dark text on its own soft background.

- **Good** (#1d6b3a on #dff5e6): complete, available, online or up.
- **Low** (#7a5200 on #fff4d6): low stock or needs attention.
- **Late** (#a12626 on #ffe5e5): overdue, failed, offline or down.
- **Info** (#27407c on #e8edf7): progress, roles and neutral notices.

### Neutral

- **Cool Mist** (#f4f6fa): the page, segmented control tracks and inset boxes.
- **White** (#ffffff): cards, sidebar, header and fields.
- **Board Gray** (#eaeef5): job board columns.
- **Ink** (#18233f): body text and headings.
- **Slate** (#44506b): field labels and inactive navigation.
- **Muted Slate** (#64708a): helper text and table headings.
- **Hairline** (#e3e8f0) and **Field Line** (#d1d9e6): card borders and dividers, then input borders. Field Line has only about 1.4:1 contrast on white, which is a known problem.

### Supporting colors

These are also in `tokens.css`: ticket stub (#e1eafa) and its line (#afc3e7), job step bars (#adc2ef and #7a8ab5), bars (#3d5190), dashed outlines (#9ba9bf) and chart grid lines (#dce8e4).

### Named Rules

**The Color Means Something Rule.** Color outside navy and neutral must show a status, a selection or a chart series. If it does none of these, remove it.

**The Pair Rule.** A status color always uses its matching text and soft background, and always comes with words.

**The One Source Rule.** Interface colors come from `tokens.css`. Never type a new color into a screen style. Some older ones remain in `app.css`, the branch and payment charts in `report-analytics.tsx`, and the refraction chart in `clinical-exams.tsx`. Treat them as cleanup work.

## Typography

**Display Font:** Figtree (with Segoe UI and system-ui)
**Body Font:** Figtree (with Segoe UI and system-ui)
**Label/Mono Font:** IBM Plex Mono (with ui-monospace and Consolas)

Figtree is friendly and clear at small sizes, so one family carries the whole interface. IBM Plex Mono is for values people compare or copy. Both are served by the app, so they don't depend on an outside font service.

### Hierarchy

- **Figure** (700, 30px, 1.1, -0.03em): the main number on a summary card. It becomes 24px at 600px wide and below.
- **Headline** (700, 24px, 1.2, -0.02em): the page title. One per screen.
- **Title** (700, 16px, 1.4): card and section headings.
- **Body** (400, 15px, 1.55): text and field values.
- **Table** (400, 14.5px): table cells and navigation links (500 weight).
- **Action** (600, 14px): buttons and filters.
- **Label** (600, 13px): field labels. Patient and sale forms use 14px in some places.
- **Caption** (600, 12.5px): badges and table headings.
- **Data** (IBM Plex Mono, 500, 15px): stock counts, codes and lens values. Exam fields use 17px.

### Named Rules

**The Existing Size Rule.** Pick a size from this list. The styles already contain extra sizes such as 13.5px, 17px and 26px. Treat those as cleanup work, not as choices to copy.

**The Compare in Mono Rule.** Use IBM Plex Mono for stock counts, product codes and prescription values. Money uses Figtree with equal-width digits.

## Layout

- **Desktop:** a fixed 232px sidebar and a sticky header at least 64px tall. Content is up to 1400px wide with 16px to 32px side padding.
- **Phone and tablet (860px and below):** the sidebar becomes a bottom tab bar, and content leaves room above it.
- **Spacing:** 20px inside cards, 16px on phones. Use 16px or 20px between cards, and 8px or 12px between related controls.
- **Main splits:** checkout, transfers and shift review use two columns, and become one column at 980px and below.
- **Summary cards:** the row fits as many as it can at 190px or wider. It shows two columns at 600px and below.
- **Wide tables:** scroll sideways inside their own area. The page itself never scrolls sideways.

New layouts should use the existing 480, 600, 860 and 980px breakpoints.

## Elevation & Depth

The app is nearly flat. A 1px border and the contrast between white and Cool Mist separate cards from the page. The card shadow is barely visible. Stronger shadows are only for things that float above the page.

### Shadow Vocabulary

- **Card** (`0 1px 2px rgba(16,28,61,.04)`): cards, panels and job tickets.
- **Raised** (`0 2px 9px rgba(16,28,61,.14)`): the phone cart bar and confirmation dialogs.
- **Menu** (`0 8px 24px #101c3d29`): drop-down menus.

### Named Rules

**The Float Rule.** Only something that covers other content gets a stronger shadow. Cards never lift on hover; their border turns navy instead.

## Shapes

Corners are gently rounded, and larger containers are rounder:

- **Controls** (10px): buttons, inputs and navigation links.
- **Insets** (12px): notices, inner boxes, exam fields and patient rows.
- **Cards** (14px): panels, tables and dialogs.
- **Board** (16px): job columns and tickets.
- **Pills** (999px): badges and status tags. Filter chips are also fully rounded.

Circles are reserved for lenses, avatars, the plus and minus buttons, and small dots. Dashed lines mark a ticket stub, earlier exam values or demo data.

Icons are simple outlines with a 1.8 stroke and rounded ends, in the color of the text beside them.

## Components

### Buttons

Solid and quiet, with labels that say what happens.

- **Shape:** gently rounded (10px), at least 44px tall. Main finishing actions, such as completing a sale, are 50px to 52px.
- **Primary:** white on Deep Navy, 0 18px padding. Hover changes to lighter navy.
- **Secondary:** navy text on white with a navy outline. Hover fills with Cool Mist. Header and small tool buttons use the lighter Hairline border.
- **Link:** underlined navy text for low-risk actions such as "Move back".
- **Focus:** 3px Focus Blue outline with a 2px gap.
- **Disabled:** 55% opacity, with the reason shown nearby.
- **Motion:** background and border fade over 0.18s. Nothing moves or scales.

### Chips

- **Filter chips:** fully rounded, 40px tall. Selected is white on navy; the others are white with a Hairline border.
- **Status badges:** a small pill with words, using one of the four status pairs. Badges can't be clicked.
- **Demo tag:** a dashed outline, so it isn't mistaken for a status.

### Segmented Controls

One Cool Mist track holds two or more choices. The selected choice is a white tile with a small shadow. Use it for periods and short either-or fields.

### Cards / Containers

- **Corner Style:** 14px.
- **Background:** white with a 1px Hairline border.
- **Shadow Strategy:** Card shadow only (see Elevation & Depth).
- **Internal Padding:** 20px, or 16px on phones.
- **Summary card:** a muted label, a large figure, then a badge or short note. When it's a link, its border turns navy on hover.

### Inputs / Fields

- **Style:** white, 10px corners, Field Line border, at least 44px tall. The label sits above the field.
- **Focus:** the border turns navy and the focus ring appears.
- **Error:** the border turns Late red, with a message under the field. What the person typed stays.

### Navigation

- **Sidebar:** white, with an outline icon and a word for every link. The current page is Clear Blue on pale blue.
- **Phone tabs:** icon above a 12px label. More opens the rest.
- **Header:** connection status, role, branch, alerts and New sale.

### Tables

Muted 12.5px headings, thin dividers and no vertical lines. Numbers align right in comparison tables. A low stock cell becomes a yellow tile with a word, such as "4 Low".

### Job Ticket

A white card shaped like a paper job ticket. A pale blue stub on the left shows the job number behind a dashed tear line. The patient, items, promised date, status and next action are on the right.

### Lens Card

Two circles with thick navy rings, joined by a bridge, show the right and left lens values. This is the app's most recognizable element. Use it only for a real prescription, never as decoration.

## Do's and Don'ts

### Do:

- **Do** take interface colors from `tokens.css`, and use status colors as pairs with words.
- **Do** keep one navy primary button as the clear next step in each area.
- **Do** make frequent touch controls at least 44px tall.
- **Do** use IBM Plex Mono for stock counts, codes and lens values.
- **Do** turn a card's border navy on hover instead of lifting it.
- **Do** check phone and tablet layouts at 860px and below with every change.

### Don't:

- **Don't** use purple gradients, gradient text, glow, glass effects or decorative icons.
- **Don't** shrink text or pack toolbars to fit more in. Move less-used details into a disclosure.
- **Don't** add bouncy motion, cartoons or loud colors.
- **Don't** make screens harsh or clinical. Keep the soft corners and plain words.
- **Don't** add a font size, corner size or shadow that isn't listed here.
- **Don't** use the lens card, job ticket stub or lens circles as decoration.
