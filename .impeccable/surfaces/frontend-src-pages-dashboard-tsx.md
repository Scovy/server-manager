---
version: 1
slug: "frontend-src-pages-dashboard-tsx"
primary_target: "frontend/src/pages/Dashboard.tsx"
related_targets: ["frontend/src/layouts/MainLayout.tsx"]
---

Scope: Homelab app shell (rail/masthead, tokens, global controls) plus the Dashboard (System Overview) — the authenticated panel operators open daily. Visitor mode: Operate.

Audience & job: self-hosting homelab operators and small-VPS admins. They open the panel to read host health and finish routine maintenance without SSH. Action: scan current state, then move from a failing indicator to the affected service via navigation.

Proof/content: live WS metrics merged with REST history (CPU, RAM, disk, containers, network), container stats table, alert webhook config, freshness and connection states. Constraints: no gradients, no glow, no emoji; compact workhorse system type; all text contrast >= 4.5; touch targets 44px; 320px without root clipping; focus-visible on every control; no custom popover dependencies.

Direction: #5 Municipal service bulletin — a paper utility status notice translated into a familiar web-admin UI. Cold paper workspace (ground #eaf0f2, white paper surfaces, hairlines #cddadd, ink #172d35, muted #49616a) against a petrol masthead/rail (#12343d, ivory text). Teal #006961 acts, marine #3568a2 leads data, rust-amber warns, signal red flags failure, deep teal confirms. Memorable moment: the Dashboard's timestamped dispatch band (owned by the Dashboard agent) — server status issued like a dated municipal notice. The shell's share: the petrol rail as the bulletin masthead, nav grouped like notice sections.

Unresolved decisions: resolved — Settings now ships a short index page (links to Security and to the Dashboard's alert configuration) and stays a direct rail item under Administration. Other routes (Login, SetupWizard, Security, Containers, …) inherit the light world through shared tokens; their owners own any page-local fixes.

## Direction contract

THESIS: Homelab reads as a municipal service bulletin — a dated paper utility notice set in a familiar web-admin layout — and refuses the category default of dark glassy mission-control panels with glowing indigo accents.

OWN-WORLD: cold paper ground #eaf0f2, white paper surfaces with #cddadd hairlines, ink #172d35, muted #49616a; petrol #12343d rail and masthead carrying ivory #eef4f6 navigation; teal #006961 acting color, marine #3568a2 data series; compact system type, uppercase tracked section labels, tabular numerals, sharp small radii, one consistent 1.75px stroke SVG icon set.

STORY: the operator glances at a status notice that looks official, dated, and honest, believes what its timestamps and state colors say because nothing is decorated, and acts along the petrol rail to the affected service or maintenance task.

FIRST VIEWPORT: desktop — petrol rail left: HOMELAB masthead with collapse toggle, then groups Overview / Services / Infrastructure / Administration, footer with user and Sign out; a light paper work area to the right, led on the Dashboard by its timestamped dispatch band; primary action is navigation. Mobile — a petrol masthead (brand plus a named Menu button) disclosing the same nav tree in flow.

FORM: Municipal service bulletin, direction hand card #5. seed: df46bff978de61a3

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
