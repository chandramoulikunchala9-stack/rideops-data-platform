---
version: 1
slug: "frontend-src"
primary_target: "frontend/src"
related_targets: []
---

# Surface: Lens workspace (/app)

Mode: Operate. Audience: developers and small data teams who look after a few databases (secondary: portfolio reviewers). Job: see at a glance which database needs attention and why, understand one database without hopping pages, then act (re-test, query, open a table). Problems named by the user on 2026-11-27: looks plain, hard to scan, too many clicks, unclear next step. Scope: all Lens pages; layout and flow may change; every feature and route keeps working. World: the Lab Notebook (DESIGN.md), shared with the landing page.

## Direction contract

THESIS: The workspace is a pinboard of database printouts. The board answers "what needs me", and opening a card slides that database's whole report in beside the board, so no answer is more than one click away. It refuses the sidebar-plus-table admin layout and the tab-per-fact connection page.

OWN-WORLD: The Lab Notebook: quadrille paper ground, a slim dark-green cloth-cover spine with labelled icons and a yellow highlighter on the current place, white taped printouts for databases, graphite text, blue ink for actions and the latency trend, red pencil loops around failing state words, Kalam handwriting only for the next-step note, Martian Mono for database, table and URL names.

STORY: The user lands on the board, reads the state line and the handwritten next step, opens the worst card, sees state, figures, uptime, what Lens noticed and the largest tables in the drawer, then re-tests, opens the console with a prepared query, or goes to the full report whose sections sit behind notebook index tabs.

FIRST VIEWPORT: Spine on the left. "Databases" headline, the state line (icon + count + word per state), board/list toggle and Add connection on the right. The handwritten next-step note. Compact filters. Cards worst first in a responsive grid; the open card carries a highlighter outline and the drawer fills the right third.

FORM: board-drawer, dealt structure 5 of 6 on the ranked list. seed:f2f9cbe1f456e97c. Chosen on the decision page 2026-11-27. Signature interaction: card opens drawer via ?open=id (linkable, Escape closes, focus moves to the drawer). Motion grammar: cards settle in a stagger, drawer slides in from the right, next-step note writes on, failing words get a red-pencil loop; reduced motion shows the finished page.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
