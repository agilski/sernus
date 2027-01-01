# Sernus use cases

Every flow covered by the app design, with its positive, negative and edge cases, followed by the gaps found on 2026-11-30, how each was decided and where it is designed. Use it to plan build slices and as the source for acceptance tests.

Synced 2026-12-08 from the Use cases tab of [Sernus: Business & Workflow](https://claude.ai/artifact/UPcxcpVgR65Yg9vnpxTv2N). Rules are in `docs/product.md`; frames are listed in the [Figma Organisation Guide](https://claude.ai/artifact/TNL88J6HvQdegsPrTGVRbe).

**Type**: Positive = happy path · Negative = refused, failed or rejected · Edge = unusual but valid. **Design**: the Figma page that holds the frames (C = customer, P = provider, S = Sernus admin). **Rule only** = the rule is decided but no frame is listed for it. Each ID (for example `BK-03`) can be used as a test name.

Coverage was checked against the Figma guide's page lists, not frame by frame, so a few "Rule only" cases may already have a frame.

## 1. Customer account (C08)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| CA-01 | Browse without an account | Positive | Home, providers and profiles open; no log in asked | C01, C02 |
| CA-02 | Book now, Request a quote, Ask a question, Chat or heart while logged out | Edge | Log in gate with Log in and Create account | C08 Log in gate |
| CA-03 | Sign up with name, phone, email, password ≥ 8, terms agreed | Positive | Code sent by WhatsApp; account created after verify | C08 |
| CA-04 | WhatsApp can't deliver, or customer taps Send by SMS | Edge | Code sent by SMS | C08 Verify phone – Sent by SMS |
| CA-05 | Wrong verification code | Negative | Error; can retry | C08 – Wrong code |
| CA-06 | Code older than 10 minutes | Negative | Code expired; resend | C08 – Code expired |
| CA-07 | 5 wrong codes | Negative | Paused 15 minutes | C08 – Too many attempts |
| CA-08 | Sign up with a phone already registered as a customer | Negative | Refused; offer log in or forgot password | Rule only |
| CA-09 | Log in with phone and password | Positive | Logged in | C08 Log in |
| CA-10 | 5 wrong passwords | Negative | Log in paused 15 minutes | Rule only |
| CA-11 | Forgot password | Positive | Email link (30 min, opens the app on Android) → new password → this device logged in, every other one logged out | C08 Forgot password |
| CA-12 | Reset link expired or already used | Negative | Ask for a new link | Rule only |
| CA-13 | Customer can't reach their email | Edge | Contact support: Sernus changes the email after a check (see SA-09); it applies at once, unconfirmed, a link goes to it and the old confirmed address is told | S01 Account support |
| CA-14 | Email not confirmed yet | Edge | Nothing blocked; Profile shows a reminder and resend | C08 Email not confirmed |
| CA-15 | Change phone number | Positive | Code sent to the new number | C08 Account details |
| CA-16 | Manage saved addresses and default address | Positive | Pin placed on the map (starts at the phone's location), optional note for the provider; default prefilled in the booking form | C08 Saved addresses |
| CA-16a | Edit a saved address | Positive | Form filled in; Save changes keeps the edits; ticking Set as default moves the default here | C08 Edit address – Not default |
| CA-16b | Edit the default address | Edge | Set as default is ticked and locked: "To change it, set another address as default." | C08 Edit address |
| CA-16c | Delete the default address | Edge | "{next} becomes your default address, as it’s the newest one left."; after Delete the newest other address is the default | C08 Delete address |
| CA-16d | 10 addresses saved | Negative | Add address greyed with "You can save up to 10 addresses. Delete one to add another." | C08 List – 10 saved |
| CA-16e | Location not allowed on Add address | Edge | Map starts in Bekasi with the Location off line; Turn on location asks again, or opens the phone's settings | C08 Add address – Location off |
| CA-17 | Save and unsave a provider | Positive | Listed under Saved providers | C08 Saved providers |
| CA-17a | Remove several saved providers | Positive | Select, pick them, Remove N providers, confirm: they leave the list (save again from the profile) | C08 Saved providers Select, Remove – Confirm |
| CA-17b | No saved providers | Edge | "No saved providers yet" with Browse providers | C08 Saved providers Empty |
| CA-18 | Delete account with password | Positive | Account deleted; bookings stay with providers | C08 |
| CA-19 | Delete account during an ongoing service | Negative | Blocked with an explanation | C08 |
| CA-19a | A banned customer deletes their account or changes their phone | Negative | Blocked (`ACCOUNT_DELETION_BLOCKED`, reason `banned`; phone: `CUSTOMER_BANNED`): ask Sernus support, which can still delete it; a ban landing during either wins | C08 |
| CA-20 | Log out | Positive | Back to logged-out Home | C08 |
| CA-21 | Change email with the password | Positive | Link to the new email; the confirmed email stays in use until it's opened | C08 Account details |
| CA-22 | Change password, or change phone, with the password | Positive | Saved; every other device logged out | C08 Account details |
| CA-23 | Wrong password on an account change or delete | Negative | Refused with tries left; 5 in a row pause log in 15 minutes | Rule only |
| CA-24 | 11th saved address | Negative | Refused: up to 10 | Rule only |

## 2. Discovery and provider profile (C01, C02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| DS-01 | Choose location Bekasi | Positive | Results for Bekasi | C01 Choose location |
| DS-02 | Pick a Coming soon city (Jakarta, Bogor, Depok, Tangerang) | Negative | Not selectable; shown as Coming soon | C01 |
| DS-03 | Browse a category, search, filter results | Positive | Matching live providers only | C02 |
| DS-04 | Search or filter with no results | Edge | Empty results state | Rule only |
| DS-04a | Sort by Highest rating or Lowest price, or filter by distance | Positive | Sorted inside the availability groups; Distance keeps providers within that many km of the picked address (no address: no effect); the sheet says how many match | C02 Filter sheet |
| DS-05 | Open a provider profile, pick a standard service | Positive | Book Now shown | C02 |
| DS-06 | Pick a quote service | Positive | Request a Quote shown; price "on quote" | C02 |
| DS-07 | Customer already has an ongoing service with this provider | Edge | "You have an ongoing service"; View booking / View quote and Chat replace the buttons | C02 Ongoing service |
| DS-08 | Open a provider that isn't live (draft, in review, suspended) by direct link | Negative | Hidden (not found) | Rule only |
| DS-09 | Paused service | Edge | Hidden from profile and search | Rule only |
| DS-10 | See all reviews, filter by stars | Positive | Rating breakdown, filters, provider replies | C02 Provider Reviews |
| DS-11 | See all photos | Positive | Gallery grid and photo viewer | C02 Provider Gallery |
| DS-12 | Browse with no date picked | Positive | Cards show "Available today", "Tomorrow", "Next: Mon 23 Nov" or "Full this week" (next 7 days); quote-only shows "Quote only" | C02 |
| DS-13 | Pick a date (and a time of day) | Positive | The phone's date picker offers today and the next 29 days; sort switches to Earliest available; cards show "1 slot left" (one free), "2 slots" / "3 slots", or "From 10:30" (four or more) for that day; the date shows as a removable chip | C02 |
| DS-14 | A provider has no free slot in the window | Edge | Still listed, at the bottom and greyed out; quote-only providers come before it | Rule only |
| DS-15 | Profile during opening hours | Positive | "Open now · 08:00 - 17:00 today · Next free slot 13:00"; no Open now on a day it doesn't open | C02 |
| DS-16 | Open a new provider's profile (no photos, no reviews, no links) | Edge | Gallery and Reviews cards left out; "No reviews yet" instead of the stars; empty About rows left out | Rule only |
| DS-17 | Open Provider details | Positive | Team size in the category's word ("6 technicians"), Member since (month of approval), "ID and phone verified" | C02 Details expanded |
| DS-18 | Tap the opening line | Positive | Opening hours sheet: Monday to Sunday with hours, closed dates and their reason, Day off, today highlighted, the week's free slots | C02 Weekly schedule |
| DS-19 | A provider that only offers quote services | Edge | Footer offers Request a quote instead of Book now | Rule only |
| DS-20 | Open Home logged in with a booking on the way | Positive | "Good morning, Tara" (by the phone's clock), bell with unread dot, Your active booking with service, provider · day · time and On the way; two featured providers; How it works | C01 Home Logged in |
| DS-21 | Open Home as a guest | Positive | "Welcome", Log in instead of bell and avatar, no active booking; categories, featured providers and How it works | C01 Home Logged out |
| DS-22 | Tap a Home category tile | Positive | Providers opens with only that category (search text and other filters cleared) | C01 |
| DS-23 | No booking from Pending to On progress, and none to pay | Edge | Your active booking is left out | Rule only |
| DS-24 | Open Home with a Finished booking not paid yet, or a quote's deposit due | Positive | Your active booking shows it as Payment due (or Deposit due) until the provider confirms the payment; it opens the booking | Rule only |
| DS-25 | A booking to pay and another one active (e.g. On the way) | Edge | Only the booking to pay shows on Home; the active one is in Bookings | Rule only |

## 3. Standard booking (C03)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| BK-01 | Fill form: slot, address, optional notes and one photo | Positive | Summary, then Submit Booking | C03 Booking |
| BK-02 | Required field missing | Negative | Inline errors | C03 Booking |
| BK-03 | Address typed manually | Positive | Accepted | C03 Input / Address Manual |
| BK-04 | Address shared by map search or current location | Positive | Pin and address filled | C03 Input / Address Share |
| BK-05 | Address invalid or location permission denied | Negative | Address error state | C03 Address – Error |
| BK-06 | Photo uploading, uploaded, failed | Edge | Uploading / Filled / Error states | C03 Input / Photo |
| BK-07 | Submit | Positive | Booking `SRN-YYMM-NNNN` in Pending; confirmation screen | C03 |
| BK-08 | Mobile summary sheet vs desktop summary card | Positive | Sheet then Submit on mobile; direct submit on desktop | C03 |
| BK-09 | Booking form never shows the admin fee line | Positive | Total without a fee line | C03 |
| BK-10 | Customer tries a closed date or outside working hours | Negative | Date or slot not selectable | Rule only |
| BK-11 | Customer tries an hour with no free operator | Negative | Slot not offered | Rule only |
| BK-12 | Pick 2 units of a service with quantity on | Positive | Price and hours multiply (2 × AC cleaning = Rp 300.000, 2 hours); the summary shows Quantity 2 | C03 Booking / Form – 2 units |
| BK-13 | Go below 1 or above the provider's maximum | Negative | Minus is disabled at 1; plus stops at the maximum (10 in the sample) | C03 Booking / Form |
| BK-14 | Book a service with quantity off | Positive | No stepper; the booking is for 1 unit | Rule only (P05 Edit – Quantity off) |
| BK-17 | Customer looks for a slot less than 2 hours away | Negative | Not offered (the first slot today is at least 2 hours from now) | Rule only |
| BK-18 | Customer looks more than 30 days ahead | Negative | No slots past today + 29 days | Rule only |
| BK-20 | The only operator has a job 10:00–11:00 | Edge | 09:00 and 11:00 aren't offered (no travel time); 08:00 and 12:00 are | Rule only |
| BK-21 | Two customers submit the last free hour at the same moment | Edge | One booking takes it; the other sees "This time was just taken" and keeps the form | Rule only |
| BK-22 | A pending booking (not yet confirmed) holds 10:00–12:00 and only one person takes jobs | Edge | 09:00, 10:00, 11:00 and 12:00 aren't offered (its span and travel time), 08:00 and 13:00 are; declined, cancelled or auto-cancelled gives them back | Rule only |
| BK-24 | The address (saved, or typed with its pin) is outside every city the provider serves | Negative | Refused, "This provider doesn't serve this address" (`OUT_OF_AREA`); nothing is held | Rule only |
| BK-25 | The service was paused or deleted, or the provider is no longer live (suspended), while the form was open | Negative | Refused (`SERVICE_UNAVAILABLE`, or not found); bookings already made go ahead | Rule only |
| BK-26 | The photo isn't the customer's own uploaded booking photo, or is already used | Negative | Refused (`PHOTO_INVALID`); nothing is held | Rule only |
| BK-27 | Book a full-day service | Positive | The customer picks a day; the booking runs from that day's opening to its closing | Rule only |
| BK-28 | A typed address with "Save this address for next time" when the customer already has the most saved addresses | Edge | The booking goes through; the address isn't saved (`addressSaved: false`) and the app says so | Rule only |
| BK-29 | The customer submits twice at once from two devices for two times at the same provider | Edge | One booking is made; the other is refused with the existing booking's id (one ongoing service, enforced by the database) | Rule only |
| BK-23 | A 3-hour booking (3 × 1 hour) when the only operator has a job at 14:00 | Edge | Only starts whose whole 3 hours plus travel time fit are offered (08:00, 09:00, 10:00, and 16:00 running past closing per BK-15) | Rule only |
| BK-19 | The only members who take jobs are off or busy (or nobody takes jobs: Admins with the switch off) | Edge | No slots that day; the day still shows its hours | Rule only |
| BK-15 | Longer booking at a late start time (2 hours at 17:30) | Edge | Start times are not limited; if it won't fit the team's day, the Admin can decline it | Rule only |
| BK-16 | Quantity after booking | Positive | The service reads "1 × AC cleaning" on the confirmation, booking detail, invoice and the provider's booking and job screens | C03 Confirmation, P01, P02, P04 |
| BK-30 | Add a second service (AC cleaning × 2, 1 hour each, and AC freon refill × 1, 2 hours) | Positive | One visit of 4 hours from the start, total Rp 550.000; the booking, its details and the invoice draft list one line per service; only starts someone can cover for all 4 hours are offered | C03 Booking / Form – 2 services |
| BK-31 | A sixth service, or the same service twice | Negative | Refused (at most 5, each once with its quantity) | Rule only |
| BK-32 | One of the services was paused or deleted, or belongs to another provider, while the form was open | Negative | Refused (`SERVICE_UNAVAILABLE` naming that service, or not found); nothing is held | Rule only |
| BK-33 | A full-day service with a service by the hour | Negative | Refused (`SERVICE_UNAVAILABLE`): full-day services share one day and don't mix with hourly ones | Rule only |
| BK-34 | A service of a booking still going is paused or deleted, whichever line it is | Negative | Delete refused (`SERVICE_IN_USE`); pause refused while that booking waits for an answer | Rule only |

## 4. Standard booking lifecycle (C03 Booking Detail, P01, P02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| LC-01 | Provider confirms before the deadline (1h before the start) and assigns an operator | Positive | Booked with that operator, in one step; customer notified | P01, C03 2 Booked |
| LC-01a | Provider tries to confirm with someone who isn't free then, doesn't take jobs, or whose pinning would leave another waiting booking with nobody | Negative | Refused (`MEMBER_UNAVAILABLE` with why, `NOT_JOB_TAKER`, `BOOKINGS_NEED_MEMBER`); the booking stays Pending. No confirm without an operator: if nobody is free, decline | Rule only |
| LC-02 | Not confirmed by 1 hour before the start | Negative | Auto-cancelled, no charge; customer told; the slot reopens | C03 7 Cancelled |
| LC-02a | Booked for 2 hours from now (the earliest) | Edge | No reminder; the provider has 1 hour to confirm before it auto-cancels | Rule only |
| LC-02b | Booked days ahead and still Pending | Positive | Provider gets the "Pending near deadline" push every 2 hours before the start (… 6h, 4h, 2h); it auto-cancels 1 hour before the start if still unconfirmed | Rule only |
| LC-02c | Confirmed between two reminders | Positive | The remaining reminders are skipped | Rule only |
| LC-03 | Provider declines with a reason | Negative | Cancelled; customer sees the reason | P01 Decline reason |
| LC-03a | Provider tries to confirm from 1 hour before the start | Negative | Refused ("past its time to confirm"); Decline still works, otherwise it auto-cancels | Rule only |
| LC-03b | Two admins answer the same Pending booking at once (one confirms, one declines), or one answers from an old screen | Edge | The first answer wins; the other sees "This booking was just updated by Rina" and reloads | Rule only |
| LC-03c | Admin pauses a service that has a Pending booking | Negative | Refused; the app lists the waiting bookings to confirm or decline first; once answered, the pause goes through and confirmed bookings go ahead | Rule only |
| LC-04 | Assign picker greys out busy operators with the reason | Edge | Overlap, < 1h travel, all-day job, on leave | P01 Assign operator |
| LC-04b | Assign picker: an operator free at that time but with other jobs that day | Edge | Pickable, with the busy warning ("2 other jobs today") | P01 Assign operator |
| LC-04c | Admin reassigns a Booked job to another operator | Positive | The job moves; it shows as job unassigned and job assigned in the two members' activity; the picker marks who has it now. Choosing whoever has it is refused (`SAME_OPERATOR`) | P01 Assign operator |
| LC-04d | Two admins reassign the same job at once | Edge | The job ends with one of them; never two operators | Rule only |
| LC-04e | Admin tries to reassign once the operator is On the way (or later), or a booking still Pending | Negative | Refused (`JOB_STARTED`; Pending: confirm it with an operator instead) | Rule only |
| LC-05 | Owner assigns themselves | Positive | Job appears in Owner's My jobs | P04 Assign myself |
| LC-06 | Booked within 2h of the appointment | Edge | Reschedule and cancel locked | C03 2b Booked within 2h |
| LC-07 | Operator starts the trip | Positive | On the way; live map, distance, ETA | P02, C03 3 On the way |
| LC-07a | Operator taps On the way more than 2 hours before the start | Negative | Refused (`TRIP_TOO_EARLY`, with the time it opens) | Rule only |
| LC-07b | Someone not assigned to the job (another operator, the Owner, an Admin) starts the trip, or no first location point is sent | Negative | Refused (403; no point: 400, a point not from the last few minutes `INVALID_POINT`); the booking stays Booked | P02 Job Detail / 2b Booked – Location required |
| LC-07c | The app resends points after a dropped connection, or a late batch arrives | Edge | Each point stored once; the marker never moves back | Rule only |
| LC-07d | The booking leaves On the way | Positive | The app is told to stop; further points refused (`TRACKING_ENDED`); the trip keeps its distance | Rule only |
| LC-07e | No location point for 2 minutes | Edge | The customer sees "Location unavailable" with the last point; the gap is logged and alerted | C03 Booking Detail / 3c On the way – Location unavailable |
| LC-07f | The tracking token runs out during a long trip | Edge | The app gets a new one while On the way; nobody else can | Rule only |
| LC-08 | Operator starts the job | Positive | On progress; reschedule and cancel stay locked; the trip ends and further points are refused; "Job started" in the operator's activity log | P02, C03 4 |
| LC-08a | Someone other than the assigned member starts the job, or the booking isn't On the way | Negative | Refused (403; `INVALID_TRANSITION`); a stale screen gets 409 | Rule only |
| LC-08b | Operator adds evidence photos and a note while On progress | Positive | The team sees them; the customer only from Finished; a removed photo's file is deleted | P02 |
| LC-08c | Evidence by someone else, an 11th photo, or a photo that isn't the operator's own work photo | Negative | Refused (403, `TOO_MANY_PHOTOS`, `INVALID_PHOTO`); before On progress or from Finished `EVIDENCE_LOCKED` | P02 |
| LC-08d | A Massage session's evidence | Edge | No photos (`PHOTOS_OFF`); the note only | P02 |
| LC-09 | Operator tries to finish without a photo | Negative | Finish disabled until ≥ 1 evidence photo (`EVIDENCE_REQUIRED`; nothing issued, still On progress) | P02 |
| LC-10 | Operator adds evidence and finishes; provider issues invoice | Positive | Finished with a draft invoice the customer can't see (the booked service, Subtotal, the admin fee row, Total); the Owner or an Admin sends it (revision 1) and the customer sees "Payment due"; evidence locks; `finished` in the activity log | P02, P01, C03 5 |
| LC-10a | The Owner or an Admin finishes with their own lines; an operator sends lines; another operator finishes | Edge | The manager's lines are the invoice; the operator's lines and the other operator are refused (403) | P01, P02 |
| LC-10b | A Massage session finishes | Edge | No photo needed (photos off) | P02 |
| LC-11 | Provider edits the invoice, then submits it | Edge | The draft changes in place as often as needed (the customer sees nothing); Submit (after confirming the total) sends it, and from then on nobody can edit it (`INVOICE_LOCKED`). Only the Owner or an Admin; an older version is 409 | P01 5, C03 5 |
| LC-12 | Payment confirmed | Positive | Completed; review unlocked | C03 6 Completed |
| LC-13 | Customer views the timeline | Positive | Expands inline with times | C03 Timeline open |
| LC-14 | Operator waits 30 minutes at the address and taps Customer not there with a photo | Positive | Cancelled (no-show); the trip ends; the customer sees why; My jobs Done shows Customer not there; both sides see the photo with the cancellation | P02 Job Detail / 3b On the way |
| LC-14a | Customer not there before arriving (or with only a vague or back-dated point), before the wait is over, with a photo taken before arriving or not the operator's own, or by someone else | Negative | Refused (`NOT_ARRIVED`, `NO_SHOW_TOO_EARLY` with when it opens, `INVALID_PHOTO`, 403) | P02 |
| LC-15 | Nobody is On the way 1 hour after the start; the customer taps Technician didn't come | Positive | Cancelled; the slot reopens; a report for Sernus (13.1) | C03 Booking Detail |
| LC-15a | Technician didn't come before 1 hour, once On the way, for a quote, or by someone else | Negative | Refused (`NO_SHOW_TOO_EARLY`, `INVALID_TRANSITION`, 404) | Rule only |
| LC-16 | Still On the way 30 minutes past the first ETA (or the start, if later) | Edge | The customer sees Running late (once flagged, an event for the provider's Needs action item) | C03 Booking Detail / 3b On the way – Running late |
| LC-16a | The technician arrived and waits at the address past the late time | Edge | Not running late (Customer not there applies instead) | Rule only |

## 5. Reschedule and cancel (C03 Booking Actions, P01)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| RC-01 | Change the time while Pending | Positive | Requested time simply changes, with its slot; auto-cancel and reminders follow the new start. A time nobody is free is "This time was just taken" (`SLOT_TAKEN`); the same time is `SAME_TIME` | C03 Reschedule |
| RC-02 | Request a reschedule while Booked (> 2h ahead) | Positive | Stays Booked at the original time; "Reschedule requested". The asked time must be free then (anyone who takes jobs; nothing held) | C03 2d, P01 2c |
| RC-02a | A second request while one waits | Negative | Refused (`RESCHEDULE_PENDING`); withdraw first | C03 2d |
| RC-02b | Customer withdraws the waiting request | Positive | Original time stays; they can ask again while more than 2h before the start | C03 2d |
| RC-03 | Provider accepts the new time (until 1 hour before the current start) | Positive | Time updated with an operator free then (picker at the asked time); another operator takes the job over. Nobody free: only Decline (GAP-07) | P01 |
| RC-04 | Provider declines | Negative | Reason required; original time kept; customer told and sees the reason | C03 2c Reschedule declined, P01 Decline sheet |
| RC-05 | Provider doesn't answer by 1 hour before the current start | Negative | Request expires; original time kept; both sides told | C03 2f Booked – Reschedule expired |
| RC-05a | Provider tries to accept less than 1 hour before the current start | Negative | Refused; the request has expired | P01 |
| RC-06 | Reschedule or cancel within 2h, or from On the way | Negative | Actions locked. A waiting request closes when the booking is cancelled and expires if the job starts | C03 2b |
| RC-07 | Customer cancels with a reason | Positive | Cancelled; provider sees who, when, why (the picked reason and any note); slot reopens; operator's job ends and they're told; the customer can book this provider again | C03, P01 7 Cancelled – By customer |
| RC-08 | Customer cancels without picking a reason | Negative | Can't submit (the reason is one of Changed my plans, Found another provider, Booked wrong details, Other) | C03 |
| RC-09 | Provider cancels a Booked booking with a reason | Edge | Cancelled by provider; customer sees the reason. A Pending booking is declined instead (`USE_DECLINE`); an Operator can't cancel | C03 7b Cancelled – By provider |
| RC-09a | The customer and an Admin cancel the same booking at once | Edge | The first counts; the other is told it changed (409) | Rule only |

## 6. Payment (C03 Payment, P01, P02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| PY-01 | Pay by bank transfer to the main account, upload proof | Positive | Payment waiting; provider confirms → Completed | C03 Payment, 5c, P01 5b |
| PY-02 | Pay by QRIS, upload proof | Positive | Same as PY-01 | C03 Payment / QRIS |
| PY-03 | Provider rejects the proof with a reason | Negative | Payment rejected; customer pays again | P01 5c, C03 5d |
| PY-04 | Cash: customer taps "I paid in cash", operator confirms "Cash received" | Positive | Completed | C03 Payment / Cash, 5e, P02 |
| PY-05 | Operator tries to confirm cash before the customer | Negative | Button disabled until the customer taps I paid in cash; no manual reminder (the automatic ones go out) | P02 |
| PY-06 | Admin or Owner (not on the job) tries to confirm cash | Negative | Sees both confirmations, can't confirm | P01 5d Cash, waiting |
| PY-07 | Operator taps "Not received" (or got less) | Negative | Report to Sernus; booking stays Finished; customer told | P02, C03 5f |
| PY-08 | Sernus resolves cash not received | Edge | Ask customer to pay by transfer/QRIS, mark paid, or close | S01 Report Detail – Cash not received |
| PY-09 | Cash offered on a quote deposit or balance | Negative | Not offered (transfer or QRIS only) | Rule only |
| PY-10 | Admin fee during launch | Positive | Rp 5.000 struck through, "Free"; total unchanged | C03 5, P01 invoice |
| PY-11 | Admin fee after launch | Positive | Fee charged on the invoice | C03 5 Finished – Admin fee after launch |
| PY-12 | Customer pays again while a payment waits (or two submits at once) | Negative | Refused (`PAYMENT_OPEN`); in a race exactly one is taken | Rule only |
| PY-13 | Customer pays after cash was reported not received | Negative | Refused (`PAYMENT_UNDER_REVIEW`) until Sernus acts | C03 5f |
| PY-14 | Admin confirms and another Admin rejects the same proof at once | Edge | The first counts; the other is told it changed | Rule only |
| PY-16 | Customer submits a proof file that isn't theirs, or none for a transfer | Negative | Refused (`INVALID_PROOF`, `PROOF_REQUIRED`) | C03 Payment |
| PY-17 | Provider rejects a proof 2 hours after the invoice was sent | Edge | The customer's reminders start again at +1h, +2h, +3h from the rejection; Customer didn't pay opens 5h after it | Rule only |
| PY-18 | Customer submits proof; nobody confirms | Edge | Owner and Admins reminded at +1h, +2h (cash: the operator who did the job); Report a payment problem opens at +3h | C03 5g, 5h; P01 5f |
| PY-19 | Payment confirmed | Positive | Booking Completed, invoice paid and one admin fee entry (Rp 0 while waived), together; the provider's reminders are removed | Rule only |

## 7. Reviews (C03, C04, P11, S01)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| RV-01 | Leave stars and an optional comment after payment | Positive | Review posted; card shows the rating | C03 Leave a review |
| RV-02 | Try to review before payment | Negative | Not offered | Rule only |
| RV-03 | Second review on the same booking | Negative | Not offered; rating shown instead | C04 Past |
| RV-04 | Provider posts one public reply | Positive | Reply shows under the review | P11 Reply |
| RV-05 | Provider flags a review | Edge | Stays visible, marked waiting for Sernus | P11 Flag |
| RV-06 | Sernus hides, keeps or asks the customer | Edge | Hidden reviews stop counting and are locked for the customer; both sides told (a note only mentioned in the line) | S01 Reviews |
| RV-06a | Sernus asks the customer | Edge | Customer told the reason and may edit or delete for 7 days past their day; the flag waits; asking twice is refused (`ALREADY_ASKED`); the queue shows an edit since the ask | S01 Reviews, C03 |
| RV-06b | Sernus shows a hidden review again | Edge | Counts again; the flag reads as kept; both sides told | S01 Reviews |
| RV-06c | A decision at an old version, with no flag waiting, or by a provider member | Negative | 409; `NO_FLAG_WAITING` / `NOT_HIDDEN`; 403 | S01 Reviews |
| RV-07 | Review more than 30 days after completion | Negative | Not offered; `REVIEW_WINDOW_CLOSED` (decided 2026-12-27) | Rule only |
| RV-08 | Customer edits or deletes within 1 day of posting | Positive | Edit shows "Edited", the reply stays and the provider is told; delete removes it and its reply, and Leave a review comes back while the 30 days last | C03 Leave a review |
| RV-09 | Customer edits or deletes after 1 day | Negative | Refused, `REVIEW_LOCKED` | Rule only |
| RV-10 | Home's What customers say | Positive | The newest 4–5 star review with a comment of three live providers, newest first; hidden, flagged-and-waiting, 1–3 star, no-comment reviews and businesses not live are left out | C01 Home |
| RV-10a | Fewer than three providers have such a review | Edge | The section is hidden (no made-up reviews) | C01 Home |
| RV-10 | Provider edits or deletes its reply | Edge | Within 1 day of writing it; after a delete a new reply can be written | P11 Reply |
| RV-11 | Operator tries to reply or flag | Negative | Reads the reviews only; 403 | P11 |
| RV-12 | Provider flags again | Negative | Refused while a flag waits (`FLAG_WAITING`) and after Sernus kept it (`REVIEW_KEPT`) unless the customer edited it since | P11 Flag |
| RV-13 | Review notifications | Positive | Completed: a Leave a review line for the customer, no push; reply: line and push for the customer; new review and an edit after a reply: lines for the Owner and Admins | C05, P09 |


### Provider warranties (C02, C03, P05, decided 2026-12-28)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| WR-01 | Owner or Admin adds, edits or deletes a warranty | Positive | Saved; the list shows its services; an edit from an old screen gets `CONFLICT` | P05 Warranty / Add, / Edit |
| WR-02 | Operator opens Settings → Warranty | Negative | Sees the list only; changes refused (403) | P05 Warranty / View only – Operator |
| WR-03 | A 21st warranty, or one covering another business's or a deleted service | Negative | `TOO_MANY_WARRANTIES`; `WARRANTY_SERVICE_UNKNOWN` | Rule only |
| WR-04 | Customer opens the provider profile | Positive | Warranty row lists each warranty with its active services; one covering only paused or deleted services is left out; none hides the row | C02 Provider Profile / Warranty expanded |
| WR-05 | Invoice sent for a booked service with warranties | Positive | Only the warranties covering that service, each "until" the finished day plus its length; never on the draft | C03 5 Finished – Warranty expanded, P01/P04 |
| WR-06 | Provider edits or deletes a warranty after an invoice was sent | Edge | The sent invoice keeps its copy unchanged | Rule only |

## 8. My Bookings (C04)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| MB-01 | Active, Payment due, Past tabs | Positive | Cards by status, with no type tag or reference (option B); a red dot on Payment due while anything waits for payment | C04 |
| MB-02 | Empty tab | Edge | Empty state with Find a provider | C04 Empty |
| MB-03 | Past filters All / Completed / Cancelled, month groups | Positive | Expired and declined quotes under Cancelled | C04 Past |
| MB-04 | Book again | Positive | The booking form for the same provider with the same service picked | C04 |
| MB-05 | Request again (quote) | Positive | New request with the old brief filled in | C04 |
| MB-06 | More bookings than one page | Positive | Next page from `nextCursor`, none repeated or skipped; a made-up cursor is refused | C04 |
| MB-07 | Booking detail timeline | Positive | Step N of 6, each reached step with time and who; none once Cancelled, with who cancelled, when and why | C03 |
| MB-08 | Another customer's booking id | Negative | Not found | Rule only |
| MB-09 | Provider inbox | Positive | New has Pending and Booked with a reschedule request waiting (tagged); Scheduled the other Booked; Past newest first | P01 |
| MB-10 | Operator opens the inbox | Negative | Not allowed; they use My jobs | Rule only |
| MB-11 | Counts for the chips and the dot | Positive | `GET /bookings/counts`: Active, Payment due, and Past by All / Completed / Cancelled (expired quotes count as Cancelled), only the customer's own | C04 Past |

## 9. Service by Quote (C06, P03, P02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| QT-01 | Send a brief to one provider | Positive | Quote requested; "Price on quote" | C06 1 Requested |
| QT-02 | Provider sends no quote by 6 hours before the first requested date | Negative | Auto-cancelled; reminder 12 hours before (none if requested later than that) | Rule only |
| QT-02a | Customer requests a quote for a date that starts less than 6 hours away | Negative | Date not selectable | Rule only |
| QT-03 | Provider declines the request with a reason | Negative | Cancelled; customer sees the reason | P03 |
| QT-04 | Provider builds a quote (no deposit by default) with terms | Positive | Quote sent; attention dot in Active | P03 1 Requested – Build quote, C06 2 |
| QT-05 | Quote without terms | Negative | Can't send | P03 – No deposit terms / – Errors |
| QT-06 | Provider uses a template or My saved terms; saves new terms | Edge | Saving replaces the one slot (confirm) | P03 – My saved terms, – Replace saved terms |
| QT-07 | Questions in chat, provider revises | Edge | New revision; customer accepts the latest | C06 revision |
| QT-08 | Customer accepts the latest revision, no deposit | Positive | Booked; every quoted day held; 2h rule applies before the first day | C06 – No deposit |
| QT-09 | Customer accepts with a 10–50% deposit, pays, provider confirms | Positive | Deposit due (24 h, never past 6 h before the first day) → proof (transfer/QRIS) → Owner/Admin confirms → Booked; locked in the app | C06 3, P03 3 |
| QT-10 | Provider rejects the deposit proof | Negative | Customer pays again by the later of the old deadline and 6 h from the rejection (capped at 6 h before the first day); cancelled at once with no time left | P03 deposit reject |
| QT-11 | Quote passes its expiry date | Negative | Expired; shown under Past → Cancelled | C06 8 Expired |
| QT-12 | Assign a person in charge (PIC) from anyone who takes jobs; anyone not free on a remaining day greyed out with those days | Positive | Customer sees the PIC's name and chat only; customer, PIC and the other managers told | P03 4 – Assign PIC, C06 4 – Person in charge |
| QT-13 | No PIC near the event | Edge | Owner and Admins reminded 24 h and 2 h before the first day's start (nothing once assigned) | P03 4 – No person in charge |
| QT-14 | Change the PIC before or during the event | Edge | New PIC (checked on the days to come); old one told and loses access; customer told "changed" | P03 change PIC |
| QT-15 | PIC starts and finishes the job (multi-day included), evidence required | Positive | On progress from 2 h before the first day (PIC only); Finished not before the last day | P02 – Quote job |
| QT-16 | Customer pays the balance (total − deposit) | Positive | The draft invoice starts from the quote's lines; the payment screen and reminders use the balance; Completed | C06 6–7 |
| QT-17 | Customer wants to cancel after the deposit | Edge | "Cancel or change" opens chat with a ready message | C06 4 – Cancel or change, C07 Cancel request |
| QT-18 | Provider cancels at the customer's request: full, partial or no refund under the terms, with a reason | Edge | Cancelled by the provider; Refund due (proof within 3 days) or no refund; the customer is told the amount and reason, the PIC loses the job, the Owner and Admins see it in Updates | P03 – Cancel booking, – Partial refund, 9b, 9d |
| QT-19 | Provider cancels on their own | Edge | Always a full refund (no refund choice) | P03 – Provider cancels |
| QT-20 | Provider uploads refund proof | Positive | Refunded (no customer confirmation); Refund due leaves Needs action; the customer is told and sees the refund screen | C06 9c, 9d Refunded |
| QT-21 | Customer disagrees with the refund | Negative | Report to Sernus → Sernus may order or pay the refund | C09, S01 Refund dispute |
| QT-22 | Quote without a deposit, cancel within 2h of the first day | Negative | Locked | Rule only |
| QT-23 | Request something the provider doesn't list | Positive | Request a custom quote from the profile; the provider sees the project name labelled Custom request | C02 Profile, C06 Form – Custom request, P03 1 Requested – Custom request |
| QT-24 | Ask for a start date sooner than the minimum notice | Negative | Earlier dates can't be picked for that quote service (7 days for New building AC setup) | Rule only |
| QT-25 | Customer edits the brief while Quote requested | Positive | Everything can change (a custom request's name too); new dates restart the auto-cancel and reminder; the provider gets a line. Locked once a quote is sent or the request ends | C06 Form – Edit brief |
| QT-26 | Customer withdraws a request or a sent quote | Positive | Cancelled with a reason from the cancel sheet; the provider is told. The provider declines instead of cancelling | C06 |
| QT-27 | First date more than 180 days ahead | Negative | Not selectable | Rule only |
| QT-28 | More than 5 reference files, or a file that isn't theirs | Negative | Refused (`FILE_INVALID`) | C06 Form |
| QT-29 | Second request, or a Book Now, to a provider with an open request | Negative | Refused: one ongoing service per provider from Quote requested | Rule only |
| QT-30 | Provider picks an expiry later than 6 hours before the first day, or schedule days past 180 days | Negative | Refused (`QUOTE_EXPIRY_INVALID` with the latest allowed time; `QUOTE_SCHEDULE_INVALID`) | P03 – Errors |
| QT-31 | Provider sends a quote for days the whole team is busy | Edge | Sent, with a warning listing those days; accepting checks again | P03 1 Requested – Build quote |
| QT-32 | A revision is sent; the first revision's expiry passes | Edge | Nothing happens; the latest revision's own expiry counts | Rule only |
| QT-33 | Customer accepts an older revision | Negative | Refused: "A newer quote is available" (`QUOTE_REVISION_STALE`) | C06 Accept |
| QT-34 | Customer accepts, but nobody who takes jobs is free on a quoted day | Negative | Refused, naming those days (`QUOTE_DAYS_TAKEN`); nothing held | C06 Accept – Errors |
| QT-35 | No deposit proof by the deadline | Negative | Cancelled (auto), days freed; both sides told; reminders came 12 h and 2 h before | C06 Deposit due, P03 |
| QT-36 | A deposit proof waits; the deadline passes | Edge | Never cancelled automatically; Owner and Admins reminded 2 h after it was sent and 6 h before the first day | P03 deposit confirm |
| QT-37 | Customer or Owner/Admin cancels while Deposit due | Edge | Allowed with a reason until a proof is sent (days freed); refused while a proof waits | C06 / P03 Cancel |
| QT-38 | Customer tries to cancel after the deposit is paid | Negative | Refused (`DEPOSIT_PAID`); changes go through chat (12.5 adds the provider's cancel) | C06 4 – Cancel or change |
| QT-39 | Assign a PIC to a standard job, or the same PIC again, or from Finished | Negative | Refused (`NOT_QUOTE_JOB`, `SAME_PIC`, `INVALID_TRANSITION`) | Rule only |
| QT-40 | Reassign a quote job through the operator route | Negative | Refused (`PIC_JOB`); use Assign PIC | Rule only |
| QT-41 | PIC starts more than 2 h before the first day, or someone else starts | Negative | Refused (`START_TOO_EARLY` with the time it opens; not allowed) | P02 – Quote job |
| QT-42 | Finish before the last quote day | Negative | Refused (`FINISH_TOO_EARLY` with the time it opens) | P02 / P03 Finish |
| QT-43 | Changing the PIC would leave another held booking with nobody free | Negative | Refused as unavailable; nothing changes | P03 change PIC |
| QT-44 | Send a final invoice below the deposit paid | Negative | Refused (`INVOICE_BELOW_DEPOSIT` with the deposit) | P03 Final invoice |
| QT-45 | Send a final invoice equal to the deposit | Edge | Nothing left to pay: Completed on send (no payment screen, no reminders) | P03 Final invoice |
| QT-46 | Partial refund of the whole deposit or more | Negative | Refused (`REFUND_TOO_LARGE`); choose Full | P03 – Partial refund |
| QT-47 | Cancel with refund once On progress, or a quote with no deposit paid | Negative | Refused (invalid transition; `DEPOSIT_NOT_PAID`) | Rule only |
| QT-48 | Refund proof not uploaded | Edge | Owner and Admins reminded 1, 2 and 3 days after the cancel; then the customer can report it (13.1) | P09 Refund due |
| QT-49 | An operator tries to upload the refund proof, or proof is sent twice | Negative | Not allowed; `REFUND_DONE` | Rule only |

## 10. Chat (C07, P08)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| CH-01 | Ask a question before booking | Positive | One thread per provider is created | C07 New from provider profile |
| CH-02 | Operator joins at Booked, reads earlier messages | Positive | Status line "joined" | C07 With technician, P08 |
| CH-03 | Operator leaves at Completed, Cancelled or reassign | Edge | Read only up to that point | P08 Operator – Read only |
| CH-04 | Photo attach, sending, not sent, viewer | Edge | Retry on failure | C07 photo states |
| CH-05 | Operator opens chats | Edge | Sees only customers whose job is or was theirs | P08 Operator |
| CH-06 | Report a chat (rude, pay outside Sernus, spam) | Negative | Report sent | C09 From a chat |
| CH-07 | Message with a phone number or WhatsApp link | Edge | The sender is asked to confirm; sent as written if they do, nothing sent if not | Rule only |
| CH-08 | A booking is made and moves through its steps | Positive | A card when made, a line per status change naming who; each added once even if the event repeats | Rule only |
| CH-09 | Messages arrive while the reader is away; they open the thread | Positive | The row shows how many messages others wrote since their last read and the Chat tab a dot; opening the thread clears both for them only; automatic lines don't count | C07 Chats / All |
| CH-10 | The reader marks an older message read, or a message from a thread they may not read | Edge | The mark never moves back; a message they may not read is not found | Rule only |

**Live updates (roadmap 7.1)**

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| RT-01 | Socket without a working token, or after logging out | Negative | Refused with the error code | Rule only |
| RT-02 | A booking's status changes | Positive | The customer and the business's Owner and Admins see it live; other operators don't | Rule only |
| RT-03 | Following a booking that isn't yours, or a job moved to someone else | Negative | Not found; a moved job's updates stop within a minute | Rule only |
| RT-04 | Log out on one device, or on all | Positive | That device's live connection drops at once; other devices stay (or all drop) | Rule only |
| RT-05 | Session expires or role changes while connected | Edge | Dropped within a minute; the app connects again with the right access | Rule only |
| RT-06 | Connection drops for a while | Edge | The app catches up from its last update id; too old means reload | Rule only |
| RT-07 | Catching up across many changes | Edge | Each person's feed holds only the bookings they may follow; it comes in pages, none repeated | Rule only |

## 11. Notifications (C05, P09)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| NT-01 | Customer opens the list | Positive | Single flat list | C05 |
| NT-02 | Provider opens the app with work pending | Positive | Notifications open; Needs action first | P09 Opened on app open |
| NT-03 | All work done | Edge | "All caught up" | P09 All caught up |
| NT-04 | Operator view | Positive | Job soon, photos needed, new jobs | P09 Operator |
| NT-05 | Red dots on menu and bell | Positive | Clear when the tab opens | P09 Menu dots |
| NT-06 | Two Admins; one confirms a booking | Positive | The booking's Needs action item disappears for the Owner and both Admins; read state stays per person | P09 |
| NT-07 | An Admin on the job starts the trip | Edge | The other Admins and the Owner get "Dewi is on the way"; Dewi doesn't | Rule only |
| NT-08 | The payment is confirmed before the proof's line was written (events out of order) | Edge | The Payment proof to confirm item never opens | Rule only |
| NT-09 | The customer sends three chat messages | Positive | One "New message from Tara" line, moved to the top and unread again | P09, C05 |
| NT-10 | A customer switches chat off; news is off by default | Positive | Push only (10.2); the list still shows chat lines | C08 Settings |
| NT-11 | A line older than 90 days | Edge | Deleted, unless it's an open Needs action item | Rule only |
| NT-12 | A booking is confirmed while the customer's app is closed | Positive | A push "Booking confirmed" reaches the customer's phone; tapping opens the booking | Rule only |
| NT-13 | The customer has the app open when a line arrives | Edge | No push to that phone (the bell updates live); their other logged-in phone still gets it | Rule only |
| NT-14 | A chat message at 20:00, two more at 22:00 (business time) | Edge | No push overnight; one push at 06:00 if still unread, none if read by then | Rule only |
| NT-15 | A new booking at 23:00 | Edge | The Owner and Admins get the push at once (high priority); its 2-hourly reminders wait until 06:00 | Rule only |
| NT-16 | 2 hours before a Booked booking | Positive | Customer: "Your booking starts soon"; the member on the job: "Job starting soon"; none if confirmed later than that | P09 Operator |
| NT-17 | An Admin's phone was reset (dead token) | Edge | FCM refuses the token; it is removed and counted as invalid | Rule only |
| NT-18 | A job step (on the way, started, finished) | Edge | The Owner and Admins get the Update in-app only, no push | Rule only |

## 12. Provider onboarding and approval (P07, S01)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| OB-01 | Owner signs up and verifies the phone | Positive | Setup checklist, Getting started | P07 |
| OB-02 | Complete steps 1–5 (incl. KTP) | Positive | Ready to submit | P07 |
| OB-03 | Step with errors, or leaving without saving | Negative | Field errors; leave-without-saving prompt | P07 – Errors, – Leave without saving |
| OB-04 | Remove the last service during setup | Negative | Blocked | P07 – Remove last service |
| OB-05 | Category not listed | Edge | Suggest a category under Other | P07 – Suggest a category |
| OB-06 | Submit for review | Positive | In review; Bookings shows the banner | P07 In review, Not Live – In review |
| OB-07 | Sernus approves | Positive | Live; KTP deleted after 30 days | P07 You are live, S01 |
| OB-08 | Sernus asks for changes | Negative | Flagged steps show notes; resubmit | P07 Changes requested |
| OB-09 | Sernus rejects | Negative | Stays hidden; can't resubmit unless support reopens | P07 Not approved |
| OB-10 | Provider not live yet gets a booking | Negative | Impossible: hidden from customers | P07 Not Live |
| OB-11 | Steps 6–9 skipped at go-live | Edge | Allowed; recommended later | P07 |

## 13. Team, invites and days off (P06, P10)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| TM-01 | Admin or Owner invites with a role (link or code) | Positive | Pending invite | P06 Invite member |
| TM-02 | Invitee joins, creates account, verifies phone | Positive | Welcome; role from the invite | P10 Join Team |
| TM-03 | Invite expired or already used | Negative | Invite expired screen; resend | P10 Invite expired |
| TM-04 | Invitee already in another team | Negative | Must be removed first | P10 Already in a team |
| TM-05 | Revoke a pending invite | Edge | Revoked | P06 Invited |
| TM-06 | Admin tries to add or change an Admin or Owner | Negative | Only Owner can | P06 – Admin variants |
| TM-07 | Owner changes a role | Positive | Role updated, logged | P06 – Change role |
| TM-08 | Remove a member with open jobs, replacement available | Positive | All jobs move at once; access ends | P06 – Choose replacement |
| TM-08a | Remove a member while they are On the way or On progress | Negative | Blocked until the job is finished (`MEMBER_ON_JOB`, naming it) | Rule only |
| TM-08b | Remove a member with upcoming jobs without choosing a replacement | Negative | Asked for one (`REPLACEMENT_NEEDED`, listing the jobs) | P06 – Choose replacement |
| TM-09 | Remove with no one free for every job | Negative | Blocked (`REPLACEMENT_UNAVAILABLE`, naming the jobs the chosen person can't take); nothing moves | P06 – No replacement available |
| TM-10 | Operator requests a day off; Admin/Owner approves or declines | Positive / Negative | On leave that day or stays active | P10 My Days Off, P06 – Days off request |
| TM-10a | Admin requests their own days off | Positive | Waits for the Owner; another Admin can't decide it | P10 My Days Off |
| TM-10b | Admin or Owner sets an Operator's days off directly | Positive | Applies at once, logged in the member's activity | P06 – Days off request |
| TM-10c | A date already in another pending or approved request, a past date, or more than a year ahead | Negative | Refused (`DAY_OFF_EXISTS`, `DATE_OUT_OF_RANGE`); at most 14 dates per request | Rule only |
| TM-11 | Day off on a day with jobs | Negative | Not selectable (`DAY_HAS_JOBS`, also checked when approving) | Rule only |
| TM-12 | Owner sets own days off | Positive | Applies at once | P10 |
| TM-12a | Cancel days off | Positive / Edge | Pending: withdrawn. Approved: dates from today on removed, past dates stay; nothing upcoming refused (`NOTHING_UPCOMING`) | P10 My Days Off |
| TM-12c | Approve or set days off, remove a member, turn Takes jobs off or change a role when a held booking would have nobody free, or while the member still has jobs assigned | Negative | Refused (`BOOKINGS_NEED_MEMBER`, naming the bookings); decline or reassign them first. With someone else free, it goes ahead | Rule only |
| TM-12b | Two people decide the same request at once | Edge | One wins; the other is told it changed (409) or that it is decided (422) | Rule only |
| TM-13 | Owner tries to leave the team | Negative | Not allowed | Rule only |
| TM-14 | Activity log filters | Positive | All / Jobs / Account | P06 – Activity log |
| TM-15 | Admin or Owner checks who is working today | Positive | One day for the whole team: jobs by status, travel time, leave, a line at the current time (Operators can't open it) | P06 Team Schedule / Day |
| TM-16 | A multi-day quote job on the schedule | Edge | One block across the day, "Day 1 of 2", continues to the next day | P06 Team Schedule / Day |
| TM-17 | Try to assign from the schedule | Negative | View only; the note links to new bookings in Bookings, where assigning happens | P06 Team Schedule / Day |
| TM-18 | Operator looks for the schedule | Negative | Not in their menu; they see their own jobs in My jobs | Rule only |

## 14. Provider accounts (P10)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| PA-01 | Staff log in with phone and password | Positive | Logged in, role-based menu | P10 Log in |
| PA-02 | Wrong password / lockout | Negative | Error; 15 min after 5 tries | P10 – Errors |
| PA-03 | Forgot password by email | Positive | Reset; staff without email ask their Owner | P10 |
| PA-04 | Edit profile, change phone, change password, app settings | Positive | Saved | P10 |
| PA-05 | Same phone as a customer account | Edge | Allowed; separate accounts | Rule only |

## 15. Provider settings (P05)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| ST-01 | Admin/Owner edits business profile | Positive | Saved | P05 |
| ST-02 | Operator opens business profile | Negative | View only, no Save | P05 View only – Operator |
| ST-03 | Online link invalid | Negative | Field error | P05 Edit link – Error |
| ST-04 | Change a service price | Edge | New bookings only; upcoming keep their price | P05 price-change note |
| ST-05 | Pause / resume a service | Positive | Hidden; existing bookings go ahead | P05 paused service |
| ST-06 | Delete a service with upcoming bookings | Negative | Blocked; offer pause | P05 delete blocked |
| ST-07 | Add bank account, change main account | Positive | Customers pay into the main one | P05 Payment methods |
| ST-08 | Remove the main account or the last method | Negative | Blocked | P05 Remove last method |
| ST-09 | Change working hours, add closed dates | Positive | Customers can't book closed dates | P05 Working hours |
| ST-10 | Closed date added over existing bookings | Edge | Bookings stay; warning to sort out in chat | Rule only |
| ST-11 | Turn on Customers choose quantity and set the maximum | Positive | Price and hours become per unit; customers book 1 up to the maximum | P05 Services / Edit |
| ST-12 | Turn quantity off | Positive | Each booking is for 1 unit; the booking form shows no stepper | P05 Services / Edit – Quantity off |
| ST-13 | An Admin tries to add, remove or change a payment method | Negative | Refused (403); payment methods are view only for Admins and Operators, only the Owner edits them | P05 Payment methods (view only for Admin) |

## 16. Operator jobs (P02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| OJ-01 | Today, Upcoming, Done tabs | Positive | Grouped by day; Done shows 30 days and outcome | P02 |
| OJ-02 | No jobs today | Edge | Empty with the next job | P02 Today – Empty |
| OJ-03 | Job reassigned to someone else | Edge | Leaves My jobs; chat read-only | Rule only |
| OJ-04 | Booked job later today in the business's time zone | Edge | In Today, not Upcoming | P02 |
| OJ-05 | Finished job not paid yet | Positive | In Done as Waiting for payment | P02 Done |
| OJ-06 | Job cancelled or declined | Positive | In Done as cancelled by the customer, by the provider, or auto-cancelled | P02 Done |

## 17. Reports and help (C09, P11, S01)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| RP-01 | Customer reports from a booking, quote, chat or profile | Positive | Reference `RPT-YYMM-NNNN`, status "Report sent"; the business doesn't see it yet | C09 |
| RP-02 | Provider reports from a job (customer not there, didn't pay, rude, wrong invoice) | Positive | Report sent; the sender, the Owner and Admins see it; an operator only for a job they are on | P11 From a job |
| RP-03 | Sernus asks the provider to refund by a date | Edge | The Owner or an Admin uploads the proof (Refunded); reminded 09:00 the day before and on the day | P11 Refund requested, S01 – Ask provider |
| RP-04 | Provider misses the refund deadline | Negative | Back to Sernus (Deadline missed); Sernus refunds with its own proof; amount added to the next statement | S01 – Sernus refund |
| RP-05 | Report resolved | Positive | The reporter told with the note; the other side only if asked | C09 Resolved |
| RP-06 | Help topics, terms and privacy | Positive | Expandable Q&A | C09 |
| RP-07 | Cash "Not received" | Edge | A case for Sernus opens by itself; the customer is in it from the start | S01 |
| RP-08 | Sernus asks the customer to pay by transfer or QRIS | Edge | The open payment is voided, cash is off for that invoice, the customer is told | S01, C06 |
| RP-09 | Sernus marks a payment case received | Positive | The booking completes; admin fee entry written | S01 |
| RP-10 | Wrong invoice reported by the Owner or an Admin | Edge | Sernus reopens it once, before any payment: back to a draft, the customer told, the team asked to fix it | P11, S01 |
| RP-11 | A second open report on the same booking, chat or provider | Negative | Refused, pointing to the open one | C09 |
| RP-12 | A fourth open report from Help | Negative | Refused (at most 3 open) | C09 |
| RP-13 | A booking reported more than 30 days after it ended | Negative | Refused; use Help | C09 |
| RP-14 | Payment problem before 3 h, Customer didn't pay before 5 h | Negative | Refused with the time it opens | C06, P11 |
| RP-15 | The other side opens a report before Sernus asked them | Negative | Not found | C09, P11 |
| RP-16 | "Technician didn't come" | Edge | The customer's no-show report opens by itself | C09 |
| RP-17 | Two Sernus admins act on the same report at once | Negative | One wins; the other gets "changed, reload" | S01 |

## 18. Admin fees (P12, S01)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| AF-01 | Monthly statement during launch | Positive | Rp 0, Waived; an update line for the Owner and Admins | P12 |
| AF-02 | Statement due after launch; upload proof | Positive | Proof sent → Paid within 1 working day; Needs action closes on the proof | P12, S01 Commission |
| AF-03 | Sernus-paid refund on a statement during launch | Edge | Owed even while fees are waived | S01 |
| AF-04 | Statement overdue | Negative | Reminders 09:00 WIB on the 12th and 15th; overdue banner from the 16th; bookings paused on the 22nd (hidden from search, `BOOKINGS_PAUSED` on booking and quote request, profile not taking bookings); confirmed bookings continue | P12 |
| AF-05 | Sernus rejects a wrong proof | Negative | Reason shown; back to Due (Overdue past the 15th, pausing at once past the 22nd); due date unchanged; a new Needs action item | P12, S01 |
| AF-06 | Proof sent while overdue or paused | Edge | The first proof lifts the pause and stops the warning while Sernus checks it | P12 |
| AF-11 | New proof after Sernus rejected one, while paused or before the 22nd | Negative | Bookings stay paused (or pause on the 22nd) until Sernus marks it paid; no junk-proof loop | P12 |
| AF-07 | No activity in the month | Edge | No statement | Rule only |
| AF-08 | An Operator opens Admin fees, or another business's statement | Negative | 403 / not found; the proof opens only for Sernus and the business's Owner and Admins | P12 |
| AF-09 | Sernus sends a reminder by hand | Positive | Due or overdue only; pushed again to the Owner and Admins; logged in the admin log | S01 |
| AF-10 | Two people act on a statement at once | Negative | One wins; the other gets "changed, reload" | P12, S01 |

## 19. Sernus admin and suspension (S01, P01, P02)

| ID | Case | Type | Expected result | Design |
| --- | --- | --- | --- | --- |
| SA-01 | Admin log in, errors, lockout | Positive / Negative | Logged in; every log in recorded | S01 Log in |
| SA-02 | Suspend a live provider with a reason | Negative | Hidden; no new bookings; confirmed bookings continue; Pending bookings and open quote requests cancelled (kind `provider_suspended`) and each customer told; Owner and Admins told with the reason | S01 – Suspend |
| SA-02a | Suspend with no reason, a blank one or over 500 characters; suspend a business that isn't live; a provider member tries | Negative | Refused (`VALIDATION_FAILED`; `NOT_LIVE`; 403) | S01 – Suspend |
| SA-02b | A Deposit due quote whose proof is already sent when the business is suspended | Edge | Not cancelled; the business still confirms or rejects the proof; rejecting it cancels the booking. A Deposit due customer can't send a new proof while suspended (`PROVIDER_SUSPENDED`) | Rule only |
| SA-02c | The business tries to confirm, send a quote, or the customer accepts one, while suspended (before or after the cancel runs) | Negative | Refused (`PROVIDER_SUSPENDED`); declining still works | Rule only |
| SA-03 | Suspended provider's view | Edge | Red banner with the reason for Owner/Admin; short banner without it for operators | P01, P02 Suspended |
| SA-04 | Reinstate | Positive | Live again; Owner and Admins told; a late suspension event cancels nothing. Reinstating one that isn't suspended: `NOT_SUSPENDED` | S01 |
| SA-05 | Reveal contact details | Edge | One field at a time (phone, or email with the pending email) with a reason code (support request, report, legal request, other); logged as `account.contact_revealed` with the field and reason, never the value; the holder isn't told. A Sernus admin account or a deleted one: 404, nothing logged. No reason or a note: 400 | S01 Account Detail |
| SA-05a | Read a chat | Edge | Only inside a report (`GET /admin/reports/:id/chat`), logged as `report.chat_read`; no other admin route reads a chat | S01 Report Detail |
| SA-06 | Category suggestion: add, merge or decline; hide an area | Edge | Lists updated | S01 Categories and areas |
| SA-06d | Merge or decline an "Other" suggestion | Positive / Negative | Merge: the business moves into the listed category (a new one is created first), the Owner and Admins are told. Decline: a reason code, the business stays in Other, sees why and can suggest again. Other or a hidden category as the target: `CATEGORY_SUGGESTION_TARGET`, `CATEGORY_HIDDEN`; the suggestion changed meanwhile: 409; none left: `NO_CATEGORY_SUGGESTION` | S01 Categories |
| SA-06a | Add a category; edit its name, rules and brief questions (add, change, reorder, remove) | Positive | Starts with the AC rules before Other; changes apply to every business at once; in the admin log. A slug in use: `CATEGORY_SLUG_TAKEN`; an edit on a stale copy: 409 | S01 Categories |
| SA-06b | A category's rules change while work is going | Edge | A job already On progress keeps its photo rule; a sent brief keeps its questions' wording; services of a type no longer allowed keep working, no new ones | Rule only |
| SA-06e | Rename, reorder, hide, show or set an area live | Positive / Negative | Hidden: gone from `GET /areas`, can't be newly picked (`AREA_NOT_AVAILABLE`) or used as a city filter (alone it matches nobody); a business already serving it keeps it and its bookings continue. Go live only with a boundary loaded (`AREA_BOUNDARY_MISSING`); a stale version gets 409; each change in the admin log | S01 Categories and areas |
| SA-06c | Hide, show, delete or reorder categories | Positive / Negative | Hidden: new businesses can't pick it (`CATEGORY_HIDDEN`), businesses in it keep it. Delete only hidden and unused (`CATEGORY_NOT_HIDDEN`, `CATEGORY_IN_USE`). Other can't be hidden or deleted (`CATEGORY_REQUIRED`) and stays last; a new order lists every other category once (`CATEGORY_ORDER_INCOMPLETE`) | S01 Categories |
| SA-07 | Paying outside Sernus | Negative | Warning, then suspension on repeats | Rule only |
| SA-08 | Find an account by phone (any form), exact email or part of a name | Positive | Active customer and staff accounts, contacts masked; never a Sernus admin or an unverified sign-up | S01 Accounts |
| SA-08a | Unlock log in after 5 wrong passwords; unlock when nothing is paused | Positive / Negative | Unlocked, in the admin log with the check code; `NOT_LOCKED` | S01 Account Detail |
| SA-09 | Change a customer's email (check: phone call, WhatsApp, ID or other) | Positive | Applies at once, unconfirmed; link to the new email; notice to the old one only if it was confirmed; old reset links stop working; in the admin log | S01 Account Detail |
| SA-09a | Change a staff email with only a phone call; use "Owner confirmed" for a customer, for the Owner themselves or for staff with no team; an email another account confirmed; the same email; too soon after a link | Negative | `SUPPORT_CHECK_NOT_ENOUGH`; `SUPPORT_CHECK_NOT_ENOUGH` (an ID document works); `EMAIL_TAKEN`; `EMAIL_UNCHANGED`; `EMAIL_RESEND_TOO_SOON` | S01 Account Detail |
| SA-10 | Send a confirmation or reset link again | Positive / Negative | Worker sends it (same limits as the apps); reset to an unconfirmed email: `EMAIL_NOT_CONFIRMED`; confirmation when confirmed: `EMAIL_ALREADY_CONFIRMED` | S01 Account Detail |
| SA-11 | Delete an account | Positive / Negative | Deleted like self-delete (data gone, sessions ended), no password; refused with `ACCOUNT_DELETION_BLOCKED` while a service is going or a staff account is in a team | S01 Account Detail |
| SA-12 | Warn a customer with a reason and an optional note | Positive | The customer gets a line and a push naming the reason; the note only on their profile; in the admin log with the code. A staff account: `NOT_A_CUSTOMER` | S01 Account Detail / Customer – Warn or ban |
| SA-13 | Ban a customer, then lift it | Positive | Read only: booking, quote requests, accepting a quote, deposit proofs and chat refused (`CUSTOMER_BANNED`); booked work goes ahead; Pending bookings and open quote requests cancelled (kind `customer_banned`), the business sees "Booking cancelled by Sernus"; lifting it lets them book again. Banning twice: `ALREADY_BANNED`; lifting when not banned: `NOT_BANNED` | S01 Account Detail / Customer – Warn or ban |
| SA-13a | The business tries to confirm a banned customer's Pending booking before the cancel runs; a Deposit due booking whose proof is already sent | Edge | Refused (`CUSTOMER_BANNED`); the sent proof is not cancelled and the business still decides it | S01 |
| SA-14 | A live business adds a bank account or QRIS; Sernus approves it | Positive | Pending review, not shown to customers, not main; the old main stays; approved: customers can pay into it (a bank account becomes main only if there is none); Owner and Admins told; in the admin log | P05 Payment Methods / Add bank account – Pending review; S01 Provider Detail / Live – Payment account review |
| SA-14a | Sernus rejects a new payment method with a reason and an optional note | Negative | Removed (a QRIS image deleted); Owner and Admins told with the reason; the note in Payment methods → Recently rejected for 30 days | P05, S01 |
| SA-14b | Make a pending account main; swap out a QRIS that is the only approved method; approve one already approved | Negative | `PAYMENT_METHOD_PENDING`; `LAST_PAYMENT_METHOD`; `PAYMENT_METHOD_NOT_PENDING` | P05, S01 |

## Gaps found on 2026-11-30 (all decided)

Cases the design and the rules didn't answer on 2026-11-30. All 24 were decided on 2026-12-07 (rules in the Overview tab); most still need a Figma frame.

| ID | Gap | Why it matters | Decision | Design |
| --- | --- | --- | --- | --- |
| GAP-01 | **Customer has paid but the provider never confirms the proof** | Booking stuck in Finished; customer can't review | Decided 2026-12-07: provider reminded at 1h and 2h; after 3h the customer gets Report a payment problem | C03 Booking Detail / 5g Finished – Waiting for provider; 5h Finished – Report a payment problem (+ – Report). P01 Booking Detail / 5f Finished – Payment waiting reminder; P09 Notifications / Needs action – Running late (proof-waiting item) |
| GAP-02 | **Customer never pays** after Finished | Provider unpaid; booking stuck | Decided 2026-12-07 (counted from Send invoice since 2026-12-22): customer reminded at 1h, 2h, 3h; after 5h the provider gets Customer didn't pay (report); stays Finished until Sernus resolves | C03 Booking Detail / 5i Finished – Payment reminder (push copy in the Figma Organisation Guide). P01 Booking Detail / 5e Finished – Customer didn’t pay (+ – Report) |
| GAP-03 | **No-show**: operator never arrives, or customer not home | Who cancels, is there a charge, what status? | Decided 2026-12-07: technician taps Customer not there after 30 min at the address (photo) → Cancelled (no-show); customer taps Technician didn't come if not On the way 1h after start → Cancelled + report; no charge in the app | P02 Job Detail / 3b On the way – Customer not there (+ – Photo); C03 Booking Detail / 7c Cancelled – No-show. C03 Booking Detail / 2e Booked – Technician didn’t come (+ – Confirm); 7d Cancelled – Technician didn’t come |
| GAP-04 | **Operator late or stuck On the way** (no status change for hours) | Customer sees a frozen map | Decided 2026-12-07: ETA passed by 30 min → customer sees Running late with Chat; provider admins get a Needs action item | C03 Booking Detail / 3b On the way – Running late; P09 Notifications / Needs action – Running late |
| GAP-05 | **Slot taken while the customer fills the form** (two customers, same last slot) | Double booking | Decided 2026-12-07: server checks at Submit; the loser sees "This time was just taken", keeps the form and picks another time | C03 Booking / Form – Time just taken |
| GAP-06 | **Reschedule request still pending when the 2h window or the appointment arrives** | Unclear which time applies | Decided 2026-12-07, revised 2026-12-13: requests close 2h before the start; a waiting request expires 1h before the current start; original time stays; both sides told | C03 Booking Detail / 2f Booked – Reschedule expired |
| GAP-07 | **Reschedule accepted but no operator free at the new time** | Provider accepts a time it can't staff | Decided 2026-12-07: accepting asks the admin to pick an operator free at the new time; if none, only Decline | P01 Booking Detail / 2c Booked – Reschedule requested – Accept (operator picker); – Nobody free (only Decline) |
| GAP-08 | **Provider cancels a Booked booking** (operator sick, emergency) | Rule says admin/owner can cancel with a reason, but no customer-side frame | Decided 2026-12-07: Cancelled by provider screen with the reason, Find another provider and Book again | C03 Booking Detail / 7b Cancelled – By provider; P01 Booking Detail / 2e Booked – Cancel booking (+ – Confirm) |
| GAP-09 | **Operator denies location permission or GPS is off** | No live map for the customer | Decided 2026-12-07: location required to start On the way (explain + open settings); mid-trip loss shows "Location unavailable" with the last point | P02 Job Detail / 2b Booked – Location required; C03 Booking Detail / 3c On the way – Location unavailable |
| GAP-10 | **Customer address outside the provider's area** | Provider can't serve it | Decided (Dec 2026): Book now is blocked on the profile when the address is outside the provider's service area | Already designed: C02 Provider Profile / Address outside service area |
| GAP-11 | **Edit or delete a review** | Not decided | Decided 2026-12-07: edit or delete within 1 day of posting, marked "Edited"; provider reply stays | C03 Booking Actions / Edit review; Booking Detail / 6b Completed – Review posted; 6c Completed – Review, edit closed |
| GAP-12 | **Provider (Owner) closes the business or deletes their account; ownership transfer** | Owner can't leave; no path to close | Decided 2026-12-07: support-only; Sernus closes after open bookings finish, or transfers to an Admin after an ID check | No screen: support-only |
| GAP-13 | **Staff account deletion** | Not defined | Decided 2026-12-07: removed from the team first (jobs reassigned), then delete in Profile with the password | P10 Profile / Delete account – In a team (blocked); Profile / Delete account (password) |
| GAP-14 | **Statement overdue → bookings stopped**: provider-side and customer-side screens | Rule exists, no frames | Decided 2026-12-07: warning banner from the day after the due date; 7 days later bookings pause (hidden, no new bookings) with an orange banner until paid | P01 Provider Bookings / Statement overdue – Warning; Statement overdue – Bookings paused. Customer side: the provider is hidden from search, no frame needed |
| GAP-15 | **Two admins act on the same booking at once** (confirm vs decline) | Backend version lock refuses one; no UI message | Decided 2026-12-07: "This booking was just updated by <name>" toast, then refresh | P01 Booking Detail / 2d Booked – Updated by someone else (toast) |
| GAP-16 | **Customer edits the brief after requesting a quote** | Not defined | Decided 2026-12-07: editable while Quote requested; after that, chat and a new revision | C06 Quote Detail / 1b Requested – Edit brief; Quote Request / Form – Edit brief |
| GAP-17 | **Quote revised while the customer is accepting the old revision** | Accepts a stale quote | Decided 2026-12-07: accepting a stale revision is refused; customer sees "A newer quote is available" | C06 Quote Detail / 2d Quote received – Newer quote available |
| GAP-18 | **PIC goes on leave or is removed during a multi-day event** | Rule says PIC can change only until the event starts | Decided 2026-12-07: Admin or Owner can change the PIC any time, mid-job included; customer told | P03 Provider Quote Detail / 5b On progress – Change PIC; C06 Quote Detail / 5b On progress – PIC changed |
| GAP-19 | **Provider blocks an abusive customer** | Only reporting exists | Decided 2026-12-07: report only; Sernus can warn or ban the customer; no provider-side block. Warn and ban built 2027-01-07 (SA-12, SA-13) | S01 Account Detail / Customer – Warn or ban |
| GAP-20 | **Offline / network failure** on submit, payment proof upload, finishing a job | Only chat photo "not sent" is designed | Decided 2026-12-07: saved on the device and resent automatically, shown as "Waiting for connection" | C03 Payment / Bank transfer – Waiting for connection; P02 Job Detail / 4b On progress – Waiting for connection; Components / Feedback – Waiting for connection |
| GAP-21 | **Push notifications turned off** | Providers miss the confirmation deadline | Decided 2026-12-07: prompt in onboarding and a persistent in-app banner while off; no WhatsApp fallback | P09 Notifications / Notifications off (persistent banner with Turn on) |
| GAP-22 | **Paused or deleted service with a pending quote request or reschedule** | Unclear outcome | Decided 2026-12-07: pending quote and reschedule requests must be answered before pause or delete; no delete while any job uses the service | P05 Services / Edit – Pending requests |
| GAP-23 | **Sernus approves, then the Owner changes the payment account** | Account holder check bypassed | Decided 2026-12-07: new accounts must be in the Owner's or business name; Sernus re-reviews; old main stays until approved. Built 2027-01-08 (SA-14) | P05 Payment Methods / Add bank account – Name rule; – Name doesn’t match; – Pending review. S01 Provider Detail / Live – Payment account review |
| GAP-24 | **Customer's phone number recycled** (new owner of the number) | Account takeover risk is reduced by email-only reset, but the new owner can't sign up | Decided 2026-12-07: support emails the old holder and releases the number after 7 days with no reply | C08 Sign up / Create account – Phone number already used; S01 Account Detail / Customer – Release phone number |
