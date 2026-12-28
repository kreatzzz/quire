---
version: alpha
name: Quire
description: A quiet PDF viewer in Apple's design language. System greys, translucent floating chrome, white pages, one system-blue accent.
colors:
  primary: "#007AFF"
  light:
    canvas: "#E8E8ED"
    surface: "#FFFFFF"
    material: "#FAFAFCC7"
    ink: "#1D1D1F"
    ink-2: "#6E6E73"
    ink-3: "#A1A1A6"
    accent: "#007AFF"
    ok: "#248A3D"
    warn: "#FF9500"
    warn-text: "#B45309"
    bad: "#D70015"
  dark:
    canvas: "#161618"
    surface: "#2C2C2E"
    material: "#28282BB8"
    ink: "#F5F5F7"
    ink-2: "#A1A1A6"
    ink-3: "#6E6E73"
    accent: "#0A84FF"
    ok: "#30D158"
    warn: "#FF9F0A"
    warn-text: "#FFB340"
    bad: "#FF453A"
  paper:
    original: "#FFFFFF"
    paper: "#F6EEDC"
    calm: "#E9E4D6"
    night: "#1E1E1E"
typography:
  large-title:
    fontFamily: Inter Variable
    fontSize: 28px
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: -0.025em
  title:
    fontFamily: Inter Variable
    fontSize: 17px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.02em
  body:
    fontFamily: Inter Variable
    fontSize: 13.5px
    fontWeight: 400
    lineHeight: 1.4
  secondary:
    fontFamily: Inter Variable
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.35
  section-label:
    fontFamily: Inter Variable
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.3
  data:
    fontFamily: ui-monospace
    fontSize: 10px
    fontWeight: 400
    lineHeight: 1.6
rounded:
  control: 9px
  row-group: 14px
  menu: 20px
  panel: 22px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
motion:
  enter:
    duration: 220ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  panel:
    duration: 300ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  press:
    duration: 150ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
  exit:
    duration: 150ms
    timingFunction: cubic-bezier(0.32, 0.72, 0, 1)
components:
  glass:
    backgroundColor: "{colors.light.material}"
    rounded: "{rounded.full}"
    height: 40px
  icon-button:
    textColor: "{colors.light.ink}"
    rounded: "{rounded.full}"
    size: 32px
  icon-button-active:
    backgroundColor: "#007AFF26"
    textColor: "{colors.light.accent}"
  row-group:
    backgroundColor: "{colors.light.surface}"
    rounded: "{rounded.row-group}"
  primary-action:
    backgroundColor: "{colors.light.accent}"
    textColor: "#FFFFFF"
    rounded: "{rounded.full}"
    padding: 0 20px
---

## Overview

Quire is a PDF viewer in the spirit of Sumatra (fast, small, keyboard-first) dressed in Apple's design language. It keeps the Acrobat features people need (signature validation, forms, comments, redaction) and drops the rest.

The page is the only opaque, bright object. All chrome is a translucent material floating over the canvas, so the document stays faintly visible underneath and nothing frames it edge to edge.

## Colors

- **Canvas** is Apple's light system grey behind pages, so white paper reads clearly.
- **Material** is the translucent fill for floating chrome: top-bar capsules, rail, panel, dock, menus, toasts. It is blurred and saturated (`backdrop-filter: blur(28px) saturate(180%)`) and falls back to `material-solid` when the system asks for reduced transparency.
- **Fills** (`surface-2`, `surface-3`) are translucent greys for hover, pressed and recessed controls, so they work on any material.
- **Ink** has three steps: content, secondary, tertiary.
- **Accent** is system blue by default and user-selectable (blue, purple, pink, orange, green, graphite). It marks the selected tool, action rows and the primary button. Selected states are an accent tint with an accent icon, never a solid black block.
- **ok / warn / bad** are Apple's green, orange and red. They only report status (signature checks, permissions, redaction), always with words beside them.
- **Paper themes** change only the page. Paper and Calm multiply a warm tint over the render; Night inverts luminance and keeps hues.

## Typography

