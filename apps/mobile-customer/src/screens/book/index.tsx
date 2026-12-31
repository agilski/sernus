import type { CreateBookingRequest } from '@sernus/contracts';
import { MAX_BOOKING_QUANTITY } from '@sernus/contracts';
import { isLocale } from '@sernus/i18n';
import { Button, FormBanner, MAX_FONT_SCALE, Text, TopBar, useTextScale } from '@sernus/mobile-ui';
import { colors, formatRupiah, nativeFontFamily, radius, spacing, typeScale } from '@sernus/ui-tokens';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { LocationSheet } from '@/components/location-chip';
import { useBookingAvailability, useCreateBooking } from '@/hooks/use-booking';
import { usePickedAddress, useProviderProfile } from '@/hooks/use-providers';
import { bookingTotal, dayOpenFor, setQuantity, visitHours, type PickedService, type StandardService } from '@/utils/booking-form';
import { problemOf } from '@/utils/problem';

import { AddressSection } from './address-section';
import { DateTimeSection } from './date-time-section';
import { PhotoSection, type PhotoState } from './photo-section';
import { SectionTitle } from './section-title';
import { ServicesSection } from './services-section';
import { SummarySheet, type SummarySheetProps } from './summary-sheet';

type Reviewed = Pick<SummarySheetProps, 'date' | 'startsAt' | 'endsAt' | 'hours' | 'address' | 'lines' | 'total'>;

const HOUR_MS = 3_600_000;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export interface BookScreenProps {
  providerId: string;
  /** The service row the customer tapped on the profile; Book now starts empty. */
  serviceId?: string;
}

/**
 * C03 Booking / Form: services (1–5, back to back), date and start time, the saved address, notes
 * and a photo; Review Booking opens the summary sheet, and Submit Booking sends it and opens Booking sent.
 */
