/**
 * Sernus admin command (there is no admin sign-up):
 *
 *   node dist/admin-cli.js create --email you@sernus.id --name "Your name"
 *
 * Asks for the password twice in a hidden prompt (never an argument, so it stays out of shell
 * history and process lists) and stores only its hash. On Railway: `railway ssh -s @sernus/api`,
 * then run it there. Locally: `pnpm --filter @sernus/api admin:create -- --email … --name …`.
 */
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { NestFactory } from '@nestjs/core';
import { AdminPassword, Email } from '@sernus/contracts';
import { AppModule } from './app.module.js';
import { CreateAdminUseCase } from './modules/identity/application/create-admin.use-case.js';

/** A typed line with nothing echoed (terminal), or the next line of piped input. */
const lines = process.stdin.isTTY ? null : createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const readSecret = async (prompt: string): Promise<string> => {
  process.stdout.write(prompt);
  if (lines) {
    const next = await lines.next();
    process.stdout.write('\n');
    return next.done ? '' : next.value;
  }
  process.stdin.setRawMode(true);
  process.stdin.setEncoding('utf8');
  process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => {
      process.stdin.off('data', onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return (finish(), resolve(value));
        if (ch === '\u0003') return (finish(), reject(new Error('Cancelled')));
        value = ch === '\u007f' || ch === '\b' ? value.slice(0, -1) : value + ch;
      }
    };
    process.stdin.on('data', onData);
  });
};

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const main = async () => {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { email: { type: 'string' }, name: { type: 'string' } } });
  if (positionals[0] !== 'create') fail('Usage: admin-cli create --email <email> --name <name>');
  const email = Email.safeParse(values.email ?? '');
  if (!email.success) fail('Give a valid --email');
  const name = (values.name ?? '').trim() || fail('Give a --name');

  const password = await readSecret('Password (12+ characters): ');
  if (!AdminPassword.safeParse(password).success) fail('The password needs 12 to 128 characters');
  if ((await readSecret('Same password again: ')) !== password) fail('The passwords differ');

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const { adminId } = await app.get(CreateAdminUseCase, { strict: false }).execute({ email: email.data!, name: name!, password });
    process.stdout.write(`Admin created: ${adminId}\n`);
  } finally {
    await app.close();
  }
};

main().then(
  () => process.exit(0),
  (error: unknown) => fail(error instanceof Error ? error.message : String(error)),
);
