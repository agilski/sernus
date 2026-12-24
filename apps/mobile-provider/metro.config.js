// Expo's default Metro config, through Sentry's wrapper: it adds the debug ids that tie each bundle to
// its uploaded source map, and reports errors caught by Expo Router's per-route ErrorBoundary exports.
// https://docs.expo.dev/guides/customizing-metro/
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname, {
  autoWrapExpoRouterErrorBoundary: true,
  // We don't ship Expo web, and every option lives in code (mobile-core's sentryOptions), not a file.
  includeWebReplay: false,
  includeWebFeedback: false,
  optionsFile: false,
});
