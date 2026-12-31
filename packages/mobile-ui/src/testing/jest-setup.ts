import { Dimensions } from 'react-native';
import { i18n } from './i18n.js';

// React Native's Jest setup fakes a phone with text at 2x; tests start at the normal size (the app caps
// text at 1.5x, see MAX_FONT_SCALE in @sernus/mobile-ui), and a test that wants big text sets it.
Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 }, screen: { ...Dimensions.get('screen'), fontScale: 1 } });

// One English i18next instance for the components' tests, like the apps set up theirs.
void i18n;
