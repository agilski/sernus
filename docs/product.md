# Sernus product: business, rules, screens, brand

These are decisions the owner (Zahid) made during design. Treat them as requirements. Ask before changing any of them.

## Business context

- **What it is**: a marketplace where customers book a date and time slot with a service provider. Services aren't necessarily home-based.
- **Market**: launching first in Indonesia. Amounts are shown in Rupiah. User-facing copy is in Bahasa Indonesia.
- **Providers are businesses** with dispatch staff, who confirm bookings and assign technicians. The in-app contact person for a booking can be the technician.
- **Scale plan**: about 5 providers at launch. The system must handle 100+ later without a redesign.
- **Technicians** mostly use Android phones.
- **Launch categories**: AC, Architect, CCTV, Promotion.
- **Payments**: at first, only bank transfer straight to the provider's account, or QRIS. The platform never holds the money. A payment gateway comes later.
- **Business model**: commission per booking (to keep the cost low for providers), not a subscription. While payments are manual, commission is billed to providers monthly. See `architecture.md` → Payments.
- **Communication**: chat first, calls later. Customer and technician phone numbers stay private, so calls will use masked numbers.

## Booking lifecycle (product view)

Six steps: **Pending → Booked → On the way → On progress → Finished → Completed**. **Cancelled** sits outside them.

1. **Pending**: the customer submitted the booking and is waiting for the provider. It **auto-cancels after 24 hours** if the provider doesn't confirm, with no charge.
2. **Booked**: the provider confirmed.
3. **On the way**: the customer sees the technician's **live location** and ETA.
4. **On progress**: the technician arrived and started.
5. **Finished** (shown to the customer as "Payment due"): the work evidence (photos) and the final invoice are submitted, and the customer pays.
6. **Completed**: payment received.

### Action rules

- **Reschedule and Cancel** exist only in Pending (Cancel only) and Booked (both).
- Both are locked **within 2 hours** of the appointment, and from On the way onward. A booking that has started can't be rescheduled.
- **Reschedule** sends the booking back to **Pending**, and the provider must confirm again.
- **Cancel** requires picking a reason.
- In On the way and On progress, only **Call and Message** are available.
- **Reviews** open only in Completed, after payment. A review is a star rating plus an optional comment, with no photos.
- Completed offers **Book again** and **Leave a review**. Cancelled offers **Book again** (and "Find another provider" on desktop).

### Invoice and payment rules

- Payment happens **after** the work, so the total on the booking form is an **estimate**.
- The customer and technician agree on the work and any extras **verbally on site**.
- Only the **provider** can edit the final invoice. The customer can only **review and pay**.
- If the customer has questions about the invoice, they use **Chat admin** or **Call admin** (the provider's admin).
- When the provider changes the invoice, the customer sees an "Invoice updated by provider" banner, and the total and the Pay button update. Each edit before payment is a new revision.
- **No edits after payment.**

## Screens

### Navigation

- Customer main tabs: **Home, Providers, Bookings, Profile**. Providers replaced the earlier Search tab.
- Notifications are a **single flat list**.

### Booking form

- Every field is required except **Notes** and **Photo** (a single optional image).
- **Address** can be typed in manually, or shared by searching on a map or using the current location.
- Mobile: **Review Booking** opens a summary sheet, then **Submit Booking**. Desktop shows the summary card and submits directly.

### My Bookings

- Tabs: **Active** (Pending to On progress), **Payment due** (Finished, with a red attention dot), **Past** (Completed and Cancelled). These replaced the earlier names Active / Pending Payment / Finished.
- Every booking has a **reference number** in the format **`SRN-YYMM-NNNN`** (for example `SRN-2611-4821`), shown on its card and in the detail screen's title. The Figma mockups still show the old `BK-xxxxx` style; `SRN-` is the decided format.
- List cards have no action buttons. Tapping a card opens the **booking detail** screen, where all actions happen.
- A card shows the provider avatar, service, provider name, status badge, date and time, a one-line hint in the status color (for example "Technician arriving around 10:20"), the reference number and the price.
- Empty state for Active: "No active bookings" plus a **Find a provider** button.

### Booking detail

- Top: back button, the reference number as the title, and a status badge.
- A **status banner** (tone per state) explains what's happening, for example the auto-cancel countdown in Pending.
- A **progress card** shows "Step N of 6", with a **View timeline** link that **expands inline** to each step with its time and description.
- On the way: live map with the technician's name, distance and ETA.
- Finished: work evidence photos, the final invoice (line items, extras, total), Chat admin / Call admin, and a **Pay** button.
- Completed: receipt, work evidence, Leave a review, Book again.
- Desktop: a horizontal stepper, with details on the left and a "Manage booking" card on the right. Reschedule and Cancel are greyed out once they're locked.
- A fixed bottom bar on mobile holds the actions for the current state.

### Figma

File: https://www.figma.com/design/BvlJckdXtEHu1h1Oeg6QQi

- **My bookings** page: mobile list, mobile booking detail for every state (plus two timeline-open variants), desktop list, and desktop detail for On the way. The other desktop states exist as SVG exports.
- **Components** page: Status badge, Status banner, Progress bar, Timeline step, Progress card, Booking card. Colors are Figma variables.
- Also designed: the booking flow, services, provider cards, home, results and payment screens on mobile. The desktop home, results and provider profile still need redesigning to match mobile.
- Not designed yet: the provider-side screens (dispatch dashboard), the technician app, admin.

## Brand

- **Name**: **Sernus** = **Ser**vice **Nus**antara. Earlier names (Jasatopia, JasaHome, Jasanity) are retired. Check PDKI trademark classes 35, 37, 42 and 9, and the domains sernus.id and sernus.co.id, before launch.
- **Direction**: clean and trustworthy, with fresh greens and teals.
- **Font**: **Figtree** (free, single family; friendly and approachable) on web and mobile. Note that early Figma screens used Inter and were switched to Figtree.
- **Logo (final)**: the A2 helping-hand shape on the P3 flat green badge, with two sparkles. The wordmark is **ser**nus, with "nus" in teal, and "SERVICE NUSANTARA" underneath in the primary lockup. The brand canvas has reversed, round-badge and small-size versions (48/32/24 px): https://claude.ai/artifact/2ZQdN8V8H8D64nYLQtnTL5
- **Colors**: the brand teal is **`#0E7C7B`** (from the Figma variables), with teal-dark `#0A5F5E` and teal-light `#E6F3F2`. `packages/ui-tokens`, `apps/web/src/app/globals.css` and `apps/mobile/app.json` use these. The final logo on the brand canvas uses `#0E7C7B` too.

### Figma color variables (status palette used in the screens)

| Token | Hex |
| --- | --- |
| ink | `#16212B` |
| muted | `#5B6770` |
| line | `#E3E7EA` |
| teal (brand) | `#0E7C7B` |
| teal-dark | `#0A5F5E` |
| teal-light | `#E6F3F2` |
| bg | `#F5F7F7` |
| gold | `#F2B544` |
| red | `#D64545` |
| amber-bg / amber-text | `#FFF1D6` / `#8A5A00` |
| green-bg / green-text | `#E4F4E8` / `#1E7A3C` |
| red-bg / red-text | `#FBE9E9` / `#9B2C2C` |
| input-border | `#C9D1D6` |
| disabled-bg / disabled-text | `#EEF0F1` / `#A3ACB2` |

These were the values at the time the My bookings screens were built. A later "new status palette" may have changed the badge colors, so check the Figma variables before coding them.