SF Pro on Apple devices and Segoe UI on Windows; everywhere else a bundled Inter Variable (latin, ~48 KB, loaded once), so Linux never falls back to DejaVu. Weight stays light: semibold (600) only for the home title and panel or sheet titles, medium (500) for names, headlines and controls, regular for everything else. Tracking tightens as size grows: large titles at −0.025em, titles at −0.02em, body at −0.011em. Hierarchy comes from size and the three ink steps, not boldness. Counts, page numbers and zoom use tabular figures.

## Layout

Four floating pieces sit over a full-bleed canvas:

1. **Top bar.** Capsules. On the left: open, then document title and page count. On the right: signature status, undo/redo, then layout, appearance, print, save and commands.
2. **Rail.** A vertical capsule of seven panel toggles, centred on the left edge.
3. **Panel.** 312px wide, translucent, 22px radius. Pages re-centre in the space beside it, so it never covers a fitted page; when zoomed in, pages pass underneath.
4. **Dock.** A capsule at bottom centre with tools, swatches when relevant, page field and zoom. It centres on the page area, not the window.

Pages sit 16px apart with 64px clear above and 112px below. Two-page and book layouts share a 16px gutter; book view puts the cover alone on the right.

## Elevation & Depth

Depth comes from material, not borders: a 0.5px hairline ring, a bright top rim (`inset 0 0.5px 0 white`) and a soft wide shadow. Pages use a separate, quieter `paper` shadow. Blurred surfaces never nest; menus that open from glass are portalled to the body.

## Shapes

Bars and buttons are capsules (full radius). Controls inside panels use 9px, grouped rows 14px, and menus and panels 20 to 22px. Pages keep square corners: they are paper, not cards.

## Motion & Micro-interaction

One curve, `cubic-bezier(0.32, 0.72, 0, 1)`, stands in for a critically damped spring. It is the Tailwind default, so a plain `transition` is already right. Three speeds:

- **150ms:** press, hover, and everything that leaves.
- **220ms:** menus, sheets, toasts, control thumbs, chevrons.
- **300ms:** things that travel: the side panel, the pages and dock beside it, reordered thumbnails.

Rules:

- Floating surfaces use `animate-rise`: up 4px, from 0.97, out of their trigger's corner. They leave by the same path; `src/ui/motion.ts` does that for every `animate-rise` surface, so don't write exits by hand. It must be positioned absolute or fixed, or sit in a `scrim`.
- Parts revealed in place (disclosures, dock options) use `animate-fade`. They don't move.
- The command palette has no animation. It is a keyboard tool, used constantly.
- Buttons press to 0.97, icon buttons to 0.94.
- Only transform, opacity and colour animate, never size or position. Opening a panel lays the pages out once, then glides them there.
- Sheets from `src/organize/Sheet.tsx` move by themselves (`src/organize/sheetMotion.ts`). One that replaces another glides to its size (300ms) while the contents crossfade and the scrim stays still. When a part appears or goes, the glass and the parts below glide together. The glass is the one thing whose size may animate; its contents keep theirs. Group stacked fields in a `data-parts` element so each counts as a part.
- A button whose label changes while it works uses `WorkLabel`, so it keeps its width.
- Zoom has no animation: the old bitmap stretches until the sharp one lands.
- Reduced motion keeps fades and colour changes and drops all movement.

## Voice & Content Strategy

Plain verbs, short sentences, sentence case. Signature states say what happened ("Edited after signing", "Identity not verified"), never "Error". The line under a verdict tells people what it means for them.

## Components

