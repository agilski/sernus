import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { GoogleMaps } from 'expo-maps';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

export interface Point {
  latitude: number;
  longitude: number;
}

export interface MapPickerProps {
  /** Where the map opens; null while the phone's location is being found. */
  start: Point | null;
  /** The point under the pin, each time the map is moved. */
  onMove: (point: Point) => void;
  /** Show the blue dot for the phone (only when location is allowed). */
  showMyLocation: boolean;
}

/** C08 Add address map: the map moves under a fixed pin; the pin's point is the address's point. */
export function MapPicker({ start, onMove, showMyLocation }: MapPickerProps) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.frame} accessible accessibilityLabel={t('addresses.mapLabel')}>
      {start ? (
        <>
          <GoogleMaps.View
            style={StyleSheet.absoluteFill}
            cameraPosition={{ coordinates: start, zoom: 17 }}
            properties={{ isMyLocationEnabled: showMyLocation }}
            uiSettings={{ zoomControlsEnabled: false, mapToolbarEnabled: false, myLocationButtonEnabled: showMyLocation }}
            onCameraMove={({ coordinates }) => {
              if (coordinates.latitude != null && coordinates.longitude != null) onMove({ latitude: coordinates.latitude, longitude: coordinates.longitude });
            }}
          />
          <View style={styles.pin} pointerEvents="none">
            <Svg width={36} height={44} viewBox="0 0 36 44">
              <Path d="M18 43C18 43 33 27.5 33 17A15 15 0 0 0 3 17C3 27.5 18 43 18 43Z" fill={colors.brand.primary} />
              <Circle cx={18} cy={17} r={6} fill={colors.neutral.white} />
            </Svg>
          </View>
          <View style={styles.hint} pointerEvents="none">
            <Text variant="caption" weight="semibold">
              {t('addresses.moveMap')}
            </Text>
          </View>
        </>
      ) : (
        <ActivityIndicator color={colors.brand.primary} style={styles.loading} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { height: 200, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.grey.fill, borderWidth: 1, borderColor: colors.neutral.line },
  loading: { flex: 1 },
  // The pin's tip sits on the map's centre.
  pin: { position: 'absolute', left: '50%', top: '50%', marginLeft: -18, marginTop: -44 },
  hint: {
    position: 'absolute',
    bottom: spacing[3],
    alignSelf: 'center',
    backgroundColor: colors.neutral.white,
    borderRadius: radius.full,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[1],
  },
});
