/**
 * Makes the two sample providers on staging (an AC business and a Massage business, both live), so the
 * apps have someone to book and chat with before the provider app exists:
 *
 *   printf '%s\n' "$OWNER_LOGINS_JSON" | node dist/demo-seed-cli.js
 *
 * Reads the Owner logins as one JSON line on stdin ({"ac":{"phone","password"},"massage":{…}}), never as
 * arguments, and prints only keys, ids, names and statuses. Runs only where VERIFICATION_DEV_CODE is set
 * (never production). A second run leaves existing providers alone.
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { inProcessSteps, seedDemoProviders } from './demo-seed/seed-demo-providers.js';
import { parseSeedInput, seedRefusal } from './demo-seed/seed-input.js';

const readStdin = async () => {
  let text = '';
  for await (const chunk of process.stdin) text += String(chunk);
  return text.trim();
};

const main = async () => {
  const refusal = seedRefusal(process.env);
  if (refusal) throw new Error(refusal);
  const code = process.env.VERIFICATION_DEV_CODE!;
  const owners = parseSeedInput(await readStdin());

  // Its own copy of the API on a free local port: the seed takes the same HTTP steps as an Owner.
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  try {
    await app.listen(0, '127.0.0.1');
    const results = await seedDemoProviders({ baseUrl: await app.getUrl(), owners, codeFor: () => code, ...inProcessSteps(app) });
    for (const r of results) process.stdout.write(`${r.key}: ${r.created ? 'created' : 'already there'}, ${r.status}, ${r.name ?? '(no name)'}, ${r.orgId}\n`);
  } finally {
    await app.close();
  }
};

main().then(
  () => process.exit(0),
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  },
);
