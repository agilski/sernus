import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Optional here so `prisma generate` works without a database (fresh clone, CI).
    // Migrations and the app itself require DATABASE_URL.
    url: process.env.DATABASE_URL ?? '',
  },
});