- **Signature seal.** A text-only capsule in the top bar, coloured by the worst verdict: "Signed", "Signature needs review" or "Invalid signature". No icon, no badge on the rail.
- **Signatures panel.** Built like iOS Settings, text only. The verdict leads as a medium-weight headline (amber or red when there is a problem) with a one-line summary. Each signature gets an inset group: the signer row (name, date, a quiet locate button), then label/value rows (Contents, Identity, Certificate, Time) where the value is grey when fine, amber (`warn-text`) when it needs review and red when it fails, with any explanation underneath. Reason and location follow as label/value rows. Actions are plain accent text with chevrons, and details expand in place.
- **Layout menu.** Its button is always two sheets side by side. The open-book icon appears only on the Book row, so nothing else in the app should look like a book. The menu lists Single page, Two pages and Book with their shortcuts and a trailing checkmark, then a continuous-scroll switch and Present / Full screen buttons.
- **Appearance menu.** Opened from the "Aa" button: page-theme swatches, appearance (Auto, Light, Dark) and accent dots.
- **Home.** Title, tagline, a primary "Open PDF…" capsule, one row of the five commonest tools and "All tools", and a grid of recent documents with thumbnails and reading position.
- **Tab strip.** Appears only with two or more documents, inside the top bar's left capsule after the open button, in place of the title and page count (one document looks exactly as before). Tabs are compact capsules that shrink together to 96px, then scroll. The active tab is a raised white thumb, like a segmented control; others are secondary ink with a hover fill. Edited tabs add a tertiary "Edited" after the name. The close button appears on hover; middle-click closes; tabs drag to reorder.
- **Sheets.** Small glass cards that drop just below the top bar over a faint scrim: "Save changes…?" (Don't Save on the left, Cancel, Save…) and "Add to Favorites" (a name field whose placeholder is the page label).
- **Favorites panel.** Text only, grouped by document with the current one first. A row is the name (or "Page n"), with the page label in tertiary ink when named; rename and remove appear on hover. The home screen repeats favorites as a compact text grid under Recent, only when there are any.
- **Command palette.** Spotlight-sized, with a 20px query; the selected row is filled with the accent.
- **Pages panel (organizer).** Two columns of thumbnails, like Preview. The current page has a 2px accent ring; selected pages sit on a 12% accent tint with an accent label. Dragging lifts the selection (the originals dim to 35%), a small tilted thumbnail follows the pointer, and a 3px accent bar marks the gap where the pages will land; after a drop, thumbnails spring to their new places (380ms, the shared curve). The header shows "3 of 12 selected" and a ⋯ button.
- **Page menu.** Right-click on thumbnails, or the ⋯ button. Text only, 16px radius with 10px rows, shortcuts in faded text on the right; the hovered row fills with the accent, as in the palette. Page actions first, then document actions (Combine, Split, Reduce file size).
- **Organizer sheets.** Same glass sheet as Save changes: Combine (a numbered list you drag to reorder, with remove buttons), Split (Every / Ranges / Bookmarks segmented control, then one line saying what files it makes, in warning text when the input is wrong), Reduce file size (before and after sizes in a sentence), and a confirmation ("This will invalidate 2 signatures", Cancel / Continue).
- **Tools.** A 560px sheet: four quiet group labels, each over one row of four tools. A tool is a 22px line icon in the accent over its name, with no tile behind it; its description is the tooltip. Typing in the search field dims the tools that don't match and keeps every tool in its place; Enter runs the highlighted one, and the line at the foot describes it. It opens from the "Tools" capsule in the top bar (⌘/Ctrl E; only its icon below 900px), the home screen, the palette and the ⋯ menu. `src/tools/catalog.tsx` is the one list. Each tool then opens its own small sheet built from segmented controls, with one line saying what it will make. Page numbers and Watermark show the current page in small with the mark on it, which glides or turns as you choose; the number is drawn larger than life, in the accent. Saving many pictures shows a 3px accent line under its sentence.
- **Crop.** Drawn on the page itself: the area outside the box dims, eight white handles resize it, and a glass capsule centred over the pages shows the size in points, a This page / All pages control, Remove crop, Cancel and Crop.
- **Digital signing sheets.** The same glass sheet, laid out like iOS Settings with the shared rows in `src/ui/Rows.tsx`. Sign with digital ID: choose an ID (a trailing checkmark), choose a place (an empty field, "Draw a box on the page" or "No visible signature"), Reason and Location fields, then "More options" for certification and a timestamp server. The primary button says what happens next: "Sign" or "Place and sign". Digital IDs lists IDs as two-line rows ("Self-signed · until Dec 2031 · RSA") that expand to Export certificate / Delete; create and import are forms in the same sheet. Trust settings has two switches (Government trust lists with its date in a footnote, online revocation) and the certificates you trust.
- **Signature placement.** A crosshair over the pages and a glass hint capsule at the top ("Drag a box where the signature goes", Cancel). Dragging draws an accent box; a click places a 180×60 box. Esc or closing the document cancels.
- **Trust and revocation rows.** In the Signatures panel, Identity's explanation names the trust source in plain words ("EU Trusted List · Germany · …", "Root CA of India · CCA India 2022", "You trusted this certificate", "Your digital ID on this device"). Revocation and Time are label/value rows like the others; only a problem colours the value.
- **Make Quire your PDF app.** A sheet like the signature pad, text only. Install status in one plain line (or an Install capsule when the browser offers it), then an OS segmented control with three numbered steps. It is honest about browsers: file handling needs Chrome or Edge. It opens from the palette and from a quiet tertiary link at the foot of the home screen, never from a banner. The desktop app uses a small sheet instead ("Make Quire your PDF app?", Not Now / Make Default, or Open Settings on Windows). It appears by itself once, shortly after the first launch, and shows the numbered steps only if the change fails.
- **Markup menu.** One Dock button showing the last-used shape, with a small chevron that opens a popover: a row of five icon buttons (rectangle, ellipse, line, arrow, text box), then the stamps as text rows ("Reviewed" with a tertiary "date and name"). While a markup tool is active, the Dock's colour swatches gain a width picker drawn as three lines, or a text-size menu for text boxes. Shapes preview as you drag; stamps follow the cursor as a ghost.
- **Annotation popover.** One card for every annotation: colours, width or size when they apply, the comment, then "Author · 2h ago", replies indented below, a "Reply…" field (Enter sends) and the status in words with a quiet "Mark as…" menu. Boxes get a single corner handle for resizing.
- **Comment threads.** In the Comments panel a thread is a row with a thin colour bar in the annotation's colour (not an icon tile): kind, author and age on one line, the comment, the status in words (only "Rejected" is coloured, in `bad`), then replies indented with smaller text. Type and author filters are plain selects in the header; "Your name" and Import / Export XFDF links sit at the foot.
- **Compare.** The Compare panel opens only from "Compare with…". The header has previous / next and End; rows name the page and show removed words struck through in red and added words in green. On the page, added words get a faint green tint, a deletion is a thin red caret, and the current change has an accent ring. Nothing is written to the document.
- **Text recognition.** Reading a scan is automatic and never blocks: no sheet, no question, no progress bar. Its progress is a sentence where it matters ("Reading the scanned pages… 34%") in the Contents and Find panels. The sheet, from the palette, only holds settings: a Read scans automatically switch, the language, one line of status, and Stop or Read now.
- **Recognize offers.** When automatic reading is off, the same places say why something is missing and end in an accent "Recognize text", which starts at once. After a selection that caught nothing, a glass capsule beside the pointer says so, or that the page is still being read.
- **Contents panel.** The document's bookmarks, indented by level, with page numbers in tertiary ink; the entry being read has the accent tint. When the list was worked out from the text, a sentence above it says so. While looking it reads "Looking for headings…".
- **Read aloud.** A small glass capsule at the bottom right, level with the Dock: play/pause, a voice menu, a speed menu (0.75–2×) and close. The spoken word is tinted with the accent at 20%. It appears only while reading.

## Do's and Don'ts

- Do keep the page the brightest and only opaque thing on screen.
- Do carry status in words; colour only the words that report a problem. No status dots.
- Don't use solid black fills for selection; tint with the accent.
- Don't nest one blurred surface inside another.
- Don't use icons to fill space: no hero circles, icon tiles, avatars or icons beside text that already says what it is. Icons belong on buttons that have no label. The tools are the exception: there the icon is how you find one among sixteen.
- Don't add a permanent toolbar row. New actions go in the palette first.
- Don't call a drawn signature a "digital signature". It is ink, and the UI says so.

## Glass on Linux

The Linux desktop app uses the solid material instead of glass, because its web view often draws without a GPU. Everything floating must still read well when it is opaque.

## Logo

A Q made from one sheet: a ring whose lower-right corner stays square, like paper, and is folded over. White on system blue (`#007aff`), with a pale blue fold. `public/icon.svg` is the only source; `bun scripts/icons.ts` makes every other size. Don't redraw it, outline it or use it as decoration inside the app.
