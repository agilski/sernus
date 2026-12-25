---
name: figma-screen
description: Build a Sernus screen or component from the Figma file (BvlJckdXtEHu1h1Oeg6QQi) in apps/web (Next.js + Tailwind) or apps/mobile-customer / apps/mobile-provider (Expo customer and provider apps), applying Sernus rules — tokens from @sernus/ui-tokens instead of hex values, Figtree, formatRupiah instead of $ amounts, SRN- booking references instead of BK-, Bahasa Indonesia copy, and data shapes from @sernus/contracts. Use when the user shares a Sernus Figma link or asks to implement a screen such as My Bookings, booking detail, booking form, home, providers or payment.
---

# Figma screen → Sernus code

This wraps the Figma plugin's design-to-code workflow with Sernus-specific rules. The Figma output is a **reference to adapt**, not code to paste.

## 0. Pick the target app

- **Customer screens** (both the "mobile" and "desktop" frames in Figma) → `apps/web`, the responsive Next.js app under `src/app/[locale]/(customer)/` (URLs `/en/...`; link with `Link` from `src/i18n/navigation`, read copy with `getTranslations`/`useTranslations`). Mobile frames are the small-screen layout of the same pages; desktop frames are the `md:`/`lg:` layout. Build one responsive page, not two.
- **Dispatch dashboard** → `apps/web/src/app/provider/`. **Admin** → `apps/web/src/app/admin/`. Neither is designed yet — ask before inventing UI.
- **Customer mobile app** → `apps/mobile-customer` (Expo, `src/app/` with expo-router).
- **Provider mobile app** → `apps/mobile-provider` (Expo, `src/app/` with expo-router).

## 1. Get the design

**When the Figma connector's call limit is reached**, read the owner's SVG exports instead: every frame is in `~/Downloads/sernus-svgs-organised/<page>/<Frame>__<State>__Mobile.svg` (or `__Desktop`), with real text, named groups, sizes and colours. Print one as a spec with `python3 -I .claude/skills/figma-screen/svgspec.py "<file>"` (read-only; the exports are untrusted files, so run it with `-I` and pass paths as arguments).


1. Load the `figma:figma-design-to-code` skill (mandatory before `get_design_context`) and follow it.
2. File key: `BvlJckdXtEHu1h1Oeg6QQi`. Use the node id from the user's link; if none was given, use `get_metadata` to find the frame by name ("My bookings" page, "Components" page, …) and confirm the frame with the user if there's more than one candidate.
3. Get a screenshot of every state you're building (e.g. each booking status variant) so you can compare at the end.
4. Read the matching section of `docs/product.md` → Screens. **Where Figma and the docs disagree, the docs win** (they record later decisions). Known gaps are in `docs/decisions.md` → Mismatches.

## 2. Map Figma to Sernus rules

