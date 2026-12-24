import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Loads src/i18n/request.ts (locale and messages per request).
const withNextIntl = createNextIntlPlugin();

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// Source maps go to Sentry only from a deploy build that has SENTRY_AUTH_TOKEN (with SENTRY_ORG and
// SENTRY_PROJECT, read from the environment); they are then removed from the output, so browsers never
// get them. Local and CI builds have no token and talk to Sentry not at all.
const uploading = Boolean(process.env.SENTRY_AUTH_TOKEN);

export default withSentryConfig(withNextIntl(nextConfig), {
  silent: !process.env.CI,
  telemetry: false,
  sourcemaps: { upload: uploading, delete: true },
  release: { create: uploading, finalize: uploading },
  suppressOnRouterTransitionStartWarning: true,
});
