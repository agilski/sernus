/**
 * Makes the two sample providers on staging (an AC business and a Massage business, both live), so the
 * apps have someone to book and chat with before the provider app exists:
 *
 *   railway variable set DEMO_SEED_OWNERS --stdin -s @sernus/api   (the JSON piped in; redeploys)
 *   railway ssh -s @sernus/api -- node dist/demo-seed-cli.js
 *   railway variable delete DEMO_SEED_OWNERS -s @sernus/api
 *
 * Takes the Owner logins ({"ac":{"phone","password"},"massage":{…}}) from DEMO_SEED_OWNERS, or as one
 * line on stdin locally (railway ssh forwards no stdin); never as arguments. Prints only keys, ids, names
 * and statuses. Runs only where VERIFICATION_DEV_CODE is set (never production). A second run leaves existing providers alone.
 */
import { createInterface } from 'node:readline';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { inProcessSteps, seedDemoProviders } from './demo-seed/seed-demo-providers.js';
import { ownerLoginsText, parseSeedInput, seedRefusal } from './demo-seed/seed-input.js';

/** The first line of stdin (not the end of input: a terminal or ssh session may never send it). */
const readLine = async () => {
  const lines = createInterface({ input: process.stdin });
  try {
    for await (const line of lines) return line;
    return '';
  } finally {
    lines.close();
  }
};

const main = async () => {
  const refusal = seedRefusal(process.env);
  if (refusal) throw new Error(refusal);
  const code = process.env.VERIFICATION_DEV_CODE!;
  const owners = parseSeedInput(await ownerLoginsText(process.env, readLine));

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