export function BookScreen({ providerId, serviceId }: BookScreenProps) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const textScale = useTextScale();
  const picked = usePickedAddress();
  const profile = useProviderProfile(providerId, picked.address?.id ?? null, { enabled: picked.ready });
  const create = useCreateBooking();

  const [chosenLines, setLines] = useState<PickedService[] | null>(null);
  const [chosenDate, setDate] = useState<string | null>(null);
  const [chosenStart, setStart] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [photo, setPhoto] = useState<PhotoState>({ status: 'none' });
  const [takenTime, setTakenTime] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  // What the summary shows, frozen at Review: the lists refresh after Submit (the booked time is no
  // longer free), and the sheet must stay until its tick opens Booking sent.
  const [review, setReview] = useState<Reviewed | null>(null);
  const [choosingAddress, setChoosingAddress] = useState(false);
  // One key per booking the customer means to send: a retry of the same booking reuses it.
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const created = useRef<string | null>(null);

  const services = (profile.data?.services ?? []).filter((s): s is StandardService => s.serviceType === 'standard');
  const lines = chosenLines ?? (serviceId && services.some((s) => s.id === serviceId) ? [{ serviceId, quantity: 1 }] : []);
  const hours = visitHours(lines, services);
  const availability = useBookingAvailability(providerId, hours, { enabled: !!profile.data });
  const days = availability.data?.days ?? [];
  const timeZone = availability.data?.timeZone ?? profile.data?.timeZone ?? 'Asia/Jakarta';
  const date = chosenDate ?? days.find(dayOpenFor)?.date ?? null;
  const day = days.find((d) => d.date === date);
  // A start the visit no longer fits (services changed) is dropped.
  const start = chosenStart && day?.slots.some((s) => s.start === chosenStart) ? chosenStart : null;
  const total = bookingTotal(lines, services);
  const address = picked.address;

  if (!profile.data) {
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        {profile.isError ? (
          <View style={styles.problem}>
            <FormBanner tone="problem" message={t('providerProfile.loadFailed')} />
            <Button variant="secondary" label={t('providerProfile.tryAgain')} onPress={() => void profile.refetch()} />
          </View>
        ) : (
          <ActivityIndicator color={colors.brand.primary} />
        )}
      </View>
    );
  }

  const p = profile.data;
  const outOfArea = p.servesAddress === false ? t('booking.errors.outOfArea', { provider: p.name }) : null;
  const ongoing = p.ongoing ? t('booking.errors.ongoing', { provider: p.name }) : null;
  const timeReady = hours === null ? !!day && dayOpenFor(day) : !!start;
  const canReview = lines.length > 0 && timeReady && !!address && !outOfArea && !ongoing && photo.status !== 'uploading';

  // The visit as the summary shows it: a full-day visit runs from opening to closing.
  const startsAt = hours === null ? (day?.slots[0]?.start ?? null) : start;
  const endsAt =
    startsAt === null
      ? null
      : hours === null
        ? new Date(Date.parse(startsAt) + (day?.hours ? (minutes(day.hours.closes) - minutes(day.hours.opens)) * 60_000 : 0)).toISOString()
        : new Date(Date.parse(startsAt) + hours * HOUR_MS).toISOString();

  const changeLines = (next: PickedService[]) => {
    setLines(next);
    setBanner(null);
  };

  const pickStart = (at: string) => {
    setStart(at);
    setTakenTime(null);
    setBanner(null);
  };

  const refusal = (error: unknown): string => {
    const problem = problemOf(error);
    const serviceName = () => services.find((s) => s.id === problem?.details.serviceId)?.title;
    switch (problem?.code) {
      case 'SLOT_TAKEN': {
        const time = day?.slots.find((s) => s.start === start)?.time ?? '';
        setTakenTime(time);
        setStart(null);
        void availability.refetch();
        return t('booking.when.takenBanner', { time });
      }
      case 'SLOT_NOT_OFFERED':
        setStart(null);
        void availability.refetch();
        return t('booking.errors.notOffered');
      case 'ONGOING_SERVICE':
        return t('booking.errors.ongoing', { provider: p.name });
      case 'OUT_OF_AREA':
        return t('booking.errors.outOfArea', { provider: p.name });
      case 'SERVICE_UNAVAILABLE': {
        const name = serviceName();
        return name ? t('booking.errors.unavailable', { service: name }) : t('booking.errors.unavailableAny');
      }
      case 'QUANTITY_TOO_HIGH':
        return t('booking.errors.tooMany', { service: serviceName() ?? '', max: Number(problem.details.max ?? MAX_BOOKING_QUANTITY) });
      case 'PHOTO_INVALID':
        return t('booking.errors.photo');
      case 'OFFLINE':
        return tc('auth.offline');
      default:
        return tc('auth.failed');
    }
  };

  const submit = async (): Promise<boolean> => {
    if (!address || !date) return false;
    const body: CreateBookingRequest = {
      services: lines,
      ...(hours === null ? { date } : { start: start! }),
      address: { savedAddressId: address.id },
      ...(notes.trim() && { notes: notes.trim() }),
      ...(photo.status === 'ready' && { photoMediaId: photo.mediaId }),
    };
    const sent = JSON.stringify(body);
    if (attempt.current?.body !== sent) attempt.current = { body: sent, key: Crypto.randomUUID() };
    try {
      const booking = await create.mutateAsync({ body, key: attempt.current.key, providerName: p.name });
      created.current = booking.id;
      return true;
    } catch (error) {
      // Without an answer the booking may have been made: the next Submit retries with the same key.
      if (problemOf(error)?.code !== 'OFFLINE') attempt.current = null;
      setBanner(refusal(error));
      // Let the circle grow back into the button, then show the form with the banner.
      setTimeout(() => setReviewing(false), 250);
      return false;
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <TopBar title={t('booking.title', { provider: p.name })} backLabel={tc('auth.back')} onBack={() => router.back()} />
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        {(banner ?? ongoing ?? outOfArea) && <FormBanner tone="problem" message={(banner ?? ongoing ?? outOfArea)!} />}
        <View style={styles.sheet}>
          <ServicesSection services={services} lines={lines} onQuantity={(id, q) => changeLines(setQuantity(lines, id, q, services))} />
          <Tear />
          <DateTimeSection
            days={days}
            locale={locale}
            loading={availability.isPending}
            failed={availability.isError}
            onRetry={() => void availability.refetch()}
            hours={lines.length === 0 ? 0 : hours}
            date={date}
            onDate={(d) => {
              setDate(d);
              setStart(null);
              setTakenTime(null);
            }}
            start={start}
            onStart={pickStart}
            taken={takenTime !== null}
          />
          <Tear />
          <AddressSection
            address={address}
            problem={outOfArea ? t('booking.address.outsideArea', { provider: p.name }) : null}
            onChange={() => setChoosingAddress(true)}
            onAdd={() => router.push({ pathname: '/add-address', params: { pick: '1' } })}
          />
          <Tear />
          <View style={styles.section}>
            <SectionTitle title={t('booking.notes.heading')} />
            <TextInput
              allowFontScaling={textScale.allowFontScaling}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              value={notes}
              onChangeText={setNotes}
              placeholder={t('booking.notes.placeholder')}
              placeholderTextColor={colors.grey.icon}
              accessibilityLabel={t('booking.notes.heading')}
              multiline
              maxLength={1000}
              textAlignVertical="top"
              style={[styles.notes, { fontSize: typeScale.label.size * textScale.scale }]}
            />
          </View>
          <Tear />
          <PhotoSection onChange={setPhoto} />
        </View>
      </KeyboardAwareScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing[4] }]}>
        <View style={styles.total}>
          <Text variant="caption" tone="muted">
            {t('booking.total')}
          </Text>
          <Text variant="h2" weight="bold">
            {formatRupiah(total)}
          </Text>
        </View>
        <View style={styles.review}>
          <Button
            label={t('booking.review')}
            disabled={!canReview}
            onPress={() => {
              if (!address || !date || !startsAt || !endsAt) return;
              setReview({ date, startsAt, endsAt, hours, address, lines, total });
              setReviewing(true);
            }}
          />
        </View>
      </View>
      {review && (
        <SummarySheet
          open={reviewing}
          onClose={() => setReviewing(false)}
          locale={locale}
          timeZone={timeZone}
          {...review}
          services={services}
          onSubmit={submit}
          onDone={() => created.current && router.replace({ pathname: '/booking-sent/[id]', params: { id: created.current } })}
        />
      )}
      <LocationSheet
        open={choosingAddress}
        onClose={() => setChoosingAddress(false)}
        addresses={picked.addresses}
        pickedId={address?.id ?? null}
        onPick={async (id) => {
          await picked.pick(id);
          setChoosingAddress(false);
          setBanner(null);
        }}
        onAdd={() => {
          setChoosingAddress(false);
          router.push({ pathname: '/add-address', params: { pick: '1' } });
        }}
      />
    </View>
  );
}

