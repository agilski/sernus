import { BottomSheet as ExpoBottomSheet, RNHostView, type BottomSheetProps } from '@expo/ui';
import { View } from 'react-native';

/**
 * @expo/ui's BottomSheet with its React Native content hosted in an RNHostView. On Android the sheet
 * is Jetpack Compose in its own window: without the host, the content draws but taps inside it never
 * reach React Native (Log out, Cancel and every chip did nothing). Use this, never the one from
 * @expo/ui (a test checks).
 */
export function BottomSheet({ children, ...props }: BottomSheetProps) {
  return (
    <ExpoBottomSheet {...props}>
      <RNHostView matchContents={{ vertical: true }}>
        <View>{children}</View>
      </RNHostView>
    </ExpoBottomSheet>
  );
}
