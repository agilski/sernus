# Sernus design: Figma, screens and brand

Sources: [Sernus Figma Organisation Guide](https://claude.ai/artifact/TNL88J6HvQdegsPrTGVRbe) (synced 2026-12-06), the Figma file [BvlJckdXtEHu1h1Oeg6QQi](https://www.figma.com/design/BvlJckdXtEHu1h1Oeg6QQi) and the [brand canvas](https://claude.ai/artifact/2ZQdN8V8H8D64nYLQtnTL5). Product rules are in `docs/product.md`.

## How the screens were made

- Mockups are hand-generated SVGs (Python + cairosvg scripts in an `_source/` folder kept next to the outputs), imported into Figma manually. The owner is on Figma's free plan with a very small AI/tool quota, so **avoid spending Figma MCP tool calls**; read designs with `get_design_context` / `get_screenshot` only when needed.
- All copy in the mockups is **English**. Amounts are Rupiah (some early frames still show `$`).
- Customer mobile frames are 390 px and desktop 1440 px; they are the **same responsive page** in `apps/web` (and the customer mobile app). Provider mobile frames are 360 px.
- Desktop screens use a top header nav with the Sernus logo (the "Brand" placeholder was replaced in Dec 2026). The 88 px provider/admin sidebar shows the logo mark only (no tile since 2026-12-12).

## Figma pages

Codes: **C** customer app, **P** provider app, **S** Sernus admin. Shared pages: Cover / Read me, Foundations (mirrors `@sernus/ui-tokens`), Components, Archive (never built from).

| Page | Contents |
| --- | --- |
| C01 Home | Home logged in / out, Choose location (sheet on mobile, dropdown on desktop), Become a provider banner, save hearts on cards |
| C02 Providers | Search (Empty, typing, No suggestions; a dropdown under the field on desktop), results (incl. No results and No results, filters on), filters, provider profile (standard / quote service selected, details expanded, ongoing service states, Ask a question), Provider Reviews, Provider Gallery |
| C03 Booking | Booking form and summary, Booking Detail (one row per status plus sub-states), Payment (method, bank transfer, QRIS, cash, upload proof, submitted), Booking Actions (cancel, reschedule, review). Reschedule: `2d Booked – Reschedule requested`, `2c Booked – Reschedule declined`. Cash: `Payment / 2c Cash`, `5e` (waiting for technician), `5f` (cash not received). `5 Finished – Admin fee after launch` |
| C04 My Bookings | Active, Payment due, Past (month groups, filters, Standard / By quote tags, Leave a review, Book again, Request again), empty states |
| C05 Notifications | Notification list |
| C06 Quote Booking | Request form, quote and revisions, deposit and balance payment, event states with the PIC card, expired, cancelled, refund |
| C07 Chat | Chat list (one thread per provider), thread states, photo states |
| C08 Account | Log in gate, log in, sign up, verify phone (WhatsApp / SMS), forgot password, Profile, account details, saved addresses, settings, delete account, Saved providers |
| C09 Help and Reports | Help home, My reports, report flows, report detail, help topic, terms and privacy |
| P01 Provider Bookings | Booking inbox (New, Scheduled, Active, Payment), assign operator, decline reason, booking detail by status, reject payment, reschedule requested, cancelled by customer, cash waiting, admin fee on invoice, Suspended banner |
| P02 Provider Jobs | My jobs (Today, Upcoming, Done), job detail: start trip, live location, evidence and note, finish, collect cash / Not received; quote jobs, which the PIC starts and finishes (no trip step) |
| P03 Provider Quotes | Quote requests, quote builder (deposit, terms templates, saved terms), sent quotes, deposit confirm / reject, assign and change PIC |
| P04 Provider Owner | Owner-only differences: assign myself, My jobs, More menu, owner job flow |
| P05 Provider Settings | Business profile, Services (edit, pause, delete), Working hours and closed dates, Payment methods (main account, remove last method). Operators view only; Payment methods view only for Admins too (only the Owner edits them, 2026-12-10; Admin view-only frame to design) |
| P06 Provider Team | Members and Invited tabs, invite, member detail with activity log, days off, change role, remove with replacement |
| P07 Provider Onboarding | Owner sign-up, setup checklist (9 steps; step 5 Owner ID), add standard / quote service, Ready to submit, In review, Changes requested, Not approved, You are live, Not Live banner |
| P08 Provider Chat | Chat list (one thread per customer), threads, operator read-only |
| P09 Provider Notifications | Needs action and Updates, opened on app open, All caught up, operator view, menu dots |
| P10 Provider Account | Log in, forgot password, join team by invite or code (invite expired, already in a team), operator profile, My days off, Admin/Owner profile, change password and phone, app settings |
| P11 Provider Reports and Reviews | Reviews with reply and flag, report from a job, Sernus-requested refund with proof upload |
| P12 Provider Admin Fees | Monthly statements (Rp 0 during launch), statement detail, due statement with Sernus bank details, upload proof, paid |
| S01 Sernus Admin | Desktop only: Overview, Providers (review, approve, ask for changes, reject, suspend, reinstate), Reports, Reviews, Categories and areas, Commission (admin fee statements), Accounts, Log in |

Not designed in detail yet: some admin flows beyond S01's set.

## Frame naming

Every frame is `Screen / State / Platform` (for example `Booking Detail / 2b Booked within 2h / Mobile`).

- Platform is Mobile or Desktop, always last.
- Numbers only where order matters (booking status, multi-step flows); a letter suffix (2b, 5c) is a variant of that step.
- Sub-states after an en dash: `5 Finished – Details expanded`. Sheets and modals are sub-states drawn over the dimmed screen.
- Title case for screens, sentence case for states. Screen names match routes and tabs.
- One section per screen: mobile left, desktop right, states top to bottom in flow order, status tag Draft / In review / Ready for dev. Old copies go to Archive.
- Provider status numbers match the customer app (1 Pending to 6 Completed); operator job screens start at 2 Booked. Letter suffixes are per screen and don't match across apps.
- Quote Detail steps: 1 Requested, 2 Quote sent, 3 Deposit due, 4 Booked, 5 On progress, 6 Finished, 7 Completed, 8 Expired, 9 Cancelled (customer C06 uses the same numbers, up to 9d Refunded).

### Booking status names

| # | Figma | Code | Known sub-states |
| --- | --- | --- | --- |
| 1 | Pending | `pending` | |
| 2 | Booked | `booked` | 2b Booked within 2h |
| 3 | On the way | `on_the_way` | |
| 4 | On progress | `on_progress` | Timeline open |
| 5 | Finished | `finished` | 5b Details expanded, 5c Payment waiting, 5d Payment rejected |
| 6 | Completed | `completed` | |
| 7 | Cancelled | `cancelled` | |

Status 5 is always **Finished** in code and frame names; customers see it labelled "Payment due".

## Components

| Component | Variant properties |
| --- | --- |
| Booking / Status Badge | Status = Pending … Cancelled |
| Booking / Status Banner | Status |
| Booking / Progress Bar | Step = 1–7 |
| Booking / Timeline Step | State = Done, Current, Upcoming |
| Booking / Progress Card | Status |
| Booking / Booking Card | Status |
| Input / Address | State = Empty, Filled, Error; Mode = Manual, Share |
| Input / Photo | State = Empty, Uploading, Filled, Error |
| Button | Variant = Primary, Secondary, Ghost; Size = Small, Medium, Large |
| Navigation / Back Button | none |
| Navigation / Header | Context = Results, Provider |

Status colours were refined so similar states don't look alike: **grey** (Pending, Expired), **amber** (Quote requested, Quote sent), **blue** (Booked), **purple** (On the way / On progress), **orange** (Deposit due, Finished / Payment due), **green** (Completed), **red** (Cancelled). Check the Figma variables for the exact hex values before coding them.

## Notification icons

Style since 19 Dec 2026: **offset print on a blob**. A soft blob in the tone tint sits behind; the icon's main shape is filled with the tone's mid colour, shifted down-right by about an eighth of the size; one dark line (`#16212B`, 1.5 px on the 24 px grid) draws the icon for every tone. Blob about 1.15× the old circle (old: 30 px circle, 40 px in the customer list), icon never smaller than 22 px. The icon says the topic; the blob and fill say urgency. Layer name `icon-<category>-<tone>`. Overdue alerts (P09 Running late) use a matching `clock`. Script `_source/notif_icons_cd.py` (also the default in `notif_reviews.py`); reference page `Components / Notification Icons – Reference`.

| Category | Icon | Used for |
| --- | --- | --- |
| booking | calendar with a tick | New, confirmed, rescheduled, cancelled bookings |
| quote | document | Quote requests, sent, revisions, expiring |
| payment | wallet | Payment due, proof, confirmed or rejected, refunds |
| job | briefcase | Assigned, on the way, started, finished, starting soon |
| photos | camera | Evidence needed to finish |
| chat | speech bubble | New messages |
| review | star | Review requests, new reviews |
| team | people | Operator assigned or missing, days off, invites, role changes |

| Tone | Blob | Offset fill | Use |
| --- | --- | --- | --- |
| Info | `#E4F1F0` | `#A9AADB` | Updates needing nothing |
| Action | `#FFF0D6` | `#F2B551` | Something to do; all Needs action items |
| Problem | `#FDECEC` | `#EF8A8A` | Something went wrong |
| Done | `#E6F4EA` | `#7CC489` | Finished outcome |

## Edge-case screens (decided 2026-12-07, designed 2026-12-08)

94 frames for the edge cases (GAP-01 to GAP-24 in `docs/use-cases.md`), built by `_source/edge_customer.py`, `edge_provider.py` and `edge_admin.py` on top of the current screens with the shared kit `edge_kit.py` (status banner, cards, bottom sheets on mobile, dialogs on web, toast, offline bar). New sub-states take the next free letter. `preview_pdf.py` makes a vector PDF, one page per case.

| Page | Frames |
| --- | --- |
| C03 Booking | Booking / Form – Time just taken; Booking Detail / 2e Booked – Technician didn't come (+ – Confirm), 2f Booked – Reschedule expired, 3b On the way – Running late, 3c On the way – Location unavailable, 5g Finished – Waiting for provider, 5h Finished – Report a payment problem (+ – Report), 5i Finished – Payment reminder, 6b Completed – Review posted, 6c Completed – Review, edit closed, 7b Cancelled – By provider, 7c Cancelled – No-show, 7d Cancelled – Technician didn't come; Booking Actions / Edit review; Payment / Bank transfer – Waiting for connection |
| C06 Quote Booking | Quote Detail / 1b Requested – Edit brief, 2d Quote received – Newer quote available, 5b On progress – PIC changed; Quote Request / Form – Edit brief |
| C08 Account | Sign up / Create account – Phone number already used |
| Components | Feedback / Waiting for connection (offline bar; queued chips Waiting, Sending, Sent; queued photo; waiting button) |
| P01 Provider Bookings | Provider Booking Detail / 2c Booked – Reschedule requested – Accept and – Nobody free, 2d Booked – Updated by someone else, 2e Booked – Cancel booking (+ – Confirm), 5e Finished – Customer didn't pay (+ – Report), 5f Finished – Payment waiting reminder; Provider Bookings / Statement overdue – Warning and – Bookings paused |
| P02 Provider Jobs | Provider Job Detail / 2b Booked – Location required, 3b On the way – Customer not there (+ – Photo), 4b On progress – Waiting for connection |
| P03 Provider Quotes | Provider Quote Detail / 5b On progress – Change PIC |
| P05 Provider Settings | Payment Methods / Add bank account – Name rule, – Name doesn't match, – Pending review; Services / Edit – Pending requests |
| P09 Provider Notifications | Notifications / Needs action – Running late, Notifications off |
| P10 Provider Account | Profile / Delete account – In a team, Profile / Delete account |
| S01 Sernus Admin | Account Detail / Customer – Release phone number, Customer – Warn or ban; Provider Detail / Live – Payment account review |

No screen needed: closing or handing over a business (support-only); customer side of a paused provider (hidden from search); address outside the service area (already designed as Provider Profile / Address outside service area).

**Reminder copy.** Customer push after the invoice is sent: 1h "Payment due: pay Rp 250.000 to AC Teknik Jaya for your AC cleaning." 2h "Reminder: AC Teknik Jaya is waiting for Rp 250.000. Pay by transfer, QRIS or cash." 3h "Last reminder: please pay Rp 250.000 to AC Teknik Jaya. If something is wrong, chat with them." The booking banner shows "Payment due · reminder N of 3". Provider reminder when proof is waiting (1h, 2h): "Tara sent payment proof for SRN-2611-4821. Confirm or reject it."

**Prototypes.** Both prototypes have an "Edge cases" group in the side panel (24 customer screens, 25 provider screens), with buttons that play each trigger (for example "1 hour after the start, Rudi hasn't left"). Built by `_source/proto_edge.py`.

## Brand

- **Name**: **Sernus** = **Ser**vice **Nus**antara. Earlier names (Jasatopia, JasaHome, Jasanity) are retired. PDKI classes 35, 37, 42, 9 and the domains sernus.id / sernus.co.id were checked and look good so far. Dec 2026: a Korean cordless power-tool brand also uses SERNUS (써너스, MC Company, sold in Korea only); the name was kept because it is a different class and country, a PDKI search for "Sernus" came up empty, and sernus.id and sernus.com are free. File the Indonesian trademark (classes 9, 35, 37, 42) early.
- **Direction**: clean, friendly and trustworthy; Very Peri with Eggshell Blue (Dec 2026, replacing the greens and teals).
- **Font**: **Figtree** on web and mobile.
- **Logo (final, Dec 2026)**: option 3, **Interlock no. 4**, icon **C**: a pale Eggshell tile `#E4F1F0` with one Very Peri `#6667AA` and one deeper Eggshell `#5E9E9A` interlocking shape, beside the lowercase wordmark "sernus" ("ser" in Very Peri, "nus" in deeper Eggshell `#5E9E9A`; on dark or Very Peri backgrounds "ser" is white and "nus" is Eggshell `#9CC9C6`). Headers show the icon with the wordmark; the 88 px sidebar shows the icon only. The app icon stays C in light and dark mode. A **dark-mode draft** for the in-app header (only if the app gets a dark mode): muted indigo tile `#34365C` with light Very Peri `#A9AAD6` and Eggshell `#9CC9C6` shapes. The logo is always lowercase; in running text the name is written "Sernus". Since 2026-12-12 screens show the mark without the tile (see Logo without the tile below); app icons keep it. Supersedes the Very Peri tile with white and Eggshell shapes, and the open hand + check logo.
- **Colours (Dec 2026)**: brand **Very Peri `#6667AA`** for buttons, links, active tabs, selected items, the Home greeting band and the date-tile month band; Very Peri dark `#4F5090`; **Eggshell Blue `#9CC9C6`** for the brand canvas and backgrounds on dark Very Peri; Eggshell pale `#E4F1F0` for avatars, profile pictures, photo placeholders, selected surfaces, chips and category tiles (avatars and photos moved from `#9CC9C6` on 2026-12-12); deeper Eggshell `#5E9E9A` for the logo's second shape and "nus". Page background `#F5F7F7` unchanged. The teal (`#0E7C7B`, `#0A5F5E`, `#E6F3F2`) is retired everywhere: `packages/ui-tokens` (`colors.brand.primary`, `primaryDark`, `primaryLight`, `eggshell`, `eggshellDeep`), the web Tailwind theme (`brand-primary`, …) and both mobile apps switched on 2026-12-08. Neutrals in code are still placeholders.
- **Status colours (Dec 2026)**: Pending and Expired grey `#3B4650` on `#E8EBED`; Quote requested, Quote sent and countdowns amber `#7A4B00` on `#FFF0D6`; Booked, confirmed and info notes sky `#0A6083` on `#DDF1FA` (was blue); On the way, On progress and the Owner tag Orchid `#8E2B9E` on `#F7E6FA` (was purple, too close to Very Peri); Deposit due and Finished orange `#A33F00` on `#FFE6D1` (both sit under Payment due); Completed green `#1E7B45` on `#DDF3E4`; Cancelled red `#B3261E` on `#FBE3E3`. In code since 2026-12-08: `ui-tokens` `colors.bookingStatus.<status>` (`fg`, `bg`), `colors.countdown`, `colors.infoNote`, `colors.ownerTag`; web theme `--color-status-<status>` and `-bg`.
- **Layout (Dec 2026)**: the mobile booking form is one sheet with tear lines between sections.
- **Booking list cards (Dec 2026, option B, mobile and desktop)**: customer My Bookings and provider/owner Bookings use the same card: a date tile (month band in Very Peri, day, weekday), service, who (provider or customer), time range, price, the status pill top right, and one coloured status line under a divider. No booking reference and no Standard / By quote tag on list cards. Past cards keep Leave a review / Book again / Request again. Provider New cards show a grey Pending pill, an amber "Auto-cancels in 6h" (or "Rescheduled · …") line and Assign and confirm / Decline buttons. The provider desktop table became a 2-column grid of these cards.
- **Customer booking detail (Dec 2026)**: the standard booking timeline is as detailed as the provider app's: each done step shows date, time and who did it (e.g. "12 Nov, 20:10 · Confirmed by AC Teknik Jaya. Rudi Alamsyah assigned."), with the same times as the provider app; the desktop stepper shows the full date under each finished step. Booking ID and Type rows sit at the top of the provider card's details (on quotes, at the top of Your request).
- **Search (Dec 2026)**: the Home search bar and the Providers search bar both open Search. Search – Empty shows recent searches (with Clear) and the four categories as quick picks; typing shows suggestions (services and providers); Search – No suggestions shows "Search for '…'", a short note and the categories. On desktop all three are a dropdown under the focused field (first suggestion highlighted for the keyboard). The **Providers tab keeps the last filters**; Home category tiles and category chips start a fresh filtered list.
- **No results (Dec 2026)**: two cases. Results – No results (the search finds nothing): tips (check spelling, try a broader word), the categories as quick picks and **Clear search** as the main button. Results – No results, filters on (the query has providers but filters hide them all): "No providers match your filters" with **Clear filters** as the main button; the Filters badge (mobile) or sidebar (desktop) shows what is on.
- **App icons (2026-12-08)**: both Expo apps use icon C (mark from `brand/sernus-mark.svg`) on an Eggshell pale `#E4F1F0` tile and splash; regenerate with `python3 brand/_source/generate-app-icons.py` (needs rsvg-convert and Pillow). The iOS `assets/expo.icon` is still Expo's default; update it when an iOS build is planned.
- **Generators**: `_source/brand_refresh.py` (colours, logo, list cards), `customer_timeline.py`, `search_empty.py`, `search_states.py`, `logo_c.py`, `profile_out_fix.py`, `profile_header_fix.py`; prototypes `proto_booking.py` → `proto_search.py` → `proto_edge.py` → `proto_account.py` → `proto_cextra.py` (customer booking states, empty lists, chat photos, reports, Home logged out, gallery) → `proto_brand.py`. Provider prototype: `proto_provider.py` (imports `proto_edge.py`, `proto_onboarding.py` and `proto_settings.py` for P05 Settings, P06 Team and P10 Account, `proto_reviews.py` for P11 Reviews and Reports and P12 Admin Fees, and `proto_states.py` for empty states, suspended and the custom quote request) → `proto_brand.py`.
- **Settings names**: provider Profile row for language and notifications is "App settings" for every role; the business menu (More, desktop rail, page title) is "Settings" ("Business settings" is too long for the 88px desktop rail). Script `_source/settings_rename.py`.
- **Report Detail – Cash not received (C09, 2026-12-10)**: customer's report page for PY-07 (technician says the cash wasn't received), mobile and desktop; generator `_source/report_cash.py`.
- **Booking cards are tickets (2026-12-11)**: customer My Bookings and provider Bookings cards have a dashed tear line with side notches above the status text, and no line above the action buttons; generator `_source/ticket_cards.py`.
- **Booking card action row (12 Dec 2026)**: the gap from the status text to the action row is 14 px on customer and provider ticket cards. On customer Past cards, your rating is five 20 px stars (gold #F2B544, empty #E3E7EA), starting at the card padding and vertically centred on the action button, with no "You rated" label. Source: `_source/ticket_gap.py`, `_source/rating_options.py 4`.
- **Logo without the tile (12 Dec 2026)**: the mark has no pale tile on any screen (app icons keep it). Next to the wordmark it is about a third taller than the lowercase letters, centred on them, with the wordmark 6 px after it; in the provider sidebar rail it is 22 px high, centred. The over/under gap strokes use the background colour behind the logo; in code, cut the gap with a mask so the logo works on any background (dark mode). Source: `_source/logo_notile.py B`.
- **Eggshell roles (12 Dec 2026)**: pale `#E4F1F0` (`primaryLight`) for backgrounds: avatars, profile pictures, categories, chips, photo placeholders, the sidebar's active item, and text on the Very Peri greeting band; deep `#5E9E9A` (`eggshellDeep`) for foreground on light screens (logo mark, "nus" in the wordmark); base `#9CC9C6` for the brand canvas and backgrounds on dark Very Peri. Avatar initials stay Very Peri; image icons on photo placeholders are `#C3DFDD`. Source: `_source/pale_eggshell.py B`.
- **Category icons (12 Dec 2026, style replaced on 19 Dec; see Category icons (19 Dec 2026))**: one set for mobile and desktop (AC, Stove, Massage, Event Organizer): 24 px grid, outline, round caps and joins, shown at 28 px with a 2 px Very Peri line; ids `icon-ac`, `icon-stove`, `icon-massage`, `icon-event`. Mobile Home: centred in the pale tile above the name; desktop Home: centred in a 56 px pale circle beside the name. Reference frame: Components / Icons / Categories. Only Home shows category icons. Source: `_source/category_icons.py`.
- **Start-relative deadlines in the copy (13 Dec 2026)**: Pending bookings say "Confirm by 09:30 today" / "Auto-cancels in 2h, 1 hour before the start" (provider) and "Auto-cancels in 23h, 1 hour before your booking" (customer); countdowns count to 1 hour before the start. Reschedule screens say requests close 2 hours before and the provider can accept until 1 hour before the current time ("Reply by Fri 21 Nov, 09:00"); 2f says the request expired because nobody answered by 1 hour before. Quote screens give the deadline 6 hours before the first date ("Send by Fri 5 Dec, 18:00"), revisions included; 9 Cancelled – No response says no quote came by then (8 Expired is still the quote's validity date). Free cancellation reads "up to 2 hours before". P09 Opened on app open shows a "Reschedule request expired" update. Source: `_source/timing_copy.py`.
- **Team changes refused (13 Dec 2026, `BOOKINGS_NEED_MEMBER`)**: one sheet (mobile) / modal (desktop) per action, listing the waiting bookings that would have nobody free, with Go to bookings and Close: P06 Team Member – Remove blocked, Change role blocked, Days off request blocked, Set days off blocked; P10 Profile – Owner – Takes jobs blocked. P10 Profile has a **Takes jobs** switch row (Owner on, Admin off), and the Admin profile now has **My days off** (an Admin's own days off go to the Owner). Source: `_source/timing_screens.py`.
- **Pickers (13 Dec 2026)**: C06 Quote Request / Form – Pick start date greys out dates that start within 6 hours (at 19:30 on the 14th the earliest start is the 16th); C03 Booking / Form – 2 units offers only start times someone can cover for the full 2 hours, every hour from opening (08:30, 09:30, 10:30, 14:30, 15:30; label "free for 2 hours"). Source: `_source/timing_screens.py`.
- **Calendars (13 Dec 2026)**: mockup dates follow one calendar where 1 Nov is a Saturday and 1 Dec a Monday (Fri 14 Nov, Sat 6 Dec, Mon 15 Dec). Every month grid matches it and **weeks start on Monday on both apps** (customer grids were Sunday-first). The reschedule example's new time is Mon 24 Nov. Source: `_source/calendar_fix.py`; the prototype shells via `_source/proto_timing_patch.py`.
- **Status banner border (13 Dec 2026)**: the tinted status banner and status note at the top of booking, job, quote and help screens (both apps) have a 1 px border in their own hue (the title colour mixed 30% into the banner background) and 14 px corners, like the white cards (1 px `#E3E7EA`, 14 px). The orange Finished banners use the same style. Source: `_source/banner_border.py 0.3`.
- **Selected states (13 Dec 2026)**: every selected option row, picker row, selected service card and filter chip is light Very Peri `#EFEFF7` with its Very Peri border (was pale Eggshell, which hid the pale avatars on the selected operator); avatars have no border. The divider inside the selected service card is `#CFD0E8`. Pale Eggshell stays for avatars, categories and photo placeholders. Source: `_source/picker_select.py 2 all`.
- **Final invoice screens (15 Dec 2026)**: rules are in `docs/decisions.md` → 2026-12-22 Finish and the final invoice; this is how the screens show them. P01 `Provider Booking Detail` and P04 `Owner Booking Detail` / `5 Finished – Invoice` is the **draft**: a Draft tag, each line a tappable row (description, quantity × unit price, amount), Add line, the Payment card "Not sent", and Send invoice. `– Invoice – Edit line` is a sheet on mobile and a dialog on desktop (description with a 0/120 counter, quantity stepper, unit price, line total, Save line, Remove line); Add line opens it empty. `– Invoice – Confirm send` asks "Send Rp 250.000 to Tara?" with every line and the total. `5 Finished – Invoice sent` is new: read-only lines, "Sent 11:30" and a lock note ("Sent invoices can’t be changed. If something’s wrong, contact Sernus support."); every later frame (5b–6) shows the invoice read-only too. C03 `Booking Detail / 5 Finished – Waiting for the invoice` is new ("AC Teknik Jaya is preparing your invoice.", no Pay button). Lines read "1 × Freon top-up" (no "Extra:" type); the invoice notification reads "Invoice ready. Pay Rp 250.000 to AC Teknik Jaya." Work evidence counters go to 10 ("6 of 10"). Generators `_source/invoice_lock.py` (screens) and `_source/proto_invoice.py` (both prototypes).
- **Final invoice payments (16 Dec 2026)**: rules are in `docs/decisions.md` → 2026-12-23 Payments of the final invoice. P02 `Provider Job Detail / 5 Finished – Collect cash` no longer assumes cash: the note reads "Collect Rp 250.000 if Tara pays in cash" (Tara picks how to pay in her app; if she pays cash she taps I paid in cash first), Payment shows "Not paid yet", and Cash received stays disabled until she taps it. There is no Remind button anywhere (the customer gets only the automatic reminders). The Not received sheet (`5b … – Not received`) has the three reasons plus an optional "Add a note for Sernus"; Report to Sernus sends them. P01 `5c Reject payment`'s optional note shows "0/200". C03 `5d Payment rejected` shows the reason and the provider's note and asks for a new proof for the full total ("Upload a new proof for the full Rp 250.000."). Proof uploads (C03 Payment, C06 Quote Payment) read "PNG, JPG or PDF, up to 10 MB". C03 `5f` (cash under review) has no Pay button. Generator `_source/payments_copy.py`.
- **Warranty (18 Dec 2026)**: providers state their own warranties (e.g. "1-year freon warranty", "90-day installation warranty", "30-day service guarantee"), each covering one or more of their services. Customers see them on the provider profile: a **Warranty** row under Provider details in the About card, divided by a line, folded by default with Show/Hide like Provider details; the summary line ("Up to 1 year · from AC Teknik Jaya, not Sernus") shows only when open, then one tinted box per warranty with what's covered and "Covers: <service>". The final invoice card ends with the same row (customer C03 from 5 Finished to 6 Completed; provider P01/P04 once the invoice is sent and P02 job detail, never on the draft); open, it lists only the warranties for what's on the invoice, each with an end date counted from the job day ("For AC cleaning · until 14 Dec 2026"). Quote bookings show it only where a warranty covers the quoted service. New frames: C02 `Provider Profile / Warranty expanded`, C03 `Booking Detail / 5 Finished – Warranty expanded`, P05 `Warranty / List`, `/ Add`, `/ Edit`, `/ View only – Operator`, and a Warranty row on `Settings / Home`. The form (Owner and Admins; operators see the list read-only): Title (up to 60), What's covered (up to 120), How long (number + Days, Months or Years; starts on the day the job finishes), Covers these services (with Select all). Generators `_source/warranty.py`, prototypes `_source/proto_warranty.py`.
- **Payment timing, notifications and reviews (18 Dec 2026)**: answers to the 16–17 Dec handoff items. *Payment timing* (`docs/decisions.md` → 2026-12-24 Completion and stuck payments): the report buttons show before they unlock, greyed with the time — P01 `Provider Booking Detail / 5e Finished – Customer didn’t pay – Locked` ("Customer didn’t pay · available at 16:30", 5h after the send or last rejection) and C03 `Booking Detail / 5h Finished – Report a payment problem – Locked` ("Report a payment problem · available at 16:05", 3h after the proof); the operator gets the cash case, P02 `Provider Job Detail / 5b Finished – Customer paid cash – Reminder` ("Cash payment waiting 1 hour"); the C03 5i banner reads "Please pay Rp 250.000 to AC Teknik Jaya by bank transfer, QRIS or cash." so it fits a rejected payment too. *Notifications* (2026-12-25, 2026-12-26): C05 and P09 (Owner and Admins, operator; mobile and desktop panel) use the en.ts lines with three icon tones (action amber, info, problem red); a chat line shows the message itself (“Morning! Yes, in front of the gate.”), not "Open the chat to reply."; Needs action count = open items; operators get no chat lines yet; "Your booking starts soon" (C05) and "Job starting soon" (P09 Operator, Needs action) are in; long titles end with an ellipsis; the C05 desktop dropdown shows what fits and scrolls. C08 Settings and P10 App settings list the channels (customer: Bookings and quotes, Payments, Chat, News from Sernus off; provider adds Team) with one helper line on quiet hours (nothing pushes from 19:00 to 06:00 except new bookings for the Owner and Admins). *Reviews* (2026-12-27): Leave a review has a 0/1,000 counter; C03 `Booking Detail / 6d Completed – Review window closed` is new (30 days after Completed: no review button, only Book again; desktop card "Need AC Teknik Jaya again?"); P11 list drops Edit reply, the reply hint reads "Everyone can see it. You can edit or delete it for 1 day.", and the Flag sheet/dialog gains the optional "Add a note for Sernus" field. Generators `_source/payments_timing.py`, `_source/notif_reviews.py`; prototypes `_source/proto_edge.py` (locked buttons, cash reminder, review window closed in the Edge cases groups).
- **Warranty rules (18 Dec 2026)**: how P05 shows the rules in `docs/decisions.md` → 2026-12-28 Provider warranties. `Warranty / List – Limit reached`: with 20 warranties Add warranty is greyed, with "You have 20 warranties, the most allowed. Delete one to add another." under it. `Warranty / List – Not on your profile`: a warranty whose services are all paused shows the service with "(paused)" and a grey box with the tag "Not on your profile" and "Customers don’t see it because its only service is paused. It stays here so you can edit it or turn the service back on." `Warranty / List – Sernus reviewing`: a banner "Sernus is reviewing your business. You can change warranties once it’s approved.", Add warranty greyed, rows still open to read. Add and Edit warranty: the helper under How long reads "Up to 10 years. Starts on the day the job finishes." No frame needed for the profile row hiding when no warranty is left, or for the invoice listing only the booked service's warranties. Generator `_source/warranty_rules.py`; provider prototype buttons on the Warranty list (`_source/proto_warranty.py`).
- **Button order (19 Dec 2026)**: one rule for every pair of buttons, mobile and desktop. **Side by side**: the main action on the right, the other on the left ("Decline | Confirm booking", "Cancel | Save address", "Chat customer | Revise quote"). **Stacked**: the main action on top, then the others, red outline actions last ("Chat customer" above "Customer didn't pay"). A filled red button in a confirm ("Cancel and report", "Log out") is that confirm's main action. **Side by side or stacked**: side by side when both labels fit in half the width (about 32px of padding each); stacked when a label is longer or there are three buttons. So a narrow column can stack a pair that sits side by side on a wider card. When a stack becomes a row, sheets and bottom bars keep their bottom edge, dialogs and cards get shorter, and cards under them move up. Applied to 175 frames (121 reordered, 106 put side by side). Script `_source/button_order.py` (`survey` lists any pair that breaks the rule; run `generate` after any generator that draws buttons).
- **Category icons (19 Dec 2026)**: AC, Stove, Massage and Event Organizer use the notification icon style (offset print on a blob) in one palette: blob `#E4F1F0`, fill `#A9AADB`, dark line. Mobile category tiles on Home are white with a 1 px `#E3E7EA` border so the blob shows; on desktop the blob (radius 32) replaces the 56 px circle. Replaces the 12 Dec outline style. Script `_source/category_icons_cd.py`; reference page `Components / Icons – Categories`.
- **Book again (19 Dec 2026)**: Book again opens the booking form for the same provider with the same service already picked (quantity 1), not the provider profile. Request again on quote bookings opens the quote request form. On My bookings > Past, the card's buttons sit above the card's own tap area.
- **How it works (19 Dec 2026)**: customer Home replaces the three numbered steps with five journey cards that follow the app: 1 Find the right provider (search and results), 2 Book a set price (service with price, time slots; no quote line, since not every provider offers quotes), 3 Track your technician (small map, "Rudi · 6 min away", On the way), 4 Pay after the job (final invoice, bank transfer, QRIS or cash), 5 Rate the job (stars, review, Post review). Each card: a small piece of real app screen, a blob icon (search, calendar, pin, wallet, star; Information tone) with a Step pill, a title and one line. Mobile: a swipe carousel (cards 268 px, the next card peeks in, the last snaps right), "N of 5" and dots; the Figma frame shows card 1. Desktop: all five in one row, no swiping. Script `_source/how_it_works_a.py`; the customer prototype swipes (drag, tap a card or a dot).
- **Account lists (19 Dec 2026)**: Saved addresses ends with an **Add address** button (a sticky bottom bar on mobile, full width under the list on desktop), not a text link. Saved providers has **Select** in the header: it turns hearts into checkboxes, outlines picked cards and shows a red **Remove N providers** bar; Remove opens a confirm sheet ("Remove 2 saved providers?", Cancel | Remove, a dialog on desktop) before anything is removed, and Cancel in the header leaves select mode. New frames C08 `Saved Providers / Select` and `/ Remove – Confirm`. The rating star is a drawn shape, not the ★ character (Figtree has none). Script `_source/account_adjust.py`.
- **Delete account (19 Dec 2026)**: a menu row in its own card under Log out, laid out like the other rows (trash icon, label, chevron) in danger red #D64545, on every C08 frame with the account menu; not a centred text link.
- **Booking sent (21 Dec 2026)**: after Submit Booking the screen is **Booking sent**, not Booking confirmed, because the provider still has to confirm: top bar "Booking sent", heading "Waiting for confirmation", helper "<Provider> will confirm soon. We'll notify you.", the blob calendar icon with a **clock** (not a tick), the booking summary, **View my bookings** (full width) and Back to home. **Add to calendar is removed** (owner decided: no calendar feature at launch). The "Booking confirmed" push and notification stay, sent when the provider accepts. Frames C03 `Booking / Confirmation` (Mobile, Desktop); script `_source/booking_sent.py`.
- **Motion (21 Dec 2026)**: subtle and quick. Build with **Reanimated 4** (CSS transitions and animations for one-shot UI motion; worklets with Gesture Handler only for swipes and drags) and **Lottie** for a few illustrated moments (Booking sent, technician on the way, payment received, review sent, empty states). Rules: animate `transform` and `opacity` only (a width change only on a single view, with a reason); most motion 150–250 ms, illustrated moments at most 1.2 s and once; nothing loops except loading placeholders, which stop when content arrives; never animate every row of a list; respect reduced motion by jumping to the end state; motion never blocks input; check smoothness on a release build on a low-end Android phone (60 fps, no frame over 16.7 ms). Easing: `cubic-bezier(0.2, 0.8, 0.2, 1)` for arriving and moving, `cubic-bezier(0.4, 0, 0.2, 1)` for drawing and shape changes. Full comparison and the per-motion table: the Sernus app motion doc (Claude doc "Sernus app motion: how to build it").
- **Booking sent motion (21 Dec 2026)**: Submit Booking presses (scale 0.97, 0.14 s), shrinks to a 52 px circle (0.26 s, label fades), shows a spinner for as long as the request takes (at least 0.3 s), turns into a white tick (0.2 s), then Booking sent fades in (0.18 s): the blob grows in (scale 0.8 → 1, 0.24 s), the calendar line draws (0.32 s), the purple fill slides 2.8 px into place (0.22 s), the clock draws (0.24 s), then heading, helper, summary and buttons rise 8 px and fade in, 60–80 ms apart. About 2.4 s with a 0.6 s request. On failure the circle grows back into the button with an error toast. Reduced motion: straight to the finished screen. The icon is one Lottie file (blob, fill, line, clock layers; trim paths; under 10 KB). Preview `preview_motion_booking_sent.html`, timings in `_source/motion_options.py`; the customer prototype plays it from the Review booking sheet.
- **Card padding**: content inside a card starts 16px in on both platforms, avatars included (profile header, logged-out Profile), and a card ends at least 16px below its last button.

### Figma colour variables

| Token | Hex |
| --- | --- |
| ink | `#16212B` |
| muted | `#5B6770` |
| line | `#E3E7EA` |
| brand (Very Peri) | `#6667AA` (was teal `#0E7C7B`) |
| brand-dark | `#4F5090` (was `#0A5F5E`) |
| brand-light (Eggshell pale) | `#E4F1F0` (was `#E6F3F2`) |
| eggshell | `#9CC9C6` |
| bg | `#F5F7F7` |
| gold | `#F2B544` |
| red | `#D64545` |
| amber-bg / amber-text | `#FFF1D6` / `#8A5A00` |
| green-bg / green-text | `#E4F4E8` / `#1E7A3C` |
| red-bg / red-text | `#FBE9E9` / `#9B2C2C` |
| input-border | `#C9D1D6` |
| disabled-bg / disabled-text | `#EEF0F1` / `#A3ACB2` |

These are from when My Bookings was first built; the status palette has since changed. Read the current Figma variables before coding.
