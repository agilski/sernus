import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Area, Category } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { CatalogLookup } from '../src/modules/catalog/application/catalog-lookup.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';

// Requires Postgres with the catalog migration (its seed) applied.

describe('Categories and areas (e2e, roadmap 3.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma.area.deleteMany({ where: { slug: 'testville' } });
    await prisma.area.updateMany({ where: { slug: 'tangerang' }, data: { hidden: false } });
    await app.close();
  });

  it('lists the launch categories and Other last, with their rules, without logging in', async () => {
    const res = await http().get('/categories').expect(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    const categories = z.array(Category).parse(res.body);
    const brief = (c: Category) => c.briefFields.map((f) => `${f.key}:${f.type}:${f.label.en}:${f.required}:${f.min}`).join();
    expect(categories.map((c) => [c.slug, c.name.en, c.workWord, c.doerTitle, c.evidencePhotosRequired, brief(c), c.durationPreset])).toEqual([
      ['ac', 'AC', 'job', 'technician', true, 'units:number:Number of units:true:1', 'hours'],
      ['stove', 'Stove', 'job', 'technician', true, 'units:number:Number of units:true:1', 'hours'],
      ['massage', 'Massage', 'session', 'therapist', false, '', 'hours'],
      ['event_organizer', 'Event Organizer', 'event', 'person_in_charge', true, 'guest_count:number:Guest count:true:1', 'full_day'],
      ['other', 'Other', 'job', 'technician', true, '', 'hours'],
    ]);
    expect(categories.every((c) => c.serviceTypes.join() === 'standard,quote')).toBe(true);
  });

  it('lists Bekasi live and four cities coming soon; a hidden area drops out', async () => {
    const areas = z.array(Area).parse((await http().get('/areas').expect(200)).body);
    expect(areas.map((a) => [a.slug, a.status])).toEqual([
      ['bekasi', 'live'],
      ['jakarta', 'coming_soon'],
      ['bogor', 'coming_soon'],
      ['depok', 'coming_soon'],
      ['tangerang', 'coming_soon'],
    ]);
    await prisma.area.updateMany({ where: { slug: 'tangerang' }, data: { hidden: true } });
    const after = z.array(Area).parse((await http().get('/areas').expect(200)).body);
    expect(after.map((a) => a.slug)).not.toContain('tangerang');
  });

  it('refuses a category with no service type at the database', async () => {
    await expect(
      prisma.category.create({
        data: {
          id: '01a262e8-0000-7000-8000-00000000c0de',
          slug: `bad_${Date.now()}`,
          name: { en: 'Bad' },
          workWord: 'job',
          doerTitle: 'technician',
          evidencePhotosRequired: true,
          durationPreset: 'hours',
          serviceTypes: [],
          sortOrder: 99,
          createdAt: new Date(),
        },
      }),
    ).rejects.toThrow();
  });

  describe('the city of a map point (areaAt, roadmap 4.1)', () => {
    const lookup = () => app.get(CatalogLookup);
    const areaId = async (slug: string) => (await prisma.area.findUniqueOrThrow({ where: { slug } })).id;

    it('finds Kota Bekasi from its boundary (OCHA COD-AB)', async () => {
      const bekasi = await areaId('bekasi');
      // Alun-alun Bekasi, Summarecon Bekasi, Pondok Gede.
      for (const [lat, lng] of [[-6.2349, 106.9925], [-6.2253, 107.0011], [-6.2826, 106.9152]] as const) {
        expect(await lookup().areaAt(lat, lng)).toBe(bekasi);
      }
    });

    it('finds no city outside the loaded boundaries', async () => {
      // Monas (Jakarta), Cikarang (Kabupaten Bekasi, not the city), the Java Sea.
      for (const [lat, lng] of [[-6.1754, 106.8272], [-6.2615, 107.1527], [-5.9, 106.9]] as const) {
        expect(await lookup().areaAt(lat, lng)).toBeNull();
      }
    });

    it('counts a point up to about 200 m outside a boundary as inside (map pins and GPS drift)', async () => {
      const id = '01a262e8-0000-7000-8000-0000000a7e57';
      await prisma.area.create({ data: { id, slug: 'testville', name: { en: 'Testville' }, status: 'coming_soon', hidden: true, sortOrder: 99, createdAt: new Date() } });
      // A 0.01° square in the Indian Ocean; 0.001° of latitude is about 111 m.
      await prisma.$executeRaw`UPDATE catalog.areas SET boundary = ST_Multi(ST_MakeEnvelope(90, -10.01, 90.01, -10, 4326)) WHERE id = ${id}::uuid`;
      expect(await lookup().areaAt(-10.005, 90.005)).toBe(id);
      expect(await lookup().areaAt(-10.0115, 90.005)).toBe(id);
      expect(await lookup().areaAt(-10.0135, 90.005)).toBeNull();
    });
  });
});
