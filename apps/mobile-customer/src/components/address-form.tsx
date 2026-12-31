import { MAX_SAVED_ADDRESSES, type SavedAddress } from '@sernus/contracts';
import { Button, FormBanner, Text, TextField, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Checkbox } from '@/components/checkbox';
import { MapPicker, type Point } from '@/components/map-picker';
import { Sheet } from '@/components/sheet';
import { useAddAddress, useDeleteAddress, useSavedAddresses, useUpdateAddress } from '@/hooks/use-addresses';
import { usePickedAddress } from '@/hooks/use-providers';
import { placeAddress } from '@/utils/place-address';
import { problemOf } from '@/utils/problem';

/** Where the map opens when the phone's location isn't allowed or found: Bekasi, the launch city. */
export const BEKASI: Point = { latitude: -6.2383, longitude: 106.9756 };

const LABELS = ['home', 'office', 'other'] as const;
type LabelKind = (typeof LABELS)[number];

/** How long the map rests before the pin's address is looked up. */
const SETTLE_MS = 400;

/**
 * C08 Saved Addresses / Add address and Edit address. Adding: the map starts at the phone's location
 * (or Bekasi with the Location off line), and the phone's geocoder fills the address until the
 * customer types in it. Editing: the form starts from the saved address and keeps its text when the
 * pin moves; the default's box is locked; Delete address asks first.
 */
