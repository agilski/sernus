import { act } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

/** Runs `check` with the phone's text size set to `fontScale`, then puts it back. */
export async function atFontScale(fontScale: number, check: () => void): Promise<void> {
  const window = Dimensions.get('window');
  const screen = Dimensions.get('screen');
  await act(async () => Dimensions.set({ window: { ...window, fontScale }, screen: { ...screen, fontScale } }));
  try {
    check();
  } finally {
    await act(async () => Dimensions.set({ window, screen }));
  }
}
