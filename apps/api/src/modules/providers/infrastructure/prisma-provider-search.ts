import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { containsPattern } from '../../../shared/infrastructure/prisma/like.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { ListedProvider, MapPoint, ProviderSearch, SearchFilter } from '../application/ports/provider-search.port.js';


/** Distance on the WGS 84 spheroid (geography), in whole metres. */
const distance = (from: MapPoint | null) =>
  from
    ? Prisma.sql`round(ST_Distance(ST_MakePoint(o.lng, o.lat)::geography, ST_MakePoint(${from.lng}::float8, ${from.lat}::float8)::geography))::int`
    : Prisma.sql`NULL::int`;

/** Live businesses only, with what a card needs (no other module's tables). */
const listed = (from: MapPoint | null) => Prisma.sql`
  SELECT o.id::text AS id, o.name, o.category_id::text AS "categoryId",
    COALESCE((SELECT array_agg(a.area_id::text ORDER BY a.area_id) FROM providers.provider_areas a WHERE a.org_id = o.id), '{}') AS "areaIds",
    (SELECT p.media_id::text FROM providers.provider_photos p WHERE p.org_id = o.id AND p.kind = 'gallery' ORDER BY p.position LIMIT 1) AS "leadMediaId",
    (SELECT p.media_id::text FROM providers.provider_photos p WHERE p.org_id = o.id AND p.kind = 'profile' LIMIT 1) AS "profileMediaId",
    ${distance(from)} AS "distanceMeters", o.time_zone AS "timeZone"
  FROM providers.provider_orgs o
  WHERE o.status = 'live' AND o.name IS NOT NULL AND o.category_id IS NOT NULL AND o.lat IS NOT NULL AND o.lng IS NOT NULL`;

/**
 * Customer search over live businesses: plain SQL filters, PostGIS for distance. At launch scale
 * (one city, hundreds of providers) this needs no search engine.
 */
@Injectable()
export class PrismaProviderSearch implements ProviderSearch {
  constructor(private readonly prisma: PrismaService) {}

  search(filter: SearchFilter): Promise<ListedProvider[]> {
    // Bookings paused for an unpaid admin fee statement (13.2): hidden from search, still reachable by link.
    const where: Prisma.Sql[] = [Prisma.sql`NOT o.bookings_paused`];
    if (filter.categoryId) where.push(Prisma.sql`o.category_id = ${filter.categoryId}::uuid`);
    if (filter.areaIds.length > 0) {
      where.push(Prisma.sql`EXISTS (SELECT 1 FROM providers.provider_areas a WHERE a.org_id = o.id AND a.area_id = ANY(${[...filter.areaIds]}::uuid[]))`);
    }
    if (filter.text) {
      const { text, orgIds, categoryIds } = filter.text;
      where.push(Prisma.sql`(o.name ILIKE ${containsPattern(text)} OR o.id = ANY(${[...orgIds]}::uuid[]) OR o.category_id = ANY(${[...categoryIds]}::uuid[]))`);
    }
    const order = filter.from ? Prisma.sql`"distanceMeters", lower(o.name), o.id` : Prisma.sql`lower(o.name), o.id`;
    const and = where.length > 0 ? Prisma.sql`AND ${Prisma.join(where, ' AND ')}` : Prisma.empty;
    return this.prisma.$queryRaw<ListedProvider[]>`${listed(filter.from)} ${and} ORDER BY ${order} LIMIT ${filter.limit} OFFSET ${filter.offset}`;
  }

  find(orgIds: readonly string[], from: MapPoint | null): Promise<ListedProvider[]> {
    if (orgIds.length === 0) return Promise.resolve([]);
    return this.prisma.$queryRaw<ListedProvider[]>`${listed(from)} AND o.id = ANY(${[...orgIds]}::uuid[])`;
  }

  namesMatching(text: string, limit: number): Promise<{ id: string; name: string }[]> {
    return this.prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT o.id::text AS id, o.name FROM providers.provider_orgs o
      WHERE o.status = 'live' AND NOT o.bookings_paused AND o.name ILIKE ${containsPattern(text)}
      ORDER BY lower(o.name), o.id LIMIT ${limit}`;
  }

  async liveAmong(orgIds: readonly string[]): Promise<string[]> {
    if (orgIds.length === 0) return [];
    const rows = await this.prisma.providerOrg.findMany({ where: { id: { in: [...orgIds] }, status: 'live', bookingsPaused: false }, select: { id: true } });
    return rows.map((r) => r.id);
  }
}