export function AddressForm({ editing, pickAfterSave = false }: { editing?: SavedAddress; pickAfterSave?: boolean }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const saved = useSavedAddresses();
  const add = useAddAddress();
  const update = useUpdateAddress();
  const remove = useDeleteAddress();
  const { pick } = usePickedAddress();

  const savedPoint = editing ? { latitude: editing.lat, longitude: editing.lng } : null;
  const startKind: LabelKind = !editing ? 'home' : editing.label === t('addresses.labels.home') ? 'home' : editing.label === t('addresses.labels.office') ? 'office' : 'other';

  const [start, setStart] = useState<Point | null>(savedPoint);
  const [located, setLocated] = useState(false);
  /** Add address only: location isn't allowed; `canAskAgain` false sends Turn on location to the settings. */
  const [locationOff, setLocationOff] = useState<{ canAskAgain: boolean } | null>(null);
  const [pin, setPin] = useState<Point>(savedPoint ?? BEKASI);
  const [address, setAddress] = useState(editing?.address ?? '');
  const [kind, setKind] = useState<LabelKind>(startKind);
  const [labelName, setLabelName] = useState(startKind === 'other' ? (editing?.label ?? '') : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [makeDefault, setMakeDefault] = useState(editing?.isDefault ?? false);
  const [checked, setChecked] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // A saved address is the customer's own text: moving the pin doesn't replace it.
  const typed = useRef(editing !== undefined);
  const pinRef = useRef<Point>(savedPoint ?? BEKASI);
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

  /** Moves the map to the phone's location when it's allowed; says Location is off otherwise. */
  const locate = async (ask: () => Promise<Location.LocationPermissionResponse>) => {
    const permission = await ask().catch(() => null);
    if (!permission?.granted) {
      setLocationOff({ canAskAgain: permission?.canAskAgain ?? true });
      return null;
    }
    setLocationOff(null);
    setLocated(true);
    const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
    return position ? { latitude: position.coords.latitude, longitude: position.coords.longitude } : null;
  };

  const startAt = (point: Point) => {
    movePin(point);
    setStart(point);
    void lookUp(point);
  };

  useEffect(() => {
    if (editing) return;
    let active = true;
    void (async () => {
      const point = await locate(() => Location.requestForegroundPermissionsAsync());
      if (active) startAt(point ?? BEKASI);
    })();
    return () => {
      active = false;
      clearTimeout(settle.current);
    };
    // Runs once, on mount: where the map opens (an edited address never changes under the form; the route remounts it by key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const turnOnLocation = async () => {
    if (locationOff && !locationOff.canAskAgain) return void Linking.openSettings();
    const point = await locate(() => Location.requestForegroundPermissionsAsync());
    if (point) startAt(point);
  };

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
  const isFirst = !editing && saved.data?.length === 0;
  const failed = add.error ?? update.error ?? remove.error;
  const problem = problemOf(failed);
  const banner = problem
    ? problem.code === 'ADDRESS_LIMIT'
      ? t('addresses.limit', { max: MAX_SAVED_ADDRESSES })
      : problem.code === 'OFFLINE'
        ? tc('auth.offline')
        : tc('auth.failed')
    : null;
  // Deleting the default: the API makes the newest other address the default; the list is default first, then newest.
  const next = editing?.isDefault ? saved.data?.find((a) => a.id !== editing.id) : undefined;

  const save = () => {
    setChecked(true);
    if (!address.trim() || !label) return;
    const details = { label, address: address.trim(), lat: pin.latitude, lng: pin.longitude };
    const done = { onSuccess: () => router.back() };
    if (editing) {
      update.mutate({ id: editing.id, body: { ...details, note: note.trim() || null, ...(makeDefault && !editing.isDefault && { makeDefault: true }) } }, done);
    } else {
      add.mutate(
        { ...details, ...(note.trim() && { note: note.trim() }), ...(makeDefault && !isFirst && { makeDefault: true }) },
        {
          onSuccess: async (created) => {
            if (pickAfterSave) await pick(created.id);
            router.back();
          },
        },
      );
    }
  };

  const deleteIt = () => {
    if (!editing) return;
    remove.mutate(editing.id, {
      onSuccess: () => {
        setConfirmDelete(false);
        router.back();
      },
      onError: () => setConfirmDelete(false),
    });
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={editing ? t('addresses.editTitle') : t('addresses.addTitle')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {banner && <FormBanner tone="problem" message={banner} />}
        <View style={styles.map}>
          <MapPicker start={start} onMove={onMapMove} showMyLocation={located} />
          {locationOff && (
            <View style={styles.locationOff}>
              <Text variant="caption" tone="muted">
                {t('addresses.locationOff')}
              </Text>
              <Pressable accessibilityRole="button" onPress={() => void turnOnLocation()} hitSlop={spacing[2]}>
                <Text variant="caption" weight="bold" tone="brand">
                  {t('addresses.turnOnLocation')}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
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
        {editing ? (
          <Checkbox
            label={t('addresses.makeDefault')}
            checked={makeDefault}
            onChange={setMakeDefault}
            disabled={editing.isDefault}
            helper={editing.isDefault ? t('addresses.defaultLocked') : undefined}
          />
        ) : (
          saved.data && !isFirst && <Checkbox label={t('addresses.makeDefault')} checked={makeDefault} onChange={setMakeDefault} />
        )}
        {editing && (
          <Pressable accessibilityRole="button" onPress={() => setConfirmDelete(true)} hitSlop={spacing[2]} style={styles.delete}>
            <Text variant="button" weight="semibold" style={styles.deleteText}>
              {t('addresses.delete')}
            </Text>
          </Pressable>
        )}
      </KeyboardAwareScrollView>
      <View style={[styles.foot, { paddingBottom: insets.bottom + spacing[4] }]}>
        <Button label={editing ? t('addresses.saveChanges') : t('addresses.save')} onPress={save} loading={add.isPending || update.isPending} />
      </View>
      {editing && (
        <Sheet
          open={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          title={t('addresses.deleteTitle', { label: editing.label })}
          body={next ? t('addresses.deleteBodyDefault', { next: next.label }) : t('addresses.deleteBody')}
          main={{ label: t('addresses.delete'), onPress: deleteIt, variant: 'danger', loading: remove.isPending }}
          other={{ label: t('addresses.cancel') }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { padding: spacing[5], gap: spacing[5] },
  map: { gap: spacing[2] },
  locationOff: { gap: spacing[1] },
  labels: { gap: spacing[2] },
  chips: { flexDirection: 'row', gap: spacing[2] },
  chip: { height: 36, paddingHorizontal: spacing[4], borderRadius: radius.full, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  chipTextOn: { color: colors.neutral.white },
  delete: { alignSelf: 'flex-start' },
  deleteText: { color: colors.red.text },
  foot: { backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingHorizontal: spacing[5], paddingTop: spacing[4] },
});