/** The dashed line with half circles cut into both edges between the form's sections. */
function Tear() {
  return (
    <View style={styles.tear} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.notch, styles.notchLeft]} />
      <View style={styles.tearLine} />
      <View style={[styles.notch, styles.notchRight]} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  problem: { gap: spacing[3], padding: spacing[4], alignSelf: 'stretch' },
  bar: { backgroundColor: colors.neutral.white },
  scroll: { padding: spacing[4], gap: spacing[3] },
  sheet: { borderRadius: radius.card + 4, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  section: { padding: spacing[4], gap: spacing[2] },
  notes: {
    minHeight: 80,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.grey.disabled,
    paddingHorizontal: spacing[3],
    paddingVertical: spacing[3],
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.label.size,
    color: colors.neutral.ink,
  },
  tear: { height: 18, flexDirection: 'row', alignItems: 'center' },
  tearLine: { flex: 1, borderTopWidth: 1, borderStyle: 'dashed', borderColor: colors.neutral.line },
  notch: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.neutral.bg },
  notchLeft: { marginLeft: -9 },
  notchRight: { marginRight: -9 },
  bottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[4],
    paddingHorizontal: spacing[4],
    paddingTop: spacing[4],
    borderTopWidth: 1,
    borderTopColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  total: { flex: 1 },
  review: { flex: 1 },
});
