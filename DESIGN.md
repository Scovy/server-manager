---
name: Homelab Dashboard
description: A municipal service bulletin for server health — cold paper surfaces, hairline rules, and a petrol rail — refusing the dark glassy mission-control default.
colors:
  paper-ground: "#eaf0f2"
  quiet-surface: "#f9fbfb"
  paper-sheet: "#ffffff"
  hover-tint: "#dfe9ec"
  hairline: "#cddadd"
  ink: "#172d35"
  muted-ink: "#49616a"
  faint-ink: "#546b73"
  acting-teal: "#006961"
  acting-teal-deep: "#004f49"
  confirmed-green: "#065f46"
  rust-amber: "#8f5200"
  signal-red: "#b3271b"
  marine-data: "#3568a2"
  petrol-rail: "#12343d"
  rail-ivory: "#eef4f6"
  rail-ivory-muted: "#a9c1c9"
typography:
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    letterSpacing: "0.08em"
  mono:
    fontFamily: "ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace"
    fontSize: "0.75rem"
    fontWeight: 400
rounded:
  sm: "2px"
  md: "3px"
  lg: "4px"
  xl: "6px"
  full: "9999px"
spacing:
  xs: "0.25rem"
  sm: "0.5rem"
  md: "1rem"
  lg: "1.5rem"
  xl: "2rem"
  2xl: "3rem"
components:
  button-primary:
    backgroundColor: "{colors.acting-teal}"
    textColor: "#ffffff"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1.5rem"
  button-primary-hover:
    backgroundColor: "{colors.acting-teal-deep}"
    textColor: "#ffffff"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1.5rem"
  button-danger:
    backgroundColor: "{colors.signal-red}"
    textColor: "#ffffff"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1.5rem"
  input:
    backgroundColor: "{colors.paper-sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "0.5rem 1rem"
  card:
    backgroundColor: "{colors.paper-sheet}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "1.5rem"
  badge:
    backgroundColor: "rgba(6, 95, 70, 0.12)"
    textColor: "{colors.confirmed-green}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "2px 0.5rem"
  nav-rail:
    backgroundColor: "{colors.petrol-rail}"
    textColor: "{colors.rail-ivory}"
  nav-rail-link-active:
    backgroundColor: "rgba(238, 244, 246, 0.16)"
    textColor: "#ffffff"
---

# Design System: Homelab Dashboard

## Overview

**Creative North Star: "The Municipal Service Bulletin"**

The panel reads as a dated municipal utility notice set into a familiar web-admin layout: cold paper surfaces ruled with hairlines, an ink text hierarchy with muted secondary ink, and a deep petrol masthead/rail carrying ivory navigation grouped like notice sections. The register is official, calm, and honest. The category default of dark glassy mission-control panels with glowing indigo accents is explicitly refused: the interface is flat and chrome-free — paper-light by default, with its Night Ledger dark scheme (see Colors) kept to the same rules.

Everything separates with hairline rules and surface tint. Depth, where it appears at all, is a shallow ink-tinted paper offset under a lifting element — never a glow, halo, or gradient. Labels are small uppercase tracked lines like notice headings; data reads in tabular numerals so instruments align like printed columns. One inline SVG icon set (24×24 viewBox, 1.75px stroke, round caps and joins, `currentColor`) is shared by every surface, always paired with a visible text label.

Color has two jobs, kept separate: teal acts — primary buttons, links, and the single focus convention — while the semantic set reports state (green healthy, rust-amber degraded, signal red failing) and marine leads data series. State is never carried by color alone: the rail marks the current section bold and underlined, container status pairs a dot with a word, thresholds tint the value and the meter fill together.

