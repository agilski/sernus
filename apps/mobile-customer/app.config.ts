import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json plus what must stay out of git: the Google Maps key for Android (Add address map), set as
 * the EAS environment variable GOOGLE_MAPS_ANDROID_API_KEY and limited in Google Cloud to this app's
 * package and signing certificates. Without it the map shows blank, and everything else works.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    config: {
      ...config.android?.config,
      googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_API_KEY },
    },
  },
});
