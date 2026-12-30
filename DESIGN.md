# CONNEX Operations: design system

**Status: applied to every screen (v0.6, navy and white, with depth, 3D pictures and colour icons). Follow it for every new screen.**

## 1. Idea

A harbour control room: calm, exact, quick to read. Colour is kept for meaning, so a late file is the loudest thing on the screen. The look comes from the port: container stencil lettering, painted steel, deep water.

Three rules decide every doubt:

1. The next thing to do is visible without scrolling.
2. Orange means "press here". Red, amber, green and blue mean status. They never swap jobs.
3. Numbers line up. Same width, right-aligned, with their unit.

## 2. Colour

Navy #17365D and white carry the app. Amber #E8A317 only warns and red only says late. Amber is too light to read as text on white, so it is the edge, the bar or the dot, with dark words beside it.

Use the names, never the values, in code. Text pairs below meet at least 4.5:1.

| Name | Light | Dark | Use |
| --- | --- | --- | --- |
| `ground` | #F1F5FA | #0A1524 | Page background |
| `surface` | #FFFFFF | #122136 | Tables, panels, forms |
| `sunken` | #F0F4F9 | #0D1A2C | Table headings, board lanes |
| `line` | #D5DEEA | #2A3F5C | Dividers, outlines |
| `control` | #74879F | #64809F | Borders of inputs (3:1) |
| `ink` | #0F1F35 | #EAF0F8 | Text |
| `ink-soft` | #4A5C74 | #A5B6CC | Secondary text |
| `harbour` | #17365D | #142C4B | Menu, page band, selected item |
| `harbour-ink` | #DBE6F3 | #DBE6F3 | Text on harbour |
| `action` | #C8400F | #C8400F | Main button only, with white text |
| `link` | #1B4F8F | #93BDF2 | Links, selected tab |
| `focus` | #1B4F8F | #93BDF2 | Keyboard focus ring |

Status, always with a word or icon, never colour alone:

| Status | Light: text on tint | Dark: text on tint |
| --- | --- | --- |
| Late | #9B1C1C on #FBE4E2 | #FFB4AC on #4A1916 |
| At risk | #6B3D00 on #FDEFCF, edge #E8A317 | #FFD48A on #443006, edge #E8A317 |
| Done | #14532D on #DAF1E0 | #9BE3B4 on #123A22 |
| In progress | #1E4583 on #DFE9FA | #AECBFF on #1F3A66 |
| Neutral | #41526A on #E4EAF2 | #C0CEDE on #24374F |

## 3. Type

Self-hosted, no outside font service.

| Role | Font | Size / line |
| --- | --- | --- |
| Page title | IBM Plex Sans Condensed 600 | 32 / 36, phone 26 / 30 |
| Large figure | IBM Plex Sans Condensed 600, tabular | 40 / 42, phone 32 / 34 |
| Section title | IBM Plex Sans 600 | 18 / 24 |
| Body, forms | IBM Plex Sans 400 | 15 / 22, inputs on phone 16 |
| Table, label | IBM Plex Sans 400 / 500 | 14 / 20 |
| Small note | IBM Plex Sans 400 | 13 / 18, the smallest allowed |
| File, BL and container numbers | IBM Plex Mono 500 | as the text around it |

Sentence case everywhere. No spaced-out capitals.

## 4. Space and layout

- Steps: 4, 8, 12, 16, 24, 32, 48.
- Desktop (from 1100): menu 252 wide and fixed, content up to 1520.
- Tablet (700 to 1099): menu shrinks to a 72 icon rail with names on focus and hover.
- Phone (below 700): top bar, plus a bottom bar with Command Center, Shipments, Drop a folder, Payments and Menu. Menu opens every other page.
- Field pages (`/field`): one column of at most 720. One card per truck, container or task, buttons 52 high over the full width, one orange button per card. A sheet asks once before anything is saved.
- Main page action stays in the page band. On a phone, a form's Save button stays at the bottom of the screen.
- Panels are used to group, not to decorate. Figures are raised tiles that stand half on the page band and half on the page.

## 5. Corners, lines, shadow

- Corners: 10 for inputs and buttons, 14 for panels and tiles, 16 for dialogs. Tags, counters and bars are fully round.
- Light comes from above. Panels and tiles have a 1 px line and the soft shadow `--lift`; what is pointed at rises to `--lift-2`.
- The main button is raised, and goes down when pressed. Dialogs and menus use `--float`.

## 6. Icons and graphics

- Colour icons (`<Glyph>`): a white symbol on a glossy tile, drawn for this app. For places: the menu, the phone bar, section titles, the big field buttons. Each place keeps its own colour everywhere. The tile colour names a place, never a status; amber is only for exceptions and problems.
- Line icons (`<Icon>`), Lucide: 20 px, 1.75 line. For actions inside buttons and for status tags. Trade-specific ones (container, vessel, truck, customs seal, bill of lading) are drawn on the same grid.
- Icons always go with a word, except in the tablet rail, where the name appears on focus and hover and is read by screen readers.
- 3D pictures: one family, modelled and rendered for this app (`src/art`, used through `<Art>`). One in every page band, one per figure on the Command Center, one in the main empty messages, and the port on the sign-in page. On a figure tile the picture stands on a soft tinted panel, red only when the figure is late. They never replace a word, and are left out on paper.
- Logo: the CONNEX gear with the orange and navy X (`<Logo>`, and `src/app/icon.svg` for the browser tab). Never redrawn or recoloured. The main button keeps its own deeper `action` orange, so white text stays readable.
- No emoji. No stock pictures.
- The voyage line (nine stages on one line, with the vessel at the current one) is the app's own graphic. It appears on the shipment file, and small in lists.

## 7. Components

| Component | Rules |
| --- | --- |
| Button | Main (`action`), standard (outline), quiet, danger. 40 high, 44 on touch. One main button per view. Shows "Saving…" while it works |
| Input | Label above, hint below, error below in red with an icon. 40 high, 44 on touch |
| Table | Heading stays in view. Numbers right. Whole row opens the file. On a phone each row becomes a short card with the same data |
| Filter bar | Search first, then filters. Active filters are visible and can be removed one by one |
| Status tag | Icon and word, colours from section 2 |
| Figure tile | Number, label, 3D picture on the Command Center, link to its list |
| Tabs | Underline in `link`. Scroll sideways on phones with a visible edge |
| Dialog | Centred on desktop, a sheet from the bottom on phones. Esc closes, focus returns |
| Message | Bottom right on desktop, top on phones. Success goes by itself, errors stay |
| Loading | Grey outline of the page that is coming, after 200 ms |
| Empty | One sentence on what belongs here, and the button that fills it |
| Error | What happened, what is safe, and Try again |

## 8. Charts

- Always from the database. If there is no data, the empty message, never a drawing.
- Bars start at zero. Values are written on the bar; a target is a labelled line.
- Columns are drawn as blocks with a side and a top. The front face is the value; the top is only depth.
- Series: #17365D / #93BDF2, then #86A3C6 / #54749C. Status colours only for status.
- Each chart has a title that says what it measures, and a text version for screen readers.

## 9. Motion

- 120 ms for hover and press, 200 ms for dialogs and menus, ease-out.
- The voyage line moves once when a stage changes.
- Nothing loops. All of it is off when the computer is set to reduce motion.

## 10. Light and dark

Follows the computer's setting. Status colours keep their meaning. Printed pages are always light.

## 11. Access

- Everything works with the keyboard, in reading order, with a 2 px focus ring.
- "Skip to content" is the first link.
- Text 4.5:1, controls 3:1. Touch targets 44 px.
- Usable at 360 px wide and at 200% zoom.
