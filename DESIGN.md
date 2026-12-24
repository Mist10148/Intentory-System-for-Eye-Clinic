---
name: Optical Operations
description: Warm, precise screens for running a multi-branch eye clinic.
colors:
  plum: "#4b2340"
  plum-soft: "#f0e2e9"
  focus: "#a2648a"
  bg: "#eae6e6"
  surface: "#fdfcfc"
  field: "#ffffff"
  track: "#efe9eb"
  hover: "#f5f0f2"
  border: "#e2dadd"
  control: "#8f7d87"
  ink: "#2b1b26"
  label: "#4d3c46"
  muted: "#66555f"
  good: "#1c6440"
  good-soft: "#ddf0e4"
  low: "#774900"
  low-soft: "#fbebcb"
  late: "#a3261f"
  late-soft: "#fbe2de"
  info: "#3c4a86"
  info-soft: "#e6e8f5"
  chart: "#8f2f4c"
  frame: "#6b3b26"
  glass: "#f7eff3"
typography:
  headline:
    fontFamily: "Ysabeau Office, Hanken Grotesk, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.15
  title:
    fontFamily: "Ysabeau Office, Hanken Grotesk, system-ui, sans-serif"
    fontSize: "1.3125rem"
    fontWeight: 600
    lineHeight: 1.25
  figure:
    fontFamily: "Hanken Grotesk, system-ui, Segoe UI, sans-serif"
    fontSize: "2rem"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Hanken Grotesk, system-ui, Segoe UI, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Hanken Grotesk, system-ui, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontFamily: "Hanken Grotesk, system-ui, Segoe UI, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  badge: "6px"
  control: "10px"
  card: "12px"
spacing:
  gap: "20px"
  pad: "22px"
components:
  button-primary:
    backgroundColor: "{colors.plum}"
    textColor: "{colors.field}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "46px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0 18px"
    height: "46px"
  input:
    backgroundColor: "{colors.field}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "46px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "{spacing.pad}"
  nav-link-current:
    backgroundColor: "{colors.plum}"
    textColor: "{colors.field}"
  badge-good:
    backgroundColor: "{colors.good-soft}"
    textColor: "{colors.good}"
    rounded: "{rounded.badge}"
  badge-low:
    backgroundColor: "{colors.low-soft}"
    textColor: "{colors.low}"
    rounded: "{rounded.badge}"
  badge-late:
    backgroundColor: "{colors.late-soft}"
    textColor: "{colors.late}"
    rounded: "{rounded.badge}"
---

# Design System: Optical Operations

This file records how the app looks today. Requirements and screen behavior stay in [docs/UX-UI.md](docs/UX-UI.md), which wins if the two disagree. The reasons are in the [redesign decisions](docs/design/DECISIONS.md).

## Overview

The look is warm and precise, like a good optical shop: plum, tortoiseshell brown and soft lens tones on quiet surfaces. The lens drawing on a prescription is the most recognizable part of the app. Everything around it stays calm.

It avoids four looks: generic AI styling (purple gradients, glow, glass cards, decorative icons), the crowded old ERP, cold hospital software and the playful consumer app.

## Colors

Every color lives in [tokens.css](web/src/tokens.css), once for light and once for dark. The values above are the light ones.

- **Plum** marks main buttons, the current page and the chosen option.
- **Status colors** are text on a matching soft background. Green is complete, amber needs attention, red is overdue, failed or out, and blue is in progress. They always come with words.
- **Chart colors** come in three separate sets: one fixed color for each branch, three shades of plum for payment types, and status colors for stock levels. A branch keeps its color on every screen.
- **Frame and glass** colors are for spectacles only: the lens drawing and the illustrations.

Text has at least 4.5:1 contrast and field borders at least 3:1 in both themes.

### Themes

Light is the default. People can choose Light, Dark or Match device, and the device remembers it. The theme is set before the first paint. Prints and exports always use the light colors.

## Typography

- **Ysabeau Office** for page titles and card headings.
- **Hanken Grotesk** for everything else. Numbers use equal-width digits so columns line up. There is no monospaced font.

There are eight sizes, `--t1` (13 px) to `--t8` (46 px). Pick one of these. Chart axis labels and the alert count are 12 px.

Both fonts are open license and served by the app, so they also work offline.

## Layout

- **Desktop:** a 236 px sidebar, a sticky header and content up to 1400 px wide.
- **860 px and below:** bottom tabs replace the sidebar.
- **620 px and below:** the header becomes one row, and Sign out moves to More.
- **600 px and below:** tables turn into labeled lists.
- The page never scrolls sideways, down to 320 px. The few tables that stay wide scroll inside their own area.

## Depth and shape

Cards have a very soft shadow in light and a thin border in dark. Only things that float, such as menus, dialogs and the phone cart bar, get a stronger shadow. Corners are 12 px on cards, 10 px on controls and 6 px on badges. Circles are for lenses, avatars, order counts and small markers.

## Components

- **Buttons:** 46 px tall. The main finishing action on a screen is 56 px. One filled button per area.
- **Fields:** 46 px tall with the label above. Errors show under the field and keep what was typed.
- **Badges:** short words on a soft status color. They can't be pressed.
- **Segmented control:** a track with two or more choices. The chosen one looks raised.
- **Job ticket:** a card with the job number on a strip across the top, above a dashed tear line.
- **Lens drawing:** two lenses joined by a bridge, with the recorded axis marked on the rim. Use it only for a real prescription.
- **Illustrations:** three original line drawings in [art.tsx](web/src/art.tsx) for sign-in and empty pages. They use theme colors.

## Charts

The shared pieces are in [charts.tsx](web/src/charts.tsx). There is no chart library.

- Bars start at zero. Lines include zero.
- Every chart names its branch and dates, and has a table with the same values.
- Values can be read by pointer, touch and keyboard.
- Color is never the only sign. Labels, dashes, shapes or words repeat the meaning.
- Unfinished periods are dashed and say "so far".
- If one number answers the question, show the number without a chart.

## Motion

Motion answers an action: a menu opens, a dialog comes forward, a result lands, a bar grows to its value. It lasts under half a second. The eye chart on sign-in comes into focus once. All of it stops when the device asks for reduced motion or the Display choice is Reduced.

## Do and don't

- **Do** take colors, sizes and corners from `tokens.css`.
- **Do** keep touch controls at least 44 px.
- **Do** check light and dark at 320, 390, 768, 1024 and 1280 px.
- **Don't** add gradients, glow, glass effects or decorative icons.
- **Don't** join facts with middle dots, add small capitals labels above headings, or add arrows to link text.
- **Don't** use the lens drawing as decoration.
- **Don't** build around the clinic name or logo. Both are placeholders.
