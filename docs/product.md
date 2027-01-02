# Sernus product: business, roles, flows and rules

These are decisions the owner (Zahid) made during design. Treat them as requirements, and ask before changing any of them.

Source of truth: [Sernus: Business & Workflow](https://claude.ai/artifact/UPcxcpVgR65Yg9vnpxTv2N) (synced 2026-12-08). Screen inventory, Figma naming and brand are in `docs/design.md`. Technical design is in `docs/architecture.md`.

## Business context

| Aspect | Decision |
| --- | --- |
| What it is | A multi-provider services marketplace. Customers book a provider business straight into a time slot (Standard Service) or after agreeing a quote (Service by Quote). Services aren't only home-based |
| Market | Indonesia first. **Launch city: Bekasi only.** The location picker shows Bekasi as available and Jakarta, Bogor, Depok and Tangerang as "Coming soon" (example screens still show Jakarta) |
| Launch categories | **AC, Stove, Massage, Event Organizer** (changed Dec 2026; replaced Architect, CCTV, Promotion). Each provider has exactly one category, which sets the words and a few work rules (see Category rules) |
| Providers | Businesses with their own team of admins (dispatchers) and operators (technicians) |
| Launch scale | About 5 providers; must handle 100+ later without a redesign |
| Currency | Rupiah, integer amounts |
| Language | Every app launches in **English** with translation support built in. Bahasa Indonesia comes later, with a language switch in Profile saved on the user's account. Provider-written content (service names, quotes, invoices) and chat are not translated |
| Brand | Clean, friendly and trustworthy; Very Peri `#6667AA` with Eggshell Blue `#9CC9C6`, Figtree font, Interlock logo with the lowercase wordmark "sernus" (see `design.md`) |
| Contact privacy | Customer and technician phone numbers are never shown to each other. Chat ships first; masked calls come later |
| Files and photos | Photos (JPEG, PNG or WebP) up to **10 MB**; payment proofs and quote brief files can also be a PDF. Sernus removes location and camera details from every photo before anyone sees it. A file is visible only to whoever the booking, chat or profile it belongs to allows; the Owner's KTP only to Sernus. Files uploaded but never used are deleted after 7 days |

## Apps and roles

There are two apps, each on **mobile** (two separate Expo apps) and **web** (Next.js), plus a **Sernus admin** on desktop web only.

| Role | What they do | Where |
| --- | --- | --- |
| Customer | Finds a provider, books or requests a quote, chats, pays, reviews | Customer app (mobile and web) |
| Operator (technician) | Travels to the job sharing live location, does the work, uploads work evidence (at least one photo is required to finish, unless the category has photos off, as Massage does), confirms cash | Provider app |
| Admin (dispatcher) | Confirms or declines bookings, assigns operators, builds quotes, edits the final invoice, confirms payments, answers chat as "provider admin", sees admin fee statements | Provider app |
| Owner | Everything an admin and an operator can do, plus roles, payment methods and business settings | Provider app |
| Sernus admin | Approves providers, handles reports and disputes, runs admin fee statements | Web admin (`/admin`), one Super admin for now |

Code names: provider roles are `owner`, `admin`, `operator`.

### Provider role capabilities

Owner = Admin ∪ Operator. An Admin with **Takes jobs** on also does jobs: they can be assigned and then have the Operator's job rights for those jobs (decided 2026-12-13).

| Area | Capability | Operator | Admin | Owner |
| --- | --- | --- | --- | --- |
| Bookings | See the booking inbox (New, Scheduled, Active, Payment, Past) | No | Yes | Yes |
| Bookings | Confirm a booking (choosing the operator who will do it), or decline it with a reason (the customer sees the reason) | No | Yes | Yes |
| Bookings | Assign or reassign an operator | No | Yes, including themselves with Takes jobs on | Yes, including themselves |
| Bookings | Cancel a booking (with a reason) | No | Yes | Yes |
| Jobs | See own assigned jobs (My jobs) | Yes | Only with Takes jobs on, when assigned | Yes, when assigned to themselves |
| Jobs | Start the trip, share live location, start the job | Yes | Only with Takes jobs on, when assigned | Yes, when assigned to themselves |
| Jobs | Add work evidence (≥ 1 photo where the category requires it) and a note, then finish | Yes | Only with Takes jobs on, when assigned | Yes, when assigned to themselves |
| Invoice and payment | Edit and send the final invoice | No | Yes | Yes |
| Invoice and payment | Confirm or reject a bank transfer / QRIS payment | No | Yes | Yes |
| Invoice and payment | Confirm cash received | Only the operator who did the job | No | Only if they did the job |
| Service by Quote | See quote requests; build, send, revise a quote; decline with a reason | No | Yes | Yes |
| Service by Quote | Confirm or reject the deposit and the balance; upload refund proof | No | Yes | Yes |
| Service by Quote | Assign or change the person in charge (PIC) of a quote job | No | Yes, including themselves with Takes jobs on | Yes, including themselves |
| Service by Quote | Start the quote job, add work evidence | Yes, as PIC | Only with Takes jobs on, as PIC | Yes, as PIC |
| Service by Quote | Finish the quote job | Yes, as PIC | Yes | Yes |
| Chat | Chat with the customer | Own jobs only | Yes, as provider admin | Yes |
| Team | Team page; add or remove operators | No | Yes (operators only) | Yes (any role) |
| Admin fees | See monthly statements, upload transfer proof | No | Yes | Yes |
| Settings | Open the business profile | View only | Yes | Yes |
| Settings | Edit photos, about, service area, gallery, online links; services; working hours | No | Yes | Yes |
| Settings | Payment methods: see them | Yes | Yes | Yes |
| Settings | Payment methods: add, remove, change the main account (where customers send money) | No | No | Yes |
| Settings | Business details (team size, member since, verification) | View only | View only | View only |

Navigation: Operators get **My jobs, Chat, Profile**. Admins get **Bookings, Quotes, Chat, More**. Owners get **Bookings, My jobs, Chat, More**. On web, Admin and Owner also have Team and Settings in the left rail. The provider app has **no Home screen**: notifications open on app start (see Notifications).

## Accounts

### Customer accounts

- **Browsing is open.** Log in is asked for only when the customer acts: Book now, Request a quote, Ask a question, Chat or the save heart open a log in prompt (Log in / Create account).
- **Sign up**: full name, phone, email, password (≥ 8 characters), agree to terms. The phone is verified once with a **6-digit code by WhatsApp**, falling back to **SMS** automatically (the customer can also pick Send by SMS). Codes cost about Rp350–440 each, so they are used only for sign-up and changing the phone, never for every log in.
- **Email** is confirmed by link after sign-up. It blocks nothing; Profile shows a reminder until it is confirmed. An email is reserved only once confirmed: sign-up never refuses one, and an email another account has already confirmed can't be confirmed again. Receipts and booking confirmations go by email.
- **Log in**: phone number + password. After 5 wrong passwords, log in pauses for 15 minutes.
- **Codes** work for 10 minutes. After 5 wrong codes, wait 15 minutes.
- **Forgot password**: by email link only, valid 30 minutes. Saving the new password logs that device in and every other device out (decided 2026-12-26). On Android the link opens the app when it's installed, otherwise the web page. The new-password screen shows which account the link is for (email masked) and warns when another account is logged in on the phone. No email access → contact support.
- **Profile**: account details, saved addresses (up to 10, each with a map point and an optional note for the provider, exactly one default, filled in when booking), language, notification settings, help, terms, log out, delete account. Profile opens from the avatar at the top right (it isn't a tab).
- **Account changes**: changing the email, phone or password, and deleting the account, all ask for the current password first (wrong ones count toward the log-in pause). A new phone gets a code. Changing the phone or password logs out every other device; this one stays logged in.
- **Changing the email**: a confirmation link goes to the new email. A confirmed email stays in use (receipts, forgot password) until the new one is confirmed; an unconfirmed email is simply replaced.
- **Delete account**: needs the password; blocked while the customer has an ongoing service, and while Sernus bans them (they ask Sernus support instead, so the phone isn't freed to start over). A banned customer can't change their phone either. Past bookings stay with providers. The person's details (name, phone, email, addresses) are removed and every device is logged out; the phone number can sign up again as a new account.
- **Saved providers**: a heart on every provider card and Save on the provider profile; listed under Profile → Saved providers, newest first. A provider that is suspended (or otherwise not live) drops out of the list but stays saved, and comes back when it is live again.

### Provider accounts

- Staff accounts are separate from customer accounts; the same phone number can have both.
- Same rules as customers: phone + password log in for every role, WhatsApp/SMS codes, email confirmed by link, forgot password by email link (staff without email access ask their Owner), same lockouts.
- **Owner sign-up** creates the business, then the setup checklist (below).
- **Joining a team**: only by invite. An Admin or Owner creates a **single-use invite link or 6-character code, valid 7 days**, and picks the role, so nobody picks their own role. The link (`https://sernus.com/j#…`) carries its own long secret, and the 6-character code is for typing; a pending invite's link and code can be copied again any time. The same link opens the provider app on a phone that has it, and the web join page otherwise (desktop included). At most 20 pending invites per business. If too many wrong codes are tried in an hour (from anyone), typing a code pauses for everyone until the hour ends ("Too many tries, try again later"); invite links keep working. The invite shows the business, role and inviter; the invitee creates a staff account, verifies the phone and lands in the app.
- A staff account belongs to **one team at a time**. To move, the current Admin or Owner removes them first.
- No extra identity check for invited members for now (the Owner gives a KTP to go live).
- Every role can edit their photo, name and email (new email confirmed by link). Changing the phone sends a code to the new number.
- Admin and Owner profile also has change password and app settings (language; notification switches for bookings and quotes, payments, chat, team, news from Sernus). The Owner can't leave the team.

## Provider onboarding and go-live

- The Owner verifies their phone and lands on a **setup checklist of 9 steps**:
  1. Business basics (name, details, experience, and **one category, locked once Sernus approves** (see Category rules); can **suggest a category** under Other: the provider picks the **Other** category, types the category it wants, and keeps AC's rules until Sernus moves it to the new category or a listed one; if Sernus declines the suggestion, with a reason, the business stays in Other and can suggest another; the Owner and Admins are told either way)
  2. Location (picked on the map) and area coverage: **one or more live cities** from Sernus's list (Bekasi at launch); coming-soon cities become choosable when Sernus opens them
  3. Services and prices (at least one, standard or quote)
  4. Payment (bank account and/or QRIS)
  5. **Owner ID (photo of the Owner's KTP)**
  6. Photos (profile photo and gallery; the first gallery photo leads the profile and the cards)
  7. Working hours (default Mon–Sat 08:00–17:00)
  8. Online links (website, Instagram, Facebook, Google Maps)
  9. Team (invite later)
- **Steps 1–5 are required**; 6–9 are recommended and can be done after going live.
- **A step is done** when its data is there: name and category (1); a map point and at least one city (2); at least one service (3); a bank account or QRIS (4); the KTP (5); a profile photo and at least one gallery photo (6, decided 2027-02-13); the hours saved once, even if unchanged (7); at least one link turned on (8); anyone besides the Owner in the team (9). Removing that data undoes the step.
- **While Sernus reviews the business (In review) nothing can be edited**, so Sernus reviews exactly what was submitted; editing opens again on Changes requested or after going live (except the category, locked, and the KTP, deleted). A rejected business stays locked.
- Admins edit the setup steps too, except payment methods and the KTP (Owner only).
- **Go-live rule: Sernus approves every provider.** The Owner presses **Submit for review**. Sernus checks the profile and services, that the payment account holder matches the Owner, and that the KTP matches the Owner, usually within 2 working days. Outcomes: **approve** (live), **ask for changes** (flagged steps show a note, with an optional note to the Owner; the Owner resubmits), or **reject** for clear abuse with a reason (fake or copied business, service not allowed, ID doesn't match the Owner, other) (stays hidden, can't resubmit unless support reopens it, which counts as asking for changes). Getting started shows the Owner Sernus's latest notes or the rejection reason. Sernus sees the payment account holder in full and only the last 4 digits of the account number.
- Until approved, the provider is hidden from customers, **including direct profile links**, and can't receive bookings. Bookings shows a "Not live" banner (and "In review" while waiting).
- The KTP is seen only by Sernus and **deleted 30 days after approval**.
- A business always keeps at least one service, during setup too; after going live the last payment method can't be removed.

## Team and scheduling

- **Who can change what**: an Admin adds and removes Operators only. The Owner invites, promotes and removes Admins and Operators. Only the Owner changes or removes an Admin. **A business has one Owner** (the person who started it, decided 2026-12-11): nobody is invited or promoted to Owner, and the Owner can't be removed or change role; moving ownership is a support request for now. Nobody removes themselves or changes their own role. Removing an Admin, or making them an Operator, cancels the business's pending Operator invites (the Admin could see those codes); the Owner sends new ones.
- **Statuses**: members are Active or On leave. Invites are Pending, Expired or Revoked; pending invites can be copied or revoked, expired ones resent. No Paused status.
- **Removing a member** with upcoming (Booked) jobs needs one available replacement who takes **all** of those jobs at once; if the chosen person isn't free for every job, removal is blocked. **Not while they are on a job** (On the way or On progress): remove them once it is finished (decided 2026-12-13). Access ends immediately. A removed member stays named on past jobs and in logs. Someone who still has jobs can't stop taking jobs (role change, Takes jobs off) until those are reassigned.
- **Scheduling rules**: jobs use **hourly slots**. One person can't have two jobs in the same hour. Keep **at least 1 hour of travel time** between jobs. A daily job (such as an event) blocks the whole day. The same rules decide the free slots customers see (so with the only operator's job at 10:00–11:00, 09:00 and 11:00 aren't offered). Pickers (assign operator, assign PIC, replacement) list everyone who takes jobs; they grey out anyone who can't take the job and show why: on leave, an all-day job, overlapping hours, or < 1 hour travel time. **Busy** is a warning only: the person is free at that time but already has other jobs that day ("2 other jobs today"). Reassigning a job doesn't count that job against the person who has it.
- **Takes jobs**: Operators always take jobs. The Owner and Admins take jobs only with the **Takes jobs** switch on: on for the Owner from the start (so a one-person business is bookable), off for Admins. The Owner sets it for themselves or an Admin; an Admin for themselves. Free slots count only members who take jobs.
- **Days off** are whole days, only on days with no jobs (reassign a job first). Anyone **requests** their own: one request holds 1–14 dates (any dates, from today up to a year ahead on the business's calendar) and is approved or declined as a whole (it shows under Needs action). The Owner decides anyone's; an Admin decides Operators'. **An Admin's own days off go to the Owner.** Whoever may approve someone's days off can also set them directly, applying at once, and an Owner's own apply straight away. A date can be in only one pending or approved request per person. **Cancel**: the person or whoever may approve theirs; a pending request is withdrawn, an approved one loses its dates from today on (past dates stay as history). Declined and withdrawn dates can be asked for again. Approved days off take the person out of free slots and pickers (on leave) and are logged in their activity.
- **Team schedule**: Admins and Owners open **Schedule** from the menu (above Team) to see one day for the whole team: a column or row per person across working hours, each job a block coloured by status (booked, in progress, finished), the hour of travel time after each job shaded, and anyone on leave greyed out. A multi-day quote job shows as one block across the day, marked "Day 1 of 2" and "Continues". A line marks the current time on today. **View only**: a note links to new bookings still to assign (assigning stays in Bookings) and tapping a job opens it. Admins who don't take jobs aren't shown; Owners are. A week view comes later. Jobs on the schedule arrive with bookings (until then it shows hours, closed days and leave).
- **Activity log** per member (visible to Admin and Owner): job events (assigned, unassigned when the job moves to someone else, trip started, job started, evidence uploaded, finished) and account events (joined, role changed, days off). Filter: All, Jobs, Account.

## Provider settings after go-live

- **Services**: edit, pause or delete. A business always keeps at least one service, during setup too (add another before deleting the last). A service keeps its type (standard or quote). A quote service can hold a default deposit (10–50 %) and refund terms that each of its quotes starts with. A new price applies to new bookings only. A paused service is hidden from profile and search, but its confirmed bookings go ahead; it can't be paused while bookings for it still wait for an answer. A service with upcoming bookings can't be deleted (the app offers pause). Past bookings and reviews keep a deleted service's name.
- **Payment methods**: several bank accounts plus QRIS. One bank account is the **main account** customers pay into; the others are backups. The main account can't be removed until another is made main. The last method can't be removed. Once live, a new one waits for Sernus's review (see Payment account changed after approval).
- **Warranty** (decided 2026-12-28): the provider's own warranties, at most 20. Each has a title (up to 60 characters), what's covered (up to 120), how long (days, months or years, up to 10 years) and the services it covers. The Owner and Admins add, edit and delete them; Operators only see them. A warranty runs from the day the job is marked Finished. Customers see them on the provider profile (only warranties covering an active service) and on the final invoice once it's sent, where only the warranties covering the booked service show, each with its end date. Each invoice keeps the warranties as they were when it was sent, so later edits or deletes don't change it. No "Not covered" field for now.
- **Quantity** (per standard service): the provider chooses whether customers can pick a quantity. On: price and hours are per unit, with a maximum per booking (for example 10 AC units). Off: every booking is 1 unit and the form shows no stepper. Start times aren't limited by the longer duration; if a long booking won't fit the team's day, the Admin can decline it. The quantity shows with the service ("2 × AC cleaning") on the confirmation, booking details and invoice, for both sides.
- **Payment methods**: several bank accounts plus QRIS. One bank account is the **main account** customers pay into; the others are backups. The main account can't be removed until another is made main.
- **Working hours and closed dates**: weekly hours plus business-wide closed dates (for example public holidays) with an optional reason shown as "Closed". Customers can't book on closed dates; existing bookings on those dates stay booked and the app warns the provider to sort them out in chat.

## Service types

| Type | Button | Code (`service_type`) | Flow |
| --- | --- | --- | --- |
| **Standard Service** | **Book Now** | `standard` | Book a date and time slot |
| **Service by Quote** | **Request a Quote** | `quote` | Agree a price first (events and similar); no cart, no instant pay |

The provider sets the type per service; the profile shows the matching button.

**One ongoing service per provider**: a customer can have only one ongoing service with the same provider at a time (a booking from Pending to Finished, or a quote from Requested until completed, cancelled or expired). While one exists, the provider profile shows "You have an ongoing service" and replaces Book now / Request a quote with **View booking** (or View quote) and **Chat**.

## Customer journey (Standard Service)

1. **Home**: browse categories or tap the search bar; the location button picks one of the customer's saved addresses (see Location, distance and availability).
2. **Search** (Home or Providers search bar): recent searches and categories, then suggestions while typing; a suggestion or recent search opens the results for that query.
3. **Providers**: pick a provider from the results. The Providers tab keeps the last category and filters; a Home category tile starts a fresh list. No results gives tips and categories (search found nothing) or Clear filters (filters hide every match).
4. **Provider profile**: choose a service → **Book Now**, or **Ask a question** (opens chat).
5. **Booking form**: **1 to 5 standard services** of the provider, each with its quantity (a stepper from 1 up to the provider's maximum when the service allows quantity; price and hours multiply, so 2 × AC cleaning is Rp 300.000 and 2 hours), done **back to back in one visit** by one person (the visit's length adds up every service's quantity × hours, and so does its price; quote services can't be combined and keep Request a Quote; full-day services don't mix with services by the hour; decided 2026-12-23), date and time slot (a **full-day** service takes a day and runs from that day's opening to its closing), address (one of the customer's **saved addresses**, each with its map pin, since distance and the provider's cities are checked from the pin: the picked one shows with its note, default first, and **Change** opens the address list, where Add new address saves a new one with its pin and picks it; owner decided 2026-12-27, no typed address in the form), notes and one photo (both optional); every other field is required. Submit is refused when the address is outside every city the provider serves, the service was paused or deleted meanwhile, or the time was just taken.
6. **Summary**: mobile uses Review Booking → summary sheet → Submit Booking; desktop shows a summary card and submits directly.
7. **Booking created** with a reference like `SRN-2611-0001`, in **Pending**; it holds its slot at once. The provider gets a reminder every 2 hours before the start while it waits, and it auto-cancels 1 hour before the start if still unanswered.
8. **My Bookings → booking detail**: every action happens on the detail screen.
9. **Payment** at Finished: bank transfer, QRIS or cash.
10. **Review** once Completed, or Book again.

## Location, distance and availability

- **Launch city**: providers are onboarded in Bekasi first. **Bekasi means Kota Bekasi** (the city, not Kabupaten Bekasi) for now. Customers can save addresses anywhere; the City filter shows Bekasi as available and Jakarta, Bogor, Depok and Tangerang as Coming soon.
- **Location button** (header): picks one of the customer's saved addresses, the default first; there is no city choice there. With no saved address it shows an empty state with Add an address. For guests it reads "Add address" and opens log in (owner decided 2026-12-26). The pick is kept on the phone. Changing the address in the booking form changes this pick too.
- **Distance**: without a City filter, cards show km from the picked address. With a City filter (one or more cities), only providers whose service area includes those cities are listed (km still shown if there is an address). With no address and no city filter, cards show "Distance unknown", the profile's distance stat shows "No distance", and results show a banner to add an address or filter by city.
- **Out of area**: if the picked address is outside a provider's service area, Book now is blocked on the profile ("<provider> doesn't serve your <address name> address"); Ask a question stays available. An address's city comes from official city boundaries (an address up to about 200 m outside a boundary still counts as inside); an address in no city Sernus knows counts as outside every provider's area.
- **Search**: lists live providers only (never draft, in review or suspended ones, which are also hidden on direct profile links). The search text matches provider names, service titles and category names. With an address picked, the nearest come first; without one, A–Z by name. Paused services are hidden from the profile and from search.
- **Free slots** = opening hours minus closed dates, booked slots and days when the whole team is off. A slot is free while **at least one member who takes jobs** is free then (see Team and scheduling → Takes jobs). **A booking takes its slot from Submit**, Pending included, until it is declined, cancelled or auto-cancelled; until someone is assigned it takes one member who takes jobs for its **whole length** (every service's quantity × hours added up, a full-day service the whole day) with the hour of travel time, so the form offers only start times someone can cover for the booking's full length. **A team change can't leave a held booking with nobody**: approving or setting days off, removing a member, turning Takes jobs off or changing a role so someone stops taking jobs is refused while a booking waiting for an operator would have no one free; the Admin declines or reassigns those bookings first (the refusal names them). Slots start **every hour from opening** while the hour fits before closing (opens 08:30, closes 17:00 → 08:30 … 15:30). A slot must start **at least 2 hours from now**, and customers book **up to 30 days ahead** (today and the next 29 days, on the provider's calendar).
- **Card label** on the provider photo: with no date picked "Available today", "Tomorrow", "Next: Mon 23 Nov" or "Full this week"; with a date picked "1 slot left" (one free slot), "2 slots" or "3 slots", else "From 10:30", the first free time, or "Fully booked" when nothing is free then (owner decided 2026-12-26; Fully booked from the C02 frame, 2027-02-06). Quote-only providers show "Quote only". Fully booked or unavailable providers go to the bottom, slightly greyed out (never hidden); quote-only providers come between those with free slots and full ones. The label looks at the next 7 days, or the picked When days and time of day.
- **Filters**: When (Any time, Today, Tomorrow, This weekend, Pick a date) and Time of day (Any, Morning before 12:00, Afternoon 12:00–17:00, Evening after 17:00). Picking a date selects the sort "Earliest available"; on mobile **Pick a date** opens the phone's own date picker (today and the next 29 days) and the date shows as a removable chip, as do picked cities (owner decided 2026-12-26). The Filters badge counts the filters set in the sheet (category included, sort not); the sheet changes nothing until Show.
- **Sort and distance** (owner decided 2026-12-26): Sort by Highest rating (more reviews first on a tie, unrated last), Lowest price (each card's "From Rp …" is its cheapest Book now service; quote-only providers have no price), Nearest (A–Z without an address; **the default**, owner decided 2026-12-26) or Earliest available. Every sort orders providers **inside the availability groups** (free slots, then quote-only, then full), so a bookable provider stays above a full one. Distance (5, 10 or 25 km, or Any) counts from the picked address and does nothing without one. The filter sheet's button says how many providers match ("Show 8 providers").
- **Featured providers** on Home (owner decided 2026-12-26) are the two best-rated live providers, measured from the picked address when there is one; See all opens Providers sorted by Highest rating. **What customers say** (owner decided 2027-02-16) shows only real reviews, never made-up ones: the newest 4–5 star review with a comment of each live provider (not hidden by Sernus, no flag waiting), three providers, newest first; the section stays hidden while fewer than three providers have one. Each card shows the stars, the comment (two lines) and the reviewer as on the profile ("Tara W.", or "A customer").
- **Customer Home** (owner decided 2026-12-26): the greeting follows the phone's clock (Good morning before 12:00, Good afternoon until 18:00, Good evening after; guests see Welcome). The header has the location button, the notifications bell (red dot while anything is unread) and the avatar to Profile; guests get Log in. **Your active booking** shows one booking with its status: first one the customer has to pay (Finished, shown as Payment due, or a quote's Deposit due), otherwise the soonest from Pending to On progress; it is hidden when there is neither (owner decided 2027-01-01); the arrival time shows only on the booking detail (owner decided 2027-02-12), so the card has no arrival time or Track. The **Become a provider** banner waits for a provider sign-up.
- **Provider profile** shows "Open now · 08:00 - 17:00 today · Next free slot 13:00".
- **Paused bookings on the profile**: while a business's bookings are paused (an unpaid admin fee statement), Book now is greyed under "Not taking bookings right now", with no reason (C02 Not taking bookings).
- **Provider profile contents** (owner decided 2026-12-26, updated 2027-02-13): the gallery as a swipe carousel across the top (tap for the gallery) with back, **Share** ("{name} on Sernus" and the provider's sernus.com page) and Save; Verified (every live provider), rating or "No reviews yet", the provider's own city ("Bekasi, Indonesia", from its map point), today's hours and the next free slot (tap for this week's opening hours), then four stats: **Jobs done** (every Completed booking, Standard and Quote; "New" at 0), Experience, **On-time rate** (finished trips never flagged Running late, rounded down; "—" before the first trip) and distance. About holds the provider's text, its **Specialties** (up to 6 short tags the provider picks in Business profile; hidden until it adds some), its cities and turned-on links, **Provider details** (Team size in the category's word, Member since = the month Sernus approved it, "ID and phone verified") and **Warranty**, each folded. Services and Reviews (the two newest, See all) follow; empty parts are left out. A provider that only quotes shows Request a quote instead of Book now; while its bookings are paused Book now is greyed with no reason.

## Booking lifecycle (Standard Service)

**Pending → Booked → On the way → On progress → Finished → Completed**, plus **Cancelled**. Customers see "Step N of 6" with an expandable timeline that shows the date, time and who for each step (the same detail as the provider app).

1. **Pending**: waiting for the provider. Auto-cancels **1 hour before its start time** if still not confirmed, no charge, so nothing is cancelled at the booking time itself and both sides can plan. The provider gets a reminder **every 2 hours before the start** (2h, 4h, 6h … before, from the time it was made; none when the booking was made 2 hours or less before it). The provider can **decline with a reason**, which the customer sees.
2. **Booked**: confirmed; an operator is assigned. **There is no confirm without an operator**: the Owner or an Admin confirms by choosing someone who takes jobs and is free then (decided 2026-12-13); if nobody is free, they decline. The job can be **reassigned** to someone else free then until it starts (On the way); from then on it stays with whoever started it.
3. **On the way**: live location, distance and ETA. The assigned operator can tap On the way from **2 hours before the start** (owner decided 2026-12-18). Until a maps provider is chosen, the ETA is a rough estimate from the straight-line distance (× 1.4 for roads at 25 km/h).
4. **On progress**: the operator started on site; extras are agreed verbally.
5. **Finished** (shown as "Payment due"): work evidence (≥ 1 photo, mandatory where the category requires photos) and the final invoice are in; the customer pays. Work evidence is up to 10 photos and a note (1,000 characters), added by the member on the job while On progress; from Finished it is locked and the customer sees it.
6. **Completed**: payment confirmed; review unlocked.

### Business rules

| Area | Rule |
| --- | --- |
| Confirmation | Pending auto-cancels 1 hour before its start time if not confirmed. The provider gets a reminder every 2 hours before the start (2h, 4h, 6h … before; none when booked 2 hours or less ahead) |
| Decline | The provider must give a reason; the customer is told why. The Owner or an Admin can decline any time while Pending, and can confirm (with an operator free then) until 1 hour before the start. If two people answer at once, the first answer counts and the other is told who changed it |
| Assign | Confirm picks the operator; a Booked job can be reassigned until it starts. The picker lists everyone who takes jobs, greys out who can't take it (and why) and marks who has it now. If two people reassign at once, the job ends with one of them |
| Lock window | No reschedule or cancel within **2 hours** of the appointment, or once the job has started (On the way onward) |
| Reschedule | The customer asks for a new time; the booking **stays Booked at its current time** while the provider decides. The customer can ask until **2 hours before** the start; the provider can accept until **1 hour before** the current start. A decline, or no answer by then, keeps the original time, so a reschedule request never cancels a booking. A Pending booking (not confirmed yet) simply changes its requested time. One request waits at a time; the customer can withdraw it and ask again while still more than 2 hours before the start. The asked time must be free when asked (nothing is held for it) and is checked again on accept. Declining needs a reason the customer sees. A booking by the hour keeps its length; a full-day booking moves to another day |
| Cancel | The customer can cancel while Pending or Booked and must pick a reason: Changed my plans, Found another provider, Booked wrong details or Other (a note is optional). The Owner or an Admin can cancel a Booked booking with a reason in their own words, which the customer sees (a Pending booking is declined instead). Both stop 2 hours before the start. When the customer cancels, the provider sees who, when, the reason and that there's no charge; the slot reopens and the assigned operator is told. If both cancel at once, the first counts |
| During On the way / On progress | Only Chat (and later Call) |
| Finish and invoice | Finish (the member on the job, the Owner or an Admin) drafts the final invoice: one line per booked service (quantity × unit price) unless the Owner or an Admin writes the lines while finishing. Only the team sees the draft; the Owner or an Admin adds extras and taps **Send invoice**, confirms the total ("You can't change it after"), and then the customer sees it and can pay (decided 2026-12-22) |
| Invoice editing | Only the provider (the Owner or an Admin) edits the draft final invoice, every line included, as often as needed; the customer reviews and pays. Up to 20 lines, quantity 1 to 999 |
| Invoice changes | **None once sent**: the invoice is locked when the Owner or an Admin submits it, so the customer always pays the amount they saw. A wrong invoice is reopened only by Sernus support, once and before any payment is submitted, and the customer is told (13.1; decided 2026-12-22) |
| Extras | Agreed verbally on site, added to the invoice by the provider |
| After payment | No invoice edits |
| Payment timing | Standard: pay after the job. Quote: optional deposit upfront, balance after |
| Reviews | Only after payment: stars + optional comment, no photos |
| Booking reference | `SRN-YYMM-NNNN` (the month it was made, then a counter from 0001 each month; 5 digits past 9999), in booking detail (Booking ID row in the provider card details, or Your request on quotes); not on list cards |

## Payments

- **Manual at launch**: bank transfer to the provider's **main account** or QRIS. Sernus never holds the money. A gateway comes later.
- **One payment screen** for every payment (a standard booking's final invoice, a quote's deposit and its balance): amount, method (bank transfer or QRIS, plus cash for standard bookings), account details or the provider's QR code, proof upload and Submit. After Submit the customer is back on the booking, which shows the provider is checking the proof.
- **Bank transfer / QRIS**: the customer uploads proof (their confirmation); an Admin or Owner confirms or rejects it. Rejected → the customer sees why and can pay again.
- **Cash** (Standard bookings only; quote deposits and balances stay transfer or QRIS). Both sides confirm, always in this order:
  1. The customer taps **"I paid in cash"** after handing it over.
  2. The **operator who did the job** taps **"Cash received"**. Until step 1 their button is disabled; the customer gets the automatic payment reminders (no manual reminder button, decided 2026-12-23). Admins and Owners see both confirmations but can't confirm cash.
  3. If the operator didn't get the cash, or got less, they tap **"Not received"**: a report goes to Sernus, the booking stays open and the customer is told. Sernus sees both confirmations with times and the chat, then asks the customer to pay (a transfer/QRIS payment request), marks it paid if the cash turns up, or closes with no change.
- **Confirming completes the booking**: Confirm received (a proof) or Cash received marks the invoice paid and moves the booking to Completed at once. It can't be undone.
- **The customer always pays the invoice total**, one payment at a time: while a payment waits for the provider (or Sernus is looking into cash not received), no new one can be made.
- **Rejecting a proof**: one reason (Amount does not match, Proof is unreadable, Payment not received, Other) and an optional note for the customer (up to 200 characters).
- **Cash not received**: one reason (I did not get any cash, I got less than the total, Something else) and an optional note for Sernus.
- Proofs are images or PDFs up to 10 MB, seen by the customer, Sernus, the Owner, Admins and the operator on the job.

## How Sernus makes money: admin fee

- A flat **Rp 5.000 Sernus admin fee per booking**, paid by the **customer** as a line on the invoice. No provider subscription.
- For a Service by Quote it is charged **once**, as part of the quote total.
- **Waived during the early launch**: invoices show Rp 5.000 struck through and "Free"; the total is unchanged.
- The booking summary, booking form and confirmation **never show** the fee line; after launch the fee is simply in their total. Invoices, payment summaries and quote breakdowns show Subtotal and Sernus admin fee rows above the Total.
- The fee (and whether it's waived) is **snapshotted on each booking** at creation.
- The provider collects the full total, including the fee. When a booking reaches Completed, a fee entry is written (Rp 0 while waived).
- **Monthly statements**: on the 1st, each provider gets a statement of fees on completed bookings **plus any refunds Sernus paid on their behalf (owed even during launch)**, due by the 15th, with Sernus's bank details and a reference. The provider uploads the transfer proof; Sernus checks it within 1 working day and marks it paid, and can send reminders. Statements with nothing due show as Waived (Rp 0 during launch).
- **Statement rules** (decided 2026-12-23): months and dates run on **WIB (Jakarta) for every business**. Only businesses with **activity** in the month (a completed booking or a Sernus-paid refund) get a statement. Reference `ADM-YYMM-NNNN`. Pay-to is **Sernus's bank account only** (no QRIS), set on the server. The Owner and Admins see statements and upload the proof (Operators don't). Reminders at **09:00 WIB on the 12th and the 15th** while due, plus reminders Sernus sends by hand. **Wrong proof**: Sernus rejects it with a reason; it goes back to due (overdue once past the due date) and the **due date doesn't move**. A **sent proof stops the clock**: no overdue warning or pause while Sernus checks it (only the first proof holds off or lifts a pause, see below). A **Waived statement still gets an update line** in notifications.
- Overdue statements stop a provider from receiving new bookings (below).
- Later, a gateway with split payments (for example Xendit xenPlatform) takes the fee at payment time.
- Risk: under-reporting totals and moving repeat customers off-platform. Mitigations: the customer confirms the amount paid; reviews and history count only for completed on-platform bookings; paying outside Sernus gets a recorded warning, and repeats lead to suspension.
- Open: local tax rules for invoicing the fee.

## Service by Quote flow

**Quote requested → Quote sent → Deposit due (optional) → Booked → On progress → Finished → Completed**, plus **Expired** and **Cancelled**. On the way and live tracking are skipped. Both types share My Bookings, chat, invoice revisions, the timeline and reviews.

- **One provider per request.** Saving a draft brief is a future feature.
- **Brief**: dates (one or several days), location, budget range and notes, plus a field set by the category: **number of units** for AC and Stove (for example New building AC setup, 12 AC units), **guest count** for Event Organizer, none for Massage. Reference files (photos or PDF) are optional.
- **Quote services and custom requests**: every provider profile ends its Services list with "Need something not listed? Request a custom quote", which opens the same request form as a **Custom request**; providers don't set it up. Named quote services are optional, for project types a provider wants to be found for: each has a short description, an optional Starting price shown as "From Rp 5.000.000" and a minimum notice (customers can't ask for an earlier start). A custom request has no service: the provider sees it under the customer's project name, labelled Custom request. Everything after the request is the same for both.
- **Response time**: the provider can send the quote until **6 hours before the start** of the first requested date (00:00 on the provider's calendar), or the request auto-cancels; a reminder comes **12 hours before** (none when the request came in later than that). A request must come in at least 6 hours before that start, so the earliest date is effectively tomorrow when sent before 18:00. The provider can decline with a reason.
- **Quote**: line items (as on the invoice: up to 20 lines), total (including the admin fee once), schedule (the provider's own days, 1–14 within 180 days, each with a start and end time; they may differ from the request), optional deposit, **cancellation and refund terms (required in every quote)**, and an expiry (3 days by default, at most 6 hours before the first day). Questions go through chat; the customer's **Request changes** on a quote sends their text as a chat message to the provider (decided 2027-02-16; no separate waiting step); each change is a new revision with its own expiry; the customer sees and accepts only the latest one, **with its days**, and agrees to the terms. An unanswered quote moves to Expired. When sending, the provider is warned about days nobody on the team is free (sending still works; accepting checks again).
- **Terms**: the provider picks a template (**Flexible, Standard, Strict**), edits it or writes their own. Each provider has **one saved terms slot** ("My saved terms"); saving again replaces it.
- **Deposit**: **off by default**. If used, it is **10%, 20%, 30%, 40% or 50%** of the total (admin fee included), rounded up to the next Rp 1.000, paid by transfer or QRIS straight to the provider, who confirms it to move the booking to Booked.
- **Accepting** (decided 2026-12-19): the customer accepts the latest revision before it expires and agrees to the terms. Accepting checks that someone who takes jobs is free on every quoted day and **holds those days** (refused, naming the taken days, if not). Without a deposit the booking is Booked; with one it is **Deposit due**: the proof must come **within 24 hours and no later than 6 hours before the first day**, or the booking is cancelled and the days freed (reminders 12 and 2 hours before the deadline). The Owner or an Admin confirms the proof (→ Booked) or rejects it; after a rejection the customer gets **6 more hours** (never past 6 hours before the first day; cancelled at once if no time is left). A waiting proof is never cancelled automatically; the Owner and Admins are reminded 2 hours after it was sent and 6 hours before the first day. While Deposit due, the customer or the Owner or an Admin can cancel with a reason **until a proof is sent**; while one waits, nobody can.
- **No reschedule in the app** for quote jobs: changes go through chat.
- **Person in charge (PIC)**: after Booked, an Admin or Owner assigns **one person who takes jobs** for the whole job (multi-day included): an Operator, the Owner, or an Admin with Takes jobs on, themselves included. Assigning is open any time after Booked and **required before the start**: the Owner and Admins are reminded **24 hours and 2 hours before the first day's start** while nobody is assigned (only the 2-hour one for a job booked inside 24 hours). Changeable at any time, mid-job included (decided 2026-12-07; see Edge cases). The PIC must be **free on every remaining day**: the picker greys out a clash and names the days; Busy shows a warning. Button: **"Assign PIC"**. The customer is told ("Person in charge assigned", then "changed"), the new PIC is told, the old PIC is told and loses access, and the Owner and Admins see it in Updates (not whoever made the change). The customer sees the PIC's **name only**, never their phone, and reaches them through the booking's thread; the PIC card has no chat button of its own.
- **The job**: the PIC starts the job (**On progress**) from **2 hours before the first day's start** (late is fine; with no PIC nobody can start), uploads work evidence (≥ 1 photo where the category requires it) and finishes it (**Finished**), **not before the last day** (the Owner or an Admin can also finish). The customer sees the evidence and the PIC's note from Finished on and can open the timeline from the progress card. The draft final invoice **starts from the quote's lines** (the provider can change them). The customer then pays the **remaining balance** (final invoice minus the deposit paid; transfer or QRIS) on the same payment screen, with the same reminders as a standard invoice (1, 2 and 3 hours after it's sent; "Customer didn't pay" opens at 5 hours), and the booking goes to **Completed**. The final invoice **can't be less than the deposit**; if it equals the deposit, nothing is left to pay and sending it completes the booking.
- **Lock**: the 2-hour rule doesn't apply once a deposit is paid; the booking is locked in the app. A quote **without** a deposit follows the 2-hour rule before its first day.
- **Cancelling after the deposit**: the customer can't cancel in the app. They see the terms and a **Cancel or change** option that opens chat with the provider. The Owner or an Admin cancels **while the booking is Booked** (until the job starts; no 2-hour lock, and never once On progress), records **who asked**, sets the refund under their terms (**full, partial (an amount below the deposit) or none**) and writes a **reason the customer sees**. If the provider cancels on their own (they can't do the job), the customer always gets a **full refund**. The provider transfers any refund and uploads the transfer proof **within 3 days**: the Owner and Admins see **Refund due** in Needs action until then, with reminders 1, 2 and 3 days after the cancel; after that the customer can report it to Sernus. The customer is told the booking was cancelled, with the refund amount (or no refund) and the reason; the PIC is told they lost the job; the Owner and Admins see it in Updates (not whoever cancelled).
- **Refund screen**: the customer sees the refund status (**Refund due** with its due date, **Refunded**, or no refund), the amount, the reason and the transfer proof in the booking detail. The refund is done when the proof is uploaded (no customer confirmation step), and the customer is told. Disagreements are reported to Sernus (see Reports).
- **My Bookings**: Quote requested, Quote sent (attention dot), Booked and On progress sit in **Active**; Deposit due and Finished sit in **Payment due**. Before a quote is sent, the amount reads "Price on quote".

## Category rules

Every provider has exactly one service category, picked in setup and **locked once Sernus approves** the provider (a change request to Sernus comes later). The category decides the words the provider app and the customer see, and a few rules about the work. Sernus admins set these values per category in Categories; a new category starts with the AC values until an admin changes them. A change applies at once to every business in the category; a job already in progress keeps the photo rule it started with, a quote brief keeps the questions as they were asked, and services of a type no longer allowed keep working (no new ones of that type). Sernus can hide a category (new businesses can't pick it and it leaves the Home tiles; businesses in it keep working) and delete a hidden one no business uses. Other always stays, last in the list. Sub-categories (later) inherit everything from their category.

| Rule | AC | Stove | Massage | Event Organizer |
| --- | --- | --- | --- | --- |
| Work word (Indonesian) | job (pekerjaan) | job (pekerjaan) | session (sesi) | event (acara) |
| Menu and actions | My jobs, Start job, Finish job, Job details | Same as AC | My sessions, Start session, Finish session, Session details | My events, Start event, Finish event, Event details |
| Who does the work | Technician | Technician | Therapist | Person in charge |
| Note title | Technician's note | Technician's note | Therapist's note | Person in charge's note |
| Work evidence photos | Required, at least 1 | Required, at least 1 | Off (privacy); the note is optional | Required, at least 1 |
| Extra questions in a quote brief | Number of units | Number of units | None | Guest count |
| Duration preset | Hours | Hours | Hours | Full day |
| Service types allowed | Standard and quote | Standard and quote | Standard and quote (later: standard only) | Standard and quote (later: quote only) |

- The work word replaces "job" everywhere a provider reads it: menu, buttons, statuses, details titles and notifications. Provider-written text (reviews, notes) is never changed. Customers mostly see "booking" and "quote"; the word shows in progress lines ("Session in progress") and the card for the person doing the work ("Your therapist").
- A category can ask **several extra questions** in a quote brief (up to 10), or none. Sernus admins add, change, reorder and remove them per category (Sernus admin → Categories).
- The same for every category: the booking workflow (assign, trip and live location, start, finish), quantity, prices, the admin fee, the 2-hour rule, cancellation, payments and chat.
- Later: restrict service types per category (Event Organizer quote only, Massage standard only); Add service then hides the Service type switch and sets it.
- The designs use AC Teknik Jaya, so they show the AC values (job, technician, photos required).
- **In code** the work is always `job` and the person is an `operator` (the PIC on quote jobs), whatever the category; the category's words are display labels only (decided 2026-12-08).

## My Bookings

| Tab | Holds |
| --- | --- |
| Active | Pending through On progress (and quote states up to On progress) |
| Payment due | Finished bookings and Deposit due quotes, with a red attention dot |
| Past | Completed, Cancelled and Expired, newest first, grouped by month, filtered by All / Completed / Cancelled (Cancelled includes expired or declined quotes) |

- Cards (Dec 2026, option B): date tile, service, provider, time range, price, the status pill and one coloured status line. No type tag and no booking reference on list cards; the type shows in booking detail.
- Past cards offer the next step: **Leave a review** (or the rating given) and **Book again** (opens the booking form with the same service picked), or **Request again** for a quote (new request with the old brief).
- List cards otherwise have no action buttons; tapping opens the booking detail.
- No search in history for now.

## Chat

- **One ongoing thread per customer and provider**, covering questions before booking, the job and anything after. Named after the provider; **never locks**.
- Started with **Ask a question** on the provider profile or from a booking.
- **Members**: the customer plus the provider's Admins and Owner, always. Every team message shows name and role (for example "Siti · Admin"), and the customer sees the same labels.
- **Operator**: joins when the booking becomes Booked, can read the whole thread (including earlier messages), and leaves when the booking is Completed or Cancelled or the job is reassigned. After leaving they can still read up to that point but can't send. Join and leave show as status lines.
- **Content**: text, photos, automatic status updates (for example "Rudi is on the way") and a card per booking. A booking adds its card when made and a line for **every later status change** (owner decided 2026-12-17). The open booking sits in a strip under the header. **No read status**, just message times. **Unread counts are your own** (owner decided 2027-02-14): the chat list shows how many messages others wrote since you last opened a thread, and the Chat tab shows a dot while any thread has some; automatic lines don't count, and nobody else sees what you read. The header names the operator in the chat now ("Rudi Alamsyah (technician) is in this chat"), and list rows start with who wrote last ("Rudi: …", "You: …"). Guests opening the Chat tab are asked to log in, like the Bookings tab.
- **Phone numbers and WhatsApp links** (decided 2026-12-17): the sender is asked "Keep payments and contact in Sernus. Send anyway?" and the message goes as written if they confirm. Nothing is hidden or blocked.
- **Where**: customers have a **Chat** tab (bottom bar: **Home, Providers, Bookings, Chat**) and a Chat link in the desktop header. Providers have Chat in the bottom bar and rail; Operators see only customers whose job is or was theirs.
- **"Your technician" card** (customer booking detail, Booked to Completed): initials (photo later), name, "Technician · <provider>" (the doer title follows the category). No chat button (the booking's Message button opens the same thread), no phone number, vehicle or technician rating; reviews stay with the provider. Before assignment it shows "To be assigned · Assigned before your visit". The provider card under it shows only the provider name and category; the service, date and time are in the booking details.
- Invoice questions go to the provider's Admin in this chat.
- **Live updates** (decided 2026-12-16): booking status changes appear without refreshing for the customer and the provider's Owner and Admins; an operator sees live changes only for their own jobs. A dropped connection catches up on what it missed; logging out ends live updates on that device at once.

## Notifications

- Customers: a **single flat list**, no categories.
- **Provider app**: no Home screen. Notifications open automatically on app start while something needs action, and from the bell at any time (full screen on mobile, a panel on desktop).
  - **Needs action** first, linking to the work. Admin/Owner: bookings to accept, quotes due, payment or deposit proof to confirm, bookings without an operator, days-off requests. Operator: a job starting soon, work photos needed, new jobs assigned. Items stay until the work is done; empty = "All caught up".
  - **Updates** below, grouped by day (messages, job progress, reviews, team changes). Unread highlighted until opened or marked read.
  - **Red dots** on menu items and the bell; a menu dot clears when that tab opens.
- **Shared with the office** (decided 2026-12-25): the Owner's and Admins' Needs action items are one list; when anyone does the work it disappears for all. Each person reads lines on their own. Nobody gets a line about something they did themselves.
- **Bell** = open Needs action + unread Updates (customers: unread). **Menu dots by topic**: provider Bookings (bookings, payments), Jobs (jobs, photos), Quotes, Chat, Team; customer Bookings and Chat. A dot shows when something arrived since the tab was last opened.
- **Chat** shows as one line per conversation, refreshed with each new message. The Owner and Admins get Updates for every job step: on the way, started, finished.
- **Language**: lines are worded in the reader's language each time the list loads.
- **Channel preferences** (bookings and quotes, payments, chat, team, news) switch push off, never the in-app list; Needs action can't be switched off. News starts off until the user opts in.
- **Push** (decided 2026-12-26): every line also pushes, except the Owner's and Admins' updates on job steps, which stay in-app; nothing pushes to a phone whose app is open. **Quiet hours 19:00–06:00** (the business's time): only a new booking for the Owner and Admins goes out; everything else waits until 06:00, and only if it is still unread or still to do. Reminders about open work (a booking still to accept, a payment still to confirm) push the item again rather than adding a line. The customer app asks for the push permission once, right after log in or sign up (decided 2027-02-15); tapping a push opens its booking or chat and marks the line read.
- **Appointment reminder**: 2 hours before a Booked standard booking, the customer gets "Your booking starts soon" and the member on the job "Job starting soon" (none when confirmed less than 2 hours ahead).
- **Admin fee statements** (decided 2026-12-23), to the Owner and Admins: a statement with something due is a Needs action item until a proof is sent (pushed again by each reminder); a Waived one is an update line; overdue, bookings paused and paid are update lines; a rejected proof is a new Needs action item.
- Lines are kept **90 days**; open Needs action stays until done.
- Icons and tones: see `design.md` → Notification icons.

## Reviews

- One review per booking, only after payment: stars + optional comment (up to 1,000 characters), within **30 days** of the booking completing. The author shows as first name and last initial ("Tara W."). A provider's rating (average to one decimal and the count) shows **from the first review**.
- At Completed the customer gets a **Leave a review** line in notifications (no push). Past cards show Leave a review until the 30 days end, or the stars given.
- "See all reviews": rating breakdown, star filters (All, 5, 4, 3 and below), Newest first. "See all photos": gallery grid and full-screen viewer.
- Providers (the **Owner or an Admin**; Operators only read) can post **one public reply** per review (edit or delete within 1 day of writing it; after a delete a new reply can be written; the customer is told of a reply) and **flag** a review (rude or threatening, not about a real booking, shares personal details, other; optional note). A flagged review stays visible until Sernus decides: hide it (it no longer counts toward the rating, and the customer can no longer edit or delete it), keep it, or ask the customer, who is told the flag's reason (never the business's note) and can then edit or delete the review for 7 days, even past their usual day, before Sernus hides or keeps it. Sernus can show a hidden review again. Each decision can carry a short note for the customer and one for the business, shown on the review (a notification only says Sernus left a note). The customer sees nothing while it waits. Both sides are told the outcome. Once Sernus keeps a review it can be flagged again only after the customer edits it.

## Reports and help

- **Report a problem**: customers from a booking or quote (no-show, refund disagreement, poor work, payment problem, other), from a chat (rude messages, asked to pay outside Sernus, spam, other), from a provider profile (fake business, wrong information, other) or from Help. Providers from a job (customer not there, customer didn't pay, rude customer, wrong invoice, other). Text plus up to 5 photos.
- Each report gets a reference (`RPT-YYMM-NNNN`), a status (**Report sent → Sernus is reviewing → Waiting → Resolved**) and a reply from Sernus within 1 working day. Customers find them under Help → My reports; staff under Reports (a member's own; the Owner and Admins see the team's).
- **Limits** (decided 2026-12-22): one open report per person per booking, chat or provider; up to 3 open from Help. A booking can be reported while ongoing and up to 30 days after Completed or Cancelled. Payment problem opens 3 h after a payment waits; Customer didn't pay 5 h after the invoice is due. Wrong invoice: the Owner or an Admin, on a sent invoice with no payment.
- **Who sees what**: the reporter has their own thread with Sernus. The other side (the business for a customer's report, the customer for a business's) sees the report only once Sernus asks them to act, on their own thread; neither side sees the other's thread, and the person who reported a chat or a profile is never named.
- **Reports nobody types**: cash "Not received" opens a case for Sernus (the customer is in it from the start); "Technician didn't come" opens the customer's no-show report.
- **Refund requested**: Sernus asks the business to refund an amount by a date (up to 30 days ahead). The Owner and Admins see it in Needs action, reminded the day before and on the day, and upload the transfer proof. With no proof by the end of the date it goes back to Sernus, which refunds the customer itself; the amount goes onto the business's next admin fee statement.
- **Payment cases** (cash not received, customer didn't pay, payment problem): Sernus can ask the customer to pay by transfer or QRIS instead (cash is turned off for that invoice), mark the payment received (the booking completes), or close it with no change.
- **Wrong invoice**: Sernus reopens it once, before any payment: back to a draft for the team to fix and send again; the customer is told.
- **Resolved**: Sernus closes the report with a note. The reporter is always told; the other side only if they were asked to act.
- **Help** topics are expandable Q&A pages ending with Report a problem. **Terms and privacy** has Terms of use and Privacy policy tabs.

## Operator job history and empty states

- **My jobs**: Today, Upcoming and Done, the member's own jobs. Today holds jobs On the way or On progress and Booked jobs on the business's today (by its time zone); Upcoming the later Booked ones. Upcoming and Done are grouped by day; Done shows 30 days, newest first, and how each job ended: waiting for payment (Finished; decided 2026-12-15), paid in cash, paid by transfer (both with billing), cancelled by the customer, cancelled by the provider, auto-cancelled.

## Provider booking inbox (decided 2026-12-15)

| Tab | Holds |
| --- | --- |
| New | Pending bookings, and Booked bookings with a reschedule request waiting (tagged "Reschedule requested"): both need an answer |
| Scheduled | The other Booked bookings |
| Active | On the way and On progress |
| Payment | Finished bookings (and Deposit due quotes) |
| Past | Completed, Cancelled and Expired, newest first |

- A booking sits in one tab at a time. The others are soonest first; lists load a page at a time.
- The booking detail shows each step with its time and who did it, why a booking was cancelled, and the admin fee as it was at Submit.
- Empty provider lists explain what will appear; an empty Today shows the operator's next job.

## Edge cases and recovery (decided 2026-12-07)

These close the 24 gaps listed in `docs/use-cases.md`.

**Payments that get stuck**
- **Provider doesn't confirm a payment**: after the customer uploads proof or taps "I paid in cash", the provider is reminded at **1h and 2h**. After **3h** the customer gets **Report a payment problem** (opens a report to Sernus).
- **Customer doesn't pay**: once the invoice is sent (Send invoice, decided 2026-12-22), the customer is reminded at **1h, 2h and 3h**. After **5h** the provider gets **Customer didn't pay** (opens a report). The booking stays Finished until Sernus resolves it.
- A **rejected payment starts a fresh round**: reminders and Customer didn't pay count again from the rejection. While a payment waits, the customer isn't reminded (decided 2026-12-24).
- Provider reminders go to **whoever can confirm**: the Owner and Admins for a transfer or QRIS proof, the operator who did the job for cash.
- When a booking reaches Completed, its **admin fee entry** is written with the confirmation (Rp 0 while waived).

**No-shows and lateness**
- **Customer not there**: after waiting **30 minutes** at the address, the technician taps **Customer not there** and adds a photo → Cancelled (no-show). The technician counts as arrived from their first precise location within 100 m of the pin (as the server receives it), and the 30 minutes never end before 30 minutes after the start time. The photo must be taken after arriving. The customer sees the photo with the cancellation and can dispute it through Report a problem.
- **Technician didn't come**: if the booking isn't On the way **1 hour** after the start time, the customer taps **Technician didn't come** → Cancelled and a report goes to Sernus. Standard bookings only; for a quote job the customer uses Report a problem.
- No charge happens in the app either way; disputes go through reports.
- **Running late**: when On the way passes its ETA by **30 minutes**, the customer sees a "Running late" banner with Chat, and Admins/Owner get a Needs action item. The ETA is the one given when the trip started, and never earlier than the start time, so leaving early doesn't count as late. A technician who has arrived (within 100 m of the pin) and is waiting for the customer is never running late.
- **Location off**: On the way can't start without location permission and GPS; the app explains and opens settings. If location drops mid-trip, the customer sees "Location unavailable" with the last known point.

**Booking, reschedule and cancel**
- **Same slot booked twice**: the server checks the slot at Submit and takes it in the same step, so two customers can never both get the last free person; the customer who lost sees "This time was just taken", keeps the form and picks another time.
- A **reschedule request** still waiting **1 hour before the current start expires**; the original time stays and both sides are told. Requests can only be made until 2 hours before.
- **Accepting a reschedule** requires picking an operator free at the new time (the picker shows who is free then); if nobody is free, only Decline is possible. Picking someone other than the current operator hands the job over to them.
- A **reschedule request closes** with the booking if it is cancelled, and expires if the job starts first.
- **Cancelled by provider**: when an Admin or Owner cancels a Booked booking with a reason, the customer sees a Cancelled by provider screen with the reason, Find another provider and Book again.
- **Two staff act at once**: the second sees "This booking was just updated by <name>" and the screen refreshes.
- **Quote request** (decided 2026-12-18): a start date plus 1–14 days in a row on the provider's calendar, more than 6 hours away and at most 180 days ahead (and no sooner than a named service's minimum notice); an optional budget (a minimum, a maximum or both); notes; the category's questions; up to 5 reference files (photos or PDFs). The customer can withdraw it with a reason until they accept a quote. It counts as the one ongoing service with that provider and holds no time in the provider's calendar until Booked.
- **Service by Quote**: the whole brief is editable while Quote requested (new dates restart the auto-cancel and reminder; the provider is told; after that, chat and a new revision); accepting an older revision is refused with "A newer quote is available"; an Admin or Owner can change the **PIC at any time**, mid-job included (customer told).

**Reviews**
- The customer can edit or delete a review within **1 day** of posting; it shows "Edited" and the provider's reply stays (the Owner and Admins are told, to check the reply still fits). A deleted review (with its reply) can be written again while the 30 days last.

**Providers**
- **Overdue admin fee statement**: a warning banner from the day after the due date (the 16th, 00:00 WIB); **7 days** after the due date (the 22nd), bookings pause (hidden from search and suggestions, the profile shows it isn't taking bookings, no new bookings or quote requests; confirmed bookings continue) with an orange "Bookings paused: statement overdue" banner until paid. A proof sent lifts the pause while Sernus checks it; a rejected proof past the due date brings it back at once. **Only the first proof counts** (decided 2026-12-23, after a security review): once Sernus has rejected a proof, a new one neither lifts the pause nor holds it off on the 22nd; only being marked paid does.
- **Payment account changed after approval**: the new account must be in the Owner's or business name and Sernus re-reviews it; the old main account stays main until approved. A new bank account or QRIS added once live shows as **Pending review** and customers never see it until Sernus approves it. A new QRIS replaces the old one at once, so there's no QRIS until it's approved (not allowed when the old QRIS is the only approved method). Sernus approves, or rejects with a reason (name doesn't match, details wrong, QRIS unreadable, other) and an optional note; a rejected method is removed and Payment methods shows **Recently rejected** (reason and note) for 30 days. The Owner and Admins are told either way.
- **Pausing or deleting a service**: Pending bookings, quote requests and reschedule requests for it must be answered first (the refusal lists them); a service can't be deleted while any job uses it (pause is offered).
- **Notifications off**: permission asked in onboarding; a banner stays in the provider app while off. No WhatsApp fallback (WhatsApp is for login codes only).
- **Closing or handing over a business**: support-only. Sernus closes it after open bookings finish, or transfers ownership to another Admin after an ID check.
- **Abusive customers**: report only; Sernus can warn or ban a customer. Providers can't block. A warning or ban names a reason (abusive behaviour, missed bookings, paying outside Sernus, other) with an optional note the customer reads in the app; they get a notification either way. A banned customer can still log in and read, but can't book, request or accept a quote, send a deposit proof or chat. Booked work goes ahead; their Pending bookings and open quote requests are cancelled and the business sees "Booking cancelled by Sernus". Sernus can lift a ban.
- **Staff deleting their account**: they must be removed from the team first (jobs reassigned), then delete in Profile with their password.

**Accounts and connectivity**
- **Recycled phone number**: the new owner contacts support; Sernus emails the old holder and releases the number after 7 days with no reply.
- **Lost connection**: forms, payment proofs, evidence photos and status changes are saved on the device and sent automatically when back online ("Waiting for connection"). They stay encrypted on the phone for up to 7 days. Signing out with unsent changes warns first ("N changes not sent yet will be lost") and discards them once confirmed; if Sernus ends the session (password changed, signed out elsewhere), they are discarded so the next person on the phone never sends them (decided 2026-12-24). Nothing already loaded is kept for reading offline.

## Sernus admin (desktop web only)

Run by one **Super admin** for now; more roles later. It covers what needs a neutral party.

- **Log in**: email + password (12+ characters), forgot password by email link, same lockout (5 tries → 15 minutes) and 30-day sessions; every log in, failed log in and password reset is recorded. Admin accounts can't sign up: Zahid creates them with a command on the server. No two-factor yet (to decide before launch).
- **Providers**: review submissions (approve, ask for changes, reject); **suspend** a live provider with a reason of up to 500 characters (hidden from customers and no new bookings, but confirmed bookings continue); reinstate (no reason). Both are in the admin log. At suspension, **Pending bookings and open quote requests are cancelled** and each customer is told the business can't take it right now; a Deposit due booking whose proof is already sent is kept for the business to confirm or reject (rejecting it then cancels the booking, and no new deposit proof is taken while suspended). While suspended the business can't confirm bookings, send quotes or have quotes accepted (it can still decline). The Owner and Admins get a notification and push with the reason on suspend, and one on reinstate. A suspended provider's Owner and Admins see a red banner on Bookings with the reason and "Contact Sernus support"; Operators see a shorter banner on My jobs (no reason). Suspension doesn't lock the team out: every member still signs in and sees the business's data. Only providers can be suspended.
- **Reports and disputes**: mediate, ask the provider to act (for a refund: amount and pay-by date), close with no change, or suspend. If the provider misses the deadline, **Sernus refunds the customer itself and adds the amount to the provider's next statement**.
- **Admin fees**: statements (see above).
- **Accounts**: find customers and staff by phone, email or name; change an email after checking who's asking (for staff, with their Owner or an ID document; an Owner, or staff with no team, needs an ID document); resend confirmation or password reset links; unlock log in; delete accounts (same blockers as deleting it yourself: an ongoing service, still in a team); warn or ban a customer, and lift a ban. Every action records how Sernus checked who was asking. A changed email applies at once and must be confirmed; the old confirmed address is told. A customer's page shows masked contact details, bookings and reports.
- **Reviews**: flagged queue (waiting oldest first, decided newest first) and decisions: hide, keep, ask the customer (7 days to edit or delete), show a hidden one again; optional note for each side; each in the admin log.
- **Categories and areas**: Sernus keeps both lists. "Other" suggestions show under Other until Sernus adds (creates the category, then moves the business there), merges (moves it into an existing category) or declines them with a reason (an existing category fits, not a service Sernus lists, unclear, other); the Owner and Admins are told. Sernus can rename and reorder areas, and set a coming-soon city live once its boundary is loaded (new cities are added by Sernus's developers with their boundary). An area can be hidden: providers can't newly pick it and customers can't filter by it, but businesses already serving it keep it and their bookings carry on; showing it again undoes this.
- **Privacy and accountability**: phones and emails are masked until the admin chooses to show them: one field at a time (the phone, or the email with any email waiting to be confirmed), each with a reason (support request, report or dispute, legal request, other) and logged; the account holder isn't told. Chats are visible only when part of a report (reading one is logged). **Every admin action is recorded in an admin log** (who, what, when).
- Sidebar: Overview, Providers, Reports, Reviews, Commission, Accounts, Categories.
