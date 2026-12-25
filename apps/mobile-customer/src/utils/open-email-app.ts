import { Linking, Platform } from 'react-native';

const FLAG_ACTIVITY_NEW_TASK = 0x10000000;

/**
 * Opens the phone's email app at its inbox (Check your email). Android: the APP_EMAIL launcher
 * category through expo-intent-launcher, loaded lazily so a build without that native module
 * still falls back; iOS: Mail. Falls back to `mailto:`, which opens a new message.
 */
export async function openEmailApp(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      // Required lazily: a build made before this module was added has no native side, and importing it would throw at start.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { startActivityAsync } = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
      await startActivityAsync('android.intent.action.MAIN', { category: 'android.intent.category.APP_EMAIL', flags: FLAG_ACTIVITY_NEW_TASK });
      return;
    } catch {
      // No email app, or a build without the module: try mailto below.
    }
  }
  try {
    await Linking.openURL(Platform.OS === 'ios' ? 'message:' : 'mailto:');
  } catch {
    // Nothing can open it: the screen still says where the link went.
  }
}