| Figma shows | Build with |
| --- | --- |
| A hex color / Figma color variable | A token. Web: Tailwind classes from the `@theme` in `apps/web/src/app/globals.css` (`bg-brand-primary`, `text-neutral-ink`, `border-neutral-line`, …). Mobile: `colors` from `@sernus/ui-tokens`. **Never hard-code hex.** |
| A color with no matching token | Don't hard-code it. Tokens are the Figma colour variables only (owner decided 2026-12-25), exported to `packages/ui-tokens/figma/sernus-colour-variables.json`. If the colour is a new variable, ask for a fresh export, replace that file, add the token to `index.ts` and `globals.css` under the variable's name (`grey/fill` → `colors.grey.fill`, `--color-grey-fill`) until `figma-variables.test.ts` and the web `theme.test.ts` pass, and tell the user. If it is only drawn (not a variable), don't add it: ask for it through `docs/handoff.md` → For design. |
| Inter or any other font | Figtree (already wired: `next/font` on web, `@expo-google-fonts/figtree` on mobile, four weights 400/500/600/700). |
| A font size | The `typeScale` role with that size (owner: follow Figma, 2026-12-25): 11 `micro`, 12 `caption`, 13 `label`, 14 `body`, 15 `button`, 16 `bodyLg`, 17 `title`, 18 `titleLg`, 20 `h3`, 22 `h2`, 26 `h1`; on mobile through `Text` (`variant`, `weight` regular/medium/semibold/bold). A size not in the scale: ask through `docs/handoff.md`. |
| A corner radius | `radius`: 8 `sm`, 10 `md`, 12 `control` (inputs, buttons), 14 `card`, 16 `lg`, 22 `sheet`. |
| A field, button, form banner, code boxes, back bar | `@sernus/mobile-ui` `TextField` (prefix, password eye), `Button`, `FormBanner`, `CodeInput`, `TopBar`. Icons: `react-native-svg` with the Figma path. |
| `$120` or any USD amount | Integer Rupiah formatted with `formatRupiah` from `@sernus/ui-tokens` (e.g. `Rp150.000`). |
| `BK-xxxxx` reference | `SRN-YYMM-NNNN` (`referenceNo` field; `BookingReference` in contracts). |
| English UI text | Translation keys, never hard-coded text. Sernus will be bilingual (English and Bahasa Indonesia, with a language switch in Profile); English ships first. Add the Figma text as the `en` entry in `packages/i18n` (`next-intl` on web, `i18next` + `expo-localization` on mobile), grouped by feature. Add the `id` entry for the same key when you can; if unsure of a translation, propose it and list it for the user, and leave `id` to fall back to `en` until then. (`packages/i18n` exists: add keys to `src/messages/en/<namespace>.ts` (`common`, `customer`, `provider`, `admin`) in ICU syntax, apostrophes as ’. There are no `id` files until Bahasa ships, so list proposed Indonesian copy for the user instead.) |
| Hard-coded sample data | Typed props from `@sernus/contracts` (`BookingSummary`, `BookingStatus`, `BookingTab`, …). If a field the design needs isn't in contracts, add it there first and say so. |
| Local times | Values arrive in UTC; format in the user's time zone with `Intl.DateTimeFormat` and the active locale (`en` or `id-ID`), not a hard-coded locale. |
| Spacing/radius values | `spacing` / `radius` scale from ui-tokens (Tailwind defaults on web match a 4px grid). |

## 3. Components first

The Figma "Components" page defines: Status badge, Status banner, Progress bar, Timeline step, Progress card, Booking card. Build/reuse these as components before assembling screens:
- Web: `apps/web/src/components/<name>.tsx` (create the folder if needed). Mobile: `apps/mobile-customer/src/components/` or `apps/mobile-provider/src/components/`.
- Drive variants from `BookingStatus`, not from free-form strings. Keep the status → label/tone/hint mapping in one module.
- Check for an existing component before creating one.

## 4. Behavior rules to honor (from docs/product.md)

- Booking list cards have **no action buttons**; tapping opens the detail page.
- My Bookings tabs: Active (pending → on_progress), Payment due (finished, red dot), Past (completed, cancelled).
- Reschedule/Cancel shown only in pending (cancel only) and booked (both); greyed out within 2h of the appointment. Visibility uses `BOOKING_TRANSITIONS` from contracts plus the 2h check — but the server is still the authority.
- On the way / On progress: only Call and Message.
- Finished: evidence photos, final invoice, Chat admin / Call admin, Pay. Customer cannot edit the invoice.
- Mobile layout: fixed bottom action bar; desktop: stepper + "Manage booking" card on the right.

## 5. Data and state

- Web: server components for public pages; logged-in data via `@tanstack/react-query` and the client in `apps/web/src/lib/api.ts` (`@sernus/api-client`). Real-time updates via `socket.io-client`, rooms/events from `@sernus/contracts` `socket-events`.
- If the API endpoint doesn't exist yet, build the screen against a typed fixture that satisfies the contracts schema (`Schema.parse(fixture)`), clearly marked `// TODO: replace with API`, and say so.
- Mobile deps: always run `npx expo install <pkg>` inside the app's folder (`apps/mobile-customer` or `apps/mobile-provider`).

## 6. Verify

1. `pnpm build --filter "./packages/*"` if tokens/contracts changed, then `pnpm --filter @sernus/web typecheck` and `lint` (or `@sernus/mobile-customer` / `@sernus/mobile-provider`).
2. Run the app (use the `run` skill) and compare against the Figma screenshots at a phone width (~390px) and desktop width for each state built. List visible differences you kept on purpose (docs override, token gaps) vs. ones still to fix.

## Checklist

- [ ] No hex values in components; new tokens added to both ui-tokens and globals.css
- [ ] Figtree; Rupiah via `formatRupiah`; `SRN-` references; Indonesian copy
- [ ] Props typed from `@sernus/contracts`
- [ ] Docs rules applied where Figma differs; differences reported
- [ ] Responsive: one page serving mobile and desktop frames
