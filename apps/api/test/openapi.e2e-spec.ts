import type { INestApplication } from '@nestjs/common';
import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { openApiConfig } from '../src/openapi.js';

// Requires Postgres and Redis (the whole app boots): `pnpm infra:up` from the repo root.
describe('API docs (Swagger at /docs)', () => {
  let app: INestApplication;
  let doc: OpenAPIObject;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    doc = SwaggerModule.createDocument(app, openApiConfig());
  });

  afterAll(async () => {
    await app.close();
  });

  const operations = () =>
    Object.entries(doc.paths).flatMap(([path, item]) =>
      (['get', 'post', 'put', 'patch', 'delete'] as const).flatMap((method) => (item[method] ? [{ route: `${method.toUpperCase()} ${path}`, op: item[method]! }] : [])),
    );

  it('opens with an overview of how the API works', () => {
    const description = doc.info.description ?? '';
    for (const section of ['Authentication', 'Errors', 'Idempotency', 'Rate limits', 'Conventions', 'Files']) expect(description).toContain(`## ${section}`);
  });

  it('describes every tag a route uses', () => {
    const described = new Map((doc.tags ?? []).map((t) => [t.name, t.description ?? '']));
    const used = new Set(operations().flatMap(({ op }) => op.tags ?? []));
    expect(used.size).toBeGreaterThan(0);
    for (const tag of used) expect({ tag, described: (described.get(tag) ?? '').length > 20 }).toEqual({ tag, described: true });
  });

  it('gives every route a short summary and a tag', () => {
    const missing = operations()
      .filter(({ op }) => !op.summary || op.summary.length > 80 || !op.tags?.length)
      .map(({ route }) => route);
    expect(missing).toEqual([]);
  });

  it('gives every route its own operation id (the generated client keys operations by it)', () => {
    const byId = new Map<string, string[]>();
    for (const { route, op } of operations()) byId.set(op.operationId ?? '', [...(byId.get(op.operationId ?? '') ?? []), route]);
    expect([...byId].filter(([id, routes]) => !id || routes.length > 1)).toEqual([]);
  });
});
