import { Button, FormBanner, Text, TextField, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Checkbox } from '@/components/checkbox';
import { MapPicker, type Point } from '@/components/map-picker';
import { useAddAddress, useSavedAddresses } from '@/hooks/use-addresses';
import { placeAddress } from '@/utils/place-address';
import { problemOf } from '@/utils/problem';

/** Where the map opens when the phone's location isn't allowed or found: Bekasi, the launch city. */
export const BEKASI: Point = { latitude: -6.2383, longitude: 106.9756 };

const LABELS = ['home', 'office', 'other'] as const;
type LabelKind = (typeof LABELS)[number];

/** How long the map rests before the pin's address is looked up. */
const SETTLE_MS = 400;

/**
 * C08 Saved Addresses / Add address: move the map under the pin (it starts at the phone's location),
 * the phone's geocoder fills the address until the customer types in it, then label, note, default.
 */
export function AddAddressScreen() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const saved = useSavedAddresses();
  const add = useAddAddress();

  const [start, setStart] = useState<Point | null>(null);
  const [located, setLocated] = useState(false);
  const [pin, setPin] = useState<Point>(BEKASI);
  const [address, setAddress] = useState('');
  const [kind, setKind] = useState<LabelKind>('home');
  const [labelName, setLabelName] = useState('');
  const [note, setNote] = useState('');
  const [makeDefault, setMakeDefault] = useState(false);
  const [checked, setChecked] = useState(false);
  const typed = useRef(false);
  const pinRef = useRef<Point>(BEKASI);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const lookUp = async (point: Point) => {
    if (typed.current) return;
    const [place] = await Location.reverseGeocodeAsync(point).catch(() => []);
    const line = placeAddress(place);
    // A later move or the customer's typing wins over this answer.
    if (line && !typed.current && pinRef.current === point) setAddress(line);
  };

  const movePin = (point: Point) => {
    pinRef.current = point;
    setPin(point);
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      let point = BEKASI;
      const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (permission?.granted) {
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
        if (position) point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        if (active) setLocated(true);
      }
      if (!active) return;
      movePin(point);
      setStart(point);
      void lookUp(point);
    })();
    return () => {
      active = false;
      clearTimeout(settle.current);
    };
    // Runs once: where the map opens.
  }, []);

  const onMapMove = (point: Point) => {
    const last = pinRef.current;
    if (last.latitude === point.latitude && last.longitude === point.longitude) return;
    movePin(point);
    clearTimeout(settle.current);
    settle.current = setTimeout(() => void lookUp(point), SETTLE_MS);
  };

  const label = kind === 'other' ? labelName.trim() : t(`addresses.labels.${kind}`);
  const addressError = checked && !address.trim() ? t('addresses.addressRequired') : undefined;
  const labelError = checked && kind === 'other' && !labelName.trim() ? t('addresses.labelNameRequired') : undefined;
  const isFirst = saved.data?.length === 0;
  const problem = problemOf(add.error);
  const banner = problem ? (problem.code === 'ADDRESS_LIMIT' ? t('addresses.limit') : problem.code === 'OFFLINE' ? tc('auth.offline') : tc('auth.failed')) : null;

  const save = () => {
    setChecked(true);
    if (!address.trim() || !label) return;
    add.mutate(
      {
        label,
        address: address.trim(),
        lat: pin.latitude,
        lng: pin.longitude,
        ...(note.trim() && { note: note.trim() }),
        ...(makeDefault && !isFirst && { makeDefault: true }),
      },
      { onSuccess: () => router.back() },
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('addresses.addTitle')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {banner && <FormBanner tone="problem" message={banner} />}
        <MapPicker start={start} onMove={onMapMove} showMyLocation={located} />
        <View style={styles.labels}>
          <Text variant="label" weight="semibold">
            {t('addresses.labelHeading')}
          </Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {LABELS.map((option) => {
              const on = kind === option;
              return (
                <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setKind(option)} style={[styles.chip, on && styles.chipOn]}>
                  <Text variant="label" weight="semibold" style={on ? styles.chipTextOn : undefined}>
                    {t(`addresses.labels.${option}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {kind === 'other' && (
          <TextField label={t('addresses.labelName')} placeholder={t('addresses.labelNamePlaceholder')} value={labelName} onChangeText={setLabelName} error={labelError} maxLength={50} />
        )}
        <TextField
          label={t('addresses.addressLabel')}
          value={address}
          onChangeText={(text) => {
            typed.current = true;
            setAddress(text);
          }}
          error={addressError}
          maxLength={500}
          autoComplete="street-address"
          textContentType="fullStreetAddress"
        />
        <TextField label={t('addresses.noteLabel')} value={note} onChangeText={setNote} helper={t('addresses.noteHelper')} maxLength={200} />
        {saved.data && !isFirst && <Checkbox label={t('addresses.makeDefault')} checked={makeDefault} onChange={setMakeDefault} />}
      </ScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + spacing[4] }]}>
        <Button label={t('addresses.save')} onPress={save} loading={add.isPending} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { padding: spacing[5], gap: spacing[5] },
  labels: { gap: spacing[2] },
  chips: { flexDirection: 'row', gap: spacing[2] },
  chip: { height: 36, paddingHorizontal: spacing[4], borderRadius: radius.full, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  chipTextOn: { color: colors.neutral.white },
  foot: { backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingHorizontal: spacing[5], paddingTop: spacing[4] },
});