**Key Characteristics:**
- Cold paper ground (#eaf0f2) with white paper sheets and #cddadd hairline rules; the default scheme, mirrored dark by the Night Ledger tokens
- Petrol rail (#12343d) as the bulletin masthead with ivory text, grouped into notice sections
- Teal #006961 is the only acting color; semantic colors report, marine leads data
- Compact workhorse system type; no webfonts; tabular numerals for aligned numeric readouts
- Sharp printed-notice corners (2–6px); pills reserved for badges
- State never rides color alone; no gradients, no glow, no emoji, no one-sided accent bars

## Colors

A cold paper ledger: one acting teal, four reporting hues, and a paper/ink/rail neutral set — every color earns its place by legibility against paper.

### Primary
- **Acting Teal** (#006961): the only color that initiates actions — primary buttons, text links, focus edges (2px focus outlines, input focus border, card hover hairline). Deepens to #004f49 on hover. A 10% teal tint (`rgba(0, 105, 97, 0.1)`) is the input focus ring.

### Secondary
- **Marine Data Blue** (#3568a2): leads data and info — CPU chart series, network series, info badges and notices, and the Dashboard's quiet in-page cross-links. Reports and leads; never acts.
- **Petrol Rail** (#12343d): the shell chrome — desktop rail and mobile masthead, the auth identity panel, and the skip-link ground. Ivory text rides on it; it never appears inside the paper work area.

### Tertiary (the reporting set)
- **Confirmed Green** (#065f46): healthy state — success badges/notices, running status, optimum meter fills.
- **Rust Amber** (#8f5200): degraded state — warning badges/notices, paused containers, threshold warnings.
- **Signal Red** (#b3271b): failure — danger badges/notices/exceptions, dead containers, and the destructive action's button fill (hover #9c1f15).

### Neutral
- **Cold Paper Ground** (#eaf0f2): the page ground behind all paper surfaces.
- **Quiet Surface** (#f9fbfb): alternate quiet panel ground.
- **Paper Sheet** (#ffffff): cards, ruled sections, inputs, auth form paper.
- **Hover Tint** (#dfe9ec): paper hover ground for secondary buttons and table rows.
- **Hairline** (#cddadd): every 1px rule — card borders, table row separators, section headers, grid-gap stripes.
- **Bulletin Ink** (#172d35): primary text and chart axis ink.
- **Muted Ink** (#49616a): secondary text, labels, table headers.
- **Faint Ink** (#546b73): still-compliant tertiary text, hints, placeholders.
- **Rail Ivory** (#eef4f6): rail text; its 8%–16% tints are the rail's hover/active grounds.
- **Rail Ivory Muted** (#a9c1c9): rail secondary text, group headings, disabled-value meta.

### Named Rules
**The Acting Color Rule.** Teal is the only color that acts. Semantic hues report state, marine leads data, and red fills a button only where the action is destructive. Nothing decorative ever takes a color job.

**The No-Glow Rule.** No gradients, no glow, no colored shadows. Depth comes from hairline rules, surface tint, and shallow paper-offset shadows under lifting elements only.

### Night Ledger (dark scheme)

One token set, two resolved schemes. The light values above stay the default; `:root[data-theme='dark']` (System/Jasny/Ciemny setting, resolved before paint by the bootstrap script and kept live by the shared theme module) overrides color tokens only. The same bulletin under night light — same hairlines, spacing, type, shapes, and rules; no glass, no glow. Color-scheme native UI follows (`::selection`, scrollbar thumbs, form chrome); shadows stay plain ink offsets (black at night).

- **Grounds/ink:** #10181c ground, #151f24 quiet surface, #1a262d sheet, #22323a hover tint, #33454e hairlines; ivory ink #dce8eb, muted #a9bdc4, faint #93abb3 — every text pairing keeps ≥4.5:1 on its sheet.
- **Acting teal lifts** to #45b5aa (hover #6cc9c0), and teal/red fills carry ink text (#071316 / #1c0a08) instead of white. The reporting set lifts to #4cc38a green, #d9995d amber, #eb7568 red (hover #f08a7f); marine lifts to #85b3e3. Badge and tint grounds re-mix from the lifted hues; focus, selection, and scrollbar chrome track the lifted teal.
- **Instrument series lift** for the night sheet: charts run #4fc0b4 (teal) and #85b3e3 (marine) on #1a262d; the Dashboard's title ink trades petrol for ivory. The compose editor rides CodeMirror's bundled one-dark over token-driven chrome.
- **Fixed islands by intent:** the xterm terminal and the 2FA QR keep their own light-surface contrasts. Without the bootstrap script there is no `[data-theme]`: the panel renders light under any OS, and only native UI colors follow the system.

## Typography

**Display Font:** none — the system stack plays every role
**Body Font:** `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`
**Label/Mono Font:** `ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace`

**Character:** quiet, official, utilitarian. A compact workhorse system stack chosen so LAN-only deployments render identically with no webfont fetch; numbers and labels read as printed instrument text, not branded display type.

### Hierarchy
- **Headline** (700, 1.5rem, line-height 1.25, tracking −0.01em): page titles (Dashboard, ops pages, auth, boot plates).
- **Title** (600, 1rem): ruled section titles; the rail brand letterform is the tracked uppercase variant (0.9375rem, 700, 0.07em).
- **Body** (400, 0.875rem, line-height 1.55): default work text; 1rem for leads and emphasized body copy.
- **Label** (600, 0.75rem, 0.04–0.1em tracking, uppercase): printed notice labels — metric labels, dispatch labels, table headers, rail group headings (0.6875rem, 0.1em).
- **Mono** (400, 0.75rem): chart value readouts, container identifiers, terminal text; always paired with tabular numerals.
- **Numerals:** `font-variant-numeric: tabular-nums` on every aligned numeric readout (values, ages, versions).

### Named Rules
**The No-Webfont Rule.** System fonts only. The panel must render identically on a LAN-only deployment; a webfont fetch is a defect, not an enhancement.

**The Printed Label Rule.** Section eyebrows are small uppercase tracked labels in muted or faint ink — never accent-colored kickers.

## Layout

A petrol rail and a paper work area: desktop grid `248px minmax(0, 1fr)` (collapsible to a 68px icon rail with labels kept in the accessibility tree), content capped at 1400px with 2rem padding (1rem at ≤768px), 56px masthead band. The auth shell is the same thesis without the rail: a petrol identity letterhead column beside a white paper form column, stacking at 900px. Mobile (≤768px) turns the rail into a sticky petrol masthead and discloses the same single nav tree in flow behind a named Menu button; the desktop collapse toggle is hidden there. Spacing rhythm runs on the six-step scale (0.25 / 0.5 / 1 / 1.5 / 2 / 3rem), with grids and flex rows reusing `--space-sm` gaps. Breakpoints in play: 900px (readings strip 2-up, auth stacks), 860px (chart pair), 768px (masthead), 640px (dispatch and readings stack), 560px (ops sections tighten). 320px is the hard floor: nothing clips except named keyboard-scrollable table regions. Touch targets meet 44px on coarse pointers (buttons, inputs, rail links, menu button).

## Elevation & Depth

Flat by default. Separation is carried by 1px hairline rules and surface tint; shadows are shallow ink-tinted paper offsets that appear only on hover or lift (primary/danger button hover, card hover) — a sheet rising off the desk, never a halo. Inputs get a 3px teal focus ring, not a shadow.

### Shadow Vocabulary
- **Paper lift sm** (`0 1px 2px rgba(18, 45, 53, 0.08)`): the small offset, reserved for subtle lift.
- **Paper lift md** (`0 2px 6px rgba(18, 45, 53, 0.1), 0 1px 2px rgba(18, 45, 53, 0.06)`): button hover lift.
- **Card hover** (`0 2px 8px rgba(18, 45, 53, 0.12)`): card hover; shipped as `--shadow-glow`, a legacy name for plain depth now.

### Named Rules
**The Paper Rule.** Shadows are shallow petrol-ink offsets (2–8px blur, ≤0.12 alpha). If a shadow reads as a glow or carries a hue, it is wrong.

## Shapes

Sharp printed-notice corners on a five-step radius scale: 2px for chips, status marks, and notice edges; 3px for buttons, inputs, and rail links; 4px for cards, sections, and the readings strip; 6px held in reserve; 9999px pills only for badges, dots, and scrollbar thumbs. Containment comes from full borders, not clipping: every box carries a complete 1px hairline. The Dashboard's readings strip paints its grid gap in the hairline color so one white surface reads as segmented instrument cells, clipped to the container's 4px radius.

## Components

### Buttons
- **Shape:** 3px radius, compact `0.5rem 1.5rem` padding, 0.875rem/500 text, icon-to-label gap 0.5rem; 44px min-height on coarse pointers; pending state pairs a 1em ring spinner.
- **Primary:** teal fill, white text; hover deepens to #004f49 and lifts with paper-md shadow.
- **Secondary:** transparent on paper, ink text, hairline border; hover grounds in Hover Tint and darkens the border to Faint Ink.
- **Danger:** Signal Red fill, white text; hover #9c1f15 with lift. Reserved for destructive actions.
- **Hover / Focus:** the one global convention — 2px teal outline with 2px offset on every control; transitions at 150ms ease.

### Inputs / Fields
- **Style:** white field, 1px hairline, 3px radius, `0.5rem 1rem` padding; labels sit above in 0.875rem/500 Muted Ink.
- **Focus:** border shifts to Acting Teal plus a 3px `rgba(0, 105, 97, 0.1)` ring (the global teal outline is suppressed for fields).
- **Error / Disabled:** errors surface as full notices with stamped severity words — never red field chrome.

### Cards / Containers
- **Corner Style:** 4px radius (2px on the flatter ops-section variant).
- **Background:** Paper Sheet white on Cold Paper Ground.
- **Shadow Strategy:** flat at rest; hairline turns teal + card-hover shadow on interactive hover (`card`, settings index rows).
- **Border:** complete 1px hairline on every container.
- **Internal Padding:** 1.5rem (1rem mobile; ops sections run 1rem with ruled header bands).

### Chips & Badges
- **Badge:** uppercase tracked pill (0.75rem/600, 0.05em) — 12% tint of the semantic hue under paper with semantic ink text; the standard status marker.
- **Chip:** quieter rectangular mark (2px radius, 0.75rem/600) with a 10–12% `color-mix` tinted ground; Dashboard-only for unhealthy/restarting counts.
- **Status marks:** 6–8px dot plus a visible status word, colored `running`/`paused`/`dead` semantic ink.

### Notices
Full semantic treatment: 1px semantic-mixed border (45% over hairline), 8% tinted ground, body ink, and a stamped uppercase severity word (55% semantic mixed into ink for contrast). No one-sided accent bars.

### Navigation
- **Rail (desktop):** sticky Petrol Rail, 248px (68px collapsed; labels become visually-hidden, never display:none), nav in two-to-three-item groups under uppercase 0.6875rem/600/0.1em ivory-muted headings; links are 44px rows, Rail Ivory 400 text, hover #ffffff on an 8% ivory tint.
- **Active state:** 16% ivory tint ground, #ffffff, 600 weight, and a 2px underline offset 4px — bold/underline/`aria-current`, never color alone.
- **Masthead (mobile):** same petrol band as a sticky masthead; a named Menu button (bordered, 44px) discloses the same nav tree in flow, closing on selection and Escape; Sign out stays a bordered transparent ivory button in the footer.
- **Focus:** ivory 2px outline inside the rail; teal on paper.

### Icons
One inline SVG grammar, never a second set: 24×24 viewBox, no fill, 1.75px stroke, round caps and joins, `currentColor`, decorative (`aria-hidden`) — the adjacent text is the accessible name; never ship an icon without a label.

### Signature: The Status Dispatch Band
The memorable moment, owned by the Dashboard: a timestamped dispatch ledger at the top of the overview. A white sheet, 4px radius, ruled into cells by hairline column rules; uppercase tracked labels over tabular values; connection state and sample age as status indicators; real exceptions of the moment in semantic ink with an inline Retry button. Server status issued like a dated municipal notice — no invented all-clear states, a failed history load is stated, never swallowed.

### Charts (instrument surfaces)
Hairlined white panels: dashed CartesianGrid strokes in Hairline, axis text in Faint Ink, current values in mono with tabular numerals; CPU series in Marine, memory in Teal, network rx/tx in the marine/teal pair. Legend chips and threshold summary badges reuse the standard badge vocabulary.

## Do's and Don'ts

### Do:
- **Do** separate with hairlines: every container carries a complete 1px Hairline border; rules, not shadows, are the default edge.
- **Do** pair state with a word, weight, or underline (rail active bold + underline, status dot + word, value tint + meter fill).
- **Do** set `font-variant-numeric: tabular-nums` on every aligned numeric readout.
- **Do** keep 44px touch targets on coarse pointers and the 2px teal focus outline on every control.
- **Do** express severity with full borders, tinted grounds, and a stamped uppercase word.
- **Do** keep buttons compact (0.5rem 1.5rem) and transitions short (150ms ease state changes).

### Don't:
- **Don't** use gradients, glow, colored shadows, or emoji anywhere in the interface.
- **Don't** add a webfont fetch — LAN-only deployments must render identically.
- **Don't** give semantic colors an action job: only teal acts (red buttons for destructive actions only), and marine never fills an action.
- **Don't** invent an all-clear or healthy state the data does not report — the dispatch states real exceptions and failures honestly.
- **Don't** mark state with one-sided accent bars or color-only signals.
- **Don't** ship an icon without a visible label, or a second icon grammar beside the 1.75px stroke set.
