# Decisions and open questions

## Decision log

| Date | Decision | Why / notes |
| --- | --- | --- |
| 2026-11-17 | Booking reference format: **`SRN-YYMM-NNNN`** (e.g. `SRN-2611-4821`) | Matches `BookingReference` in `packages/contracts`. Figma's `BK-xxxxx` examples are outdated. |
| 2026-11-17 | Brand teal: **`#0E7C7B`** (teal-dark `#0A5F5E`, teal-light `#E6F3F2`) | Taken from the Figma variables. Replaces `#0E8C76` from the brand canvas. Applied in ui-tokens, web globals.css, the mobile app.json and the final logo board on the brand canvas. |
| 2026-11-17 | ORM: **Prisma 7** with `@prisma/adapter-pg` (not Drizzle or TypeORM) | Owner prefers Prisma's migration workflow and tooling. Raw SQL (`$executeRaw`, `$queryRaw`) for version-guarded updates and PostGIS. The architecture doc had recommended Drizzle and was updated. |
| 2026-11-17 | Monorepo: pnpm 12 workspaces + Turborepo | Shared contracts, API client and tokens across three apps. |
| 2026-11-17 | Node 24, TypeScript `~6.0.3` | firebase-admin 14 needs Node ≥ 24.12. The NestJS 12 tooling doesn't support TS 7 yet. |
| 2026-11-17 | NestJS 12 (ESM, Vitest, oxlint), Next.js 16, Expo SDK 58 | Latest stable at scaffold time. |
| 2026-11-17 | Own outbox table (`outbox_events`), not `@nestjs/outbox` | `@nestjs/outbox` was 0.1.x at the time. Revisit when it's stable. |
| 2026-11 | Login: **email OTP** at launch; WhatsApp OTP later | Add WhatsApp OTP when verified phone numbers are needed for calls or WhatsApp notifications. |
| 2026-11 | Object storage: **Railway Buckets** (private, S3-compatible) | Add Cloudflare R2 + CDN only if public images on SEO pages need edge caching. |
| 2026-11 | Business model: **commission per booking**, billed monthly while payments are manual | Move to automatic split payments when a gateway is added. |
| 2026-11 | Dispatch dashboard lives in the same Next.js app (`/provider`) | Split only if bundle size or release cadence diverges. |
| 2026-11 | Tracking only during On the way, foreground service, no background location permission | Battery, simpler Android permissions, avoids Play Store background-location review. |
| 2026-11 | Payments manual (bank transfer / QRIS straight to the provider) | The platform never holds money at launch. |
| 2026-11 | Chat first, masked calls later | Keep customer and technician numbers private. |
| 2026-11 | Font Figtree; brand name Sernus | See `product.md` → Brand. |

## Open decisions

- [ ] **Maps provider** for geocoding, address search and the tracking map: Google Maps Platform or an alternative.
- [ ] **Transactional email service** for email OTP.
- [ ] **Masked-number provider** for calls, when calls are added.
- [ ] **Payment gateway** (Midtrans or Xendit; xenPlatform for split payments), when payments move off manual.
- [ ] **Commission rate** and the tax treatment of commission invoices.
- [ ] **Sentry** setup across web, API, worker and mobile (planned, not installed).

## Mismatches to resolve

- **Figma reference numbers**: the mockups show `BK-xxxxx`; update them to `SRN-YYMM-NNNN` when the screens are next touched.
- **Neutrals**: ui-tokens neutrals and status colors are placeholders; align them with the Figma variables (ink `#16212B`, muted `#5B6770`, line `#E3E7EA`, bg `#F5F7F7`, …) listed in `product.md`.
- **Leaf-green accent**: `#7BC74D` in ui-tokens is a placeholder. Take the real value from the brand canvas (P3 flat green badge).
- **Figma screens in USD**: some early mockups show `$` amounts. The product shows Rupiah (`formatRupiah`).

## Environment notes

- On first install, pnpm 12 added a `minimumReleaseAgeExclude` list to `pnpm-workspace.yaml`, because some pinned versions (Expo SDK 58, NestJS 12.5, AWS SDK, BullMQ) were newer than its release-age safety window. You can remove those entries once the versions age past the window.
- `prisma generate` runs on `pnpm install` (postinstall). It needs network access to `binaries.prisma.sh`.
- `apps/web` loads Figtree through `next/font/google`, so builds need access to `fonts.googleapis.com`.
