# Design ↔ development handoff

Two Claude chats work on Sernus and can't message each other: the design chat (claude.ai: Figma SVGs, prototypes, online docs) and the development chat (VS Code). They pass changes through this file. Add a line when you hand something over, tick it when it's done.

## For development

<!-- Added by the design chat. Tick with the commit that built it. Format:
- [ ] YYYY-MM-DD — what changed (screens) — where: docs/design.md → section -->

## For design

<!-- Added by the development chat when code or a decision changes what a screen should show (copy, status, field, rule). Format:
- [ ] YYYY-MM-DD — what changed — where: docs/decisions.md → entry -->

- [ ] 2026-12-15 — **Invoice is locked once submitted; no revisions.** Remove the "Invoice updated by provider · New total …" banner from C03 `Booking Detail / 5 Finished – Timeline open` (Desktop and Mobile). On P01 `Provider Booking Detail / 5 Finished – Invoice` and P04 `Owner Booking Detail / 5 Finished – Invoice`, remove "Revision 2" and "Extras are agreed on site. Edits are allowed until payment is confirmed." (a sent invoice shows as read-only, with no Add extra or Send invoice). — where: docs/decisions.md → 2026-12-22 Finish and the final invoice
- [ ] 2026-12-15 — **New: Send invoice confirm sheet** (P01 and P04, Desktop and Mobile), e.g. `5 Finished – Invoice – Confirm send`: "Send Rp 250.000 to the customer? You can't change it after." with Send and Back. A wrong invoice is reopened only by Sernus support (13.1), so the sheet should make the total and the lock clear. — where: docs/decisions.md → 2026-12-22 Finish and the final invoice
- [ ] 2026-12-15 — **Draft invoice before sending.** After the operator finishes, the invoice is a draft only the team sees. P01/P04 `5 Finished – Invoice` (the draft) should not show "Payment · Waiting for customer"; show that it isn't sent yet (e.g. "Not sent to the customer yet"). The customer needs a new state, C03 `Booking Detail / 5 Finished – Waiting for the invoice` (Desktop and Mobile): job finished, evidence visible, no invoice and no Pay button yet (e.g. "Work finished · AC Teknik Jaya is preparing your invoice."). P02 `5 Finished` ("The admin issues the final invoice.") already fits. — where: docs/decisions.md → 2026-12-22 Finish and the final invoice; docs/product.md → Finish and invoice
- [ ] 2026-12-15 — **Every draft line is editable**, not only extras: each line has a description (up to 120 characters), quantity (1 to 999) and unit price, including the booked service line ("1 × AC cleaning"); lines can be removed; 1 to 20 lines; the subtotal must be above Rp 0. Today the design only has Add extra (name and amount). Add an edit-line sheet or inline editing on P01/P04 `5 Finished – Invoice`. — where: docs/decisions.md → 2026-12-22 Finish and the final invoice
- [ ] 2026-12-15 — **Payment reminders start when the invoice is sent**, not when the job finishes (customer at 1h, 2h, 3h; provider's Customer didn't pay at 5h). Check any copy or timeline text that says "after Finished". — where: docs/decisions.md → 2026-12-22 Finish and the final invoice; docs/design.md → Reminder copy
- [ ] 2026-12-15 — **Work evidence is up to 10 photos**, not 6: the "N of 6" counters on P02 `Provider Job Detail / 4 On progress` (and – Evidence required, 5 Finished), P01 `Provider Booking Detail / 4 On progress` and `5 Finished – Invoice`, and C03 "View all 6 photos" should use 10 as the maximum. — where: docs/decisions.md → 2026-12-19 On progress and work evidence
