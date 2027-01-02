import {
  QUOTE_BRIEF_FILES_MAX,
  QUOTE_MAX_DAYS,
  QUOTE_NOTES_MAX,
  QUOTE_PROJECT_NAME_MAX,
  localized,
  type BookingAddress,
  type BriefFieldDefinition,
  type CreateQuoteRequest,
  type EditQuoteBriefRequest,
  type SavedAddress,
} from '@sernus/contracts';
import { isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, MAX_FONT_SCALE, Text, TopBar, useTextScale } from '@sernus/mobile-ui';
import { colors, formatRupiah, nativeFontFamily, radius, spacing, typeScale } from '@sernus/ui-tokens';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View, type KeyboardTypeOptions } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { LineIcon } from '@/components/line-icon';
import { LocationSheet } from '@/components/location-chip';
import { useBooking, useEditBrief, useRequestQuote, useUploadPhoto } from '@/hooks/use-booking';
import { useNow } from '@/hooks/use-now';
import { useCategories, usePickedAddress, useProviderProfile } from '@/hooks/use-providers';
import { fullDate } from '@/utils/booking-dates';
import { proofFileOf } from '@/utils/payment-proof';
import { problemOf } from '@/utils/problem';
import { briefAnswersOf, digitsOf, quoteDateRange } from '@/utils/quote-form';

import { AddressSection } from '../book/address-section';
import { FilesSection, discardCopy, type BriefFile } from './files-section';
import { StartDateSheet } from './start-date-sheet';

/* eslint-disable @typescript-eslint/no-require-imports */
// Loaded when tapped, so a dev build made before it was added still opens (decided 2027-02-16).
const documentPicker = async (): Promise<typeof import('expo-document-picker')> => require('expo-document-picker');
/* eslint-enable @typescript-eslint/no-require-imports */

/** C06 Request a quote (a named quote service) or Request a custom quote (no service). */
export function RequestQuoteScreen({ providerId, serviceId }: { providerId: string; serviceId?: string }) {
  const picked = usePickedAddress();
  const profile = useProviderProfile(providerId, null);
  const categories = useCategories();
  if (!profile.data || !categories.data || !picked.ready) return <Loading failed={profile.isError} onRetry={() => void profile.refetch()} />;
  const p = profile.data;
  const service = p.services.find((s) => s.id === serviceId && s.serviceType === 'quote');
  const fields = categories.data.find((c) => c.id === p.categoryId)?.briefFields ?? [];
  return (
    <QuoteForm
      mode={{ kind: 'new', providerId, serviceId: service?.id ?? null }}
      providerName={p.name}
      timeZone={p.timeZone}
      service={service && service.serviceType === 'quote' ? { title: service.title, priceFrom: service.priceFrom, noticeDays: service.minimumNoticeDays } : null}
      fields={fields}
      savedAddresses={picked.addresses}
      initial={{ projectName: '', startDate: null, days: 1, address: picked.address ? { kind: 'saved', address: picked.address } : null, answers: {}, budgetMin: '', budgetMax: '', notes: '', files: [] }}
      onPickAddress={picked.pick}
    />
  );
}

/** C06 Edit your request: the brief again, while the provider hasn't sent a quote. */
export function EditRequestScreen({ id }: { id: string }) {
  const booking = useBooking(id);
  const b = booking.data;
  const picked = usePickedAddress();
  const profile = useProviderProfile(b?.provider.orgId ?? '', null, { enabled: !!b });
  const categories = useCategories();
  if (!b || !b.brief || !profile.data || !categories.data || !picked.ready) return <Loading failed={booking.isError || profile.isError} onRetry={() => void booking.refetch()} />;
  const p = profile.data;
  const brief = b.brief;
  const service = p.services.find((s) => s.id === b.service.id && s.serviceType === 'quote');
  const fields = categories.data.find((c) => c.id === p.categoryId)?.briefFields ?? [];
  return (
    <QuoteForm
      mode={{ kind: 'edit', bookingId: b.id, version: b.version, custom: brief.custom }}
      providerName={b.provider.name ?? p.name}
      timeZone={p.timeZone}
      service={brief.custom ? null : { title: b.service.title, priceFrom: service?.serviceType === 'quote' ? service.priceFrom : null, noticeDays: service?.serviceType === 'quote' ? service.minimumNoticeDays : 0 }}
      fields={fields}
      savedAddresses={picked.addresses}
      initial={{
        projectName: brief.projectName ?? '',
        startDate: brief.startDate,
        days: brief.days,
        address: { kind: 'current', address: b.address },
        answers: Object.fromEntries(Object.entries(brief.answers).map(([k, v]) => [k, String(v)])),
        budgetMin: brief.budget?.min != null ? String(brief.budget.min) : '',
        budgetMax: brief.budget?.max != null ? String(brief.budget.max) : '',
        notes: b.notes ?? '',
        files: brief.fileIds.map((mediaId, i) => ({ key: mediaId, kind: 'saved' as const, mediaId, index: i + 1 })),
      }}
      onPickAddress={picked.pick}
    />
  );
}

function Loading({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
      {failed ? (
        <View style={styles.problem}>
          <FormBanner tone="problem" message={t('quote.loadFailed')} />
          <Button variant="secondary" label={t('quote.tryAgain')} onPress={onRetry} />
        </View>
      ) : (
        <ActivityIndicator color={colors.brand.primary} />
      )}
    </View>
  );
}

type Place = { kind: 'saved'; address: SavedAddress } | { kind: 'current'; address: BookingAddress };

interface Values {
  projectName: string;
  startDate: string | null;
  days: number;
  address: Place | null;
  answers: Record<string, string>;
  budgetMin: string;
  budgetMax: string;
  notes: string;
  files: BriefFile[];
}

interface QuoteFormProps {
  mode: { kind: 'new'; providerId: string; serviceId: string | null } | { kind: 'edit'; bookingId: string; version: number; custom: boolean };
  providerName: string;
  timeZone: string;
  /** The named quote service; null for a custom request. */
  service: { title: string; priceFrom: number | null; noticeDays: number } | null;
  fields: readonly BriefFieldDefinition[];
  savedAddresses: SavedAddress[];
  initial: Values;
  onPickAddress: (id: string) => Promise<void>;
}

type Errors = Partial<Record<'projectName' | 'startDate' | 'address' | 'budget' | 'files' | `answer.${string}`, string>>;

function QuoteForm({ mode, providerName, timeZone, service, fields, savedAddresses, initial, onPickAddress }: QuoteFormProps) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale: Locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const now = useNow(false);
  const create = useRequestQuote();
  const edit = useEditBrief(mode.kind === 'edit' ? mode.bookingId : '');
  const upload = useUploadPhoto('brief_file');

  const [v, setValues] = useState<Values>(initial);
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [choosingDate, setChoosingDate] = useState(false);
  const [choosingAddress, setChoosingAddress] = useState(false);
  // One key per request the customer means to send: a retry of the same request reuses it.
  const attempt = useRef<{ body: string; key: string } | null>(null);
  // Picker copies still on the phone, deleted when the screen closes.
  const copies = useRef(new Set<string>());
  useEffect(() => {
    const left = copies.current;
    return () => left.forEach(discardCopy);
  }, []);

  const set = (changes: Partial<Values>) => setValues((old) => ({ ...old, ...changes }));
  const custom = mode.kind === 'new' ? mode.serviceId === null : mode.custom;
  const range = quoteDateRange(now, timeZone, service?.noticeDays ?? 0);
  const busy = create.isPending || edit.isPending;
  const copy = 'quote.request';

  const setFile = (key: string, changes: Partial<Extract<BriefFile, { kind: 'picked' }>>) =>
    setValues((old) => ({ ...old, files: old.files.map((f) => (f.key === key && f.kind === 'picked' ? { ...f, ...changes } : f)) }));

  const send = async (file: Extract<BriefFile, { kind: 'picked' }>, mimeType: string) => {
    try {
      const mediaId = await upload.mutateAsync({ uri: file.uri, mimeType, fileSize: file.size } as Parameters<typeof upload.mutateAsync>[0]);
      setFile(file.key, { status: 'done', mediaId });
      discardCopy(file.uri);
      copies.current.delete(file.uri);
    } catch {
      setFile(file.key, { status: 'failed' });
    }
  };
  const mimes = useRef(new Map<string, string>());

  const addFiles = async () => {
    setErrors((e) => ({ ...e, files: undefined }));
    const result = await (await documentPicker()).getDocumentAsync({ type: ['image/png', 'image/jpeg', 'application/pdf'], multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return;
    const room = QUOTE_BRIEF_FILES_MAX - v.files.length;
    const added: Extract<BriefFile, { kind: 'picked' }>[] = [];
    let problem: string | null = null;
    result.assets.forEach((asset, i) => {
      const file = proofFileOf(asset);
      if (typeof file === 'string' || i >= room) {
        discardCopy(asset.uri);
        problem = t(`${copy}.errors.${typeof file === 'string' ? file : 'tooMany'}`);
        return;
      }
      const entry = { key: `${asset.uri}-${Date.now()}-${i}`, kind: 'picked' as const, name: file.name, size: file.fileSize, uri: file.uri, status: 'uploading' as const, mediaId: null };
      copies.current.add(file.uri);
      mimes.current.set(entry.key, file.mimeType);
      added.push(entry);
    });
    if (problem) setErrors((e) => ({ ...e, files: problem! }));
    if (added.length === 0) return;
    setValues((old) => ({ ...old, files: [...old.files, ...added] }));
    added.forEach((f) => void send(f, mimes.current.get(f.key)!));
  };

  const removeFile = (key: string) => {
    const file = v.files.find((f) => f.key === key);
    if (file?.kind === 'picked') {
      discardCopy(file.uri);
      copies.current.delete(file.uri);
    }
    set({ files: v.files.filter((f) => f.key !== key) });
  };

  const retryFile = (key: string) => {
    const file = v.files.find((f) => f.key === key);
    if (file?.kind !== 'picked') return;
    setFile(key, { status: 'uploading' });
    void send(file, mimes.current.get(key) ?? 'image/jpeg');
  };

  /** What is missing or wrong, by field; empty when it can go. */
  const check = (): Errors => {
    const out: Errors = {};
    if (custom && v.projectName.trim().length < 2) out.projectName = t(`${copy}.errors.projectName`);
    if (!v.startDate) out.startDate = t(`${copy}.errors.startDate`);
    if (!v.address) out.address = t(`${copy}.errors.address`);
    for (const f of fields) {
      const typed = (v.answers[f.key] ?? '').trim();
      if (!typed) {
        if (f.required) out[`answer.${f.key}`] = t(`${copy}.errors.required`);
        continue;
      }
      if (f.type !== 'number') continue;
      const n = Number(typed.replace(/\D/g, ''));
      if (f.min !== undefined && n < f.min) out[`answer.${f.key}`] = t(`${copy}.errors.tooSmall`, { min: f.min });
      else if (f.max !== undefined && n > f.max) out[`answer.${f.key}`] = t(`${copy}.errors.tooLarge`, { max: f.max });
    }
    const min = digitsOf(v.budgetMin);
    const max = digitsOf(v.budgetMax);
    if (min !== null && max !== null && max < min) out.budget = t(`${copy}.errors.budget`);
    if (v.files.some((f) => f.kind === 'picked' && f.status !== 'done')) out.files = t(`${copy}.errors.uploading`);
    return out;
  };

  const refusal = (error: unknown): string => {
    const problem = problemOf(error);
    switch (problem?.code) {
      case 'QUOTE_DATE_NOT_OFFERED':
        return t(`${copy}.errors.dateNotOffered`);
      case 'BRIEF_INVALID':
        return t(`${copy}.errors.briefInvalid`);
      case 'FILE_INVALID':
        return t(`${copy}.errors.fileInvalid`);
      case 'SERVICE_UNAVAILABLE':
        return t(`${copy}.errors.serviceUnavailable`, { provider: providerName });
      case 'ONGOING_SERVICE':
        return t(`${copy}.errors.ongoing`, { provider: providerName });
      case 'OUT_OF_AREA':
        return t(`${copy}.errors.outOfArea`, { provider: providerName });
      case 'BRIEF_LOCKED':
        return t(`${copy}.errors.quoteSent`, { provider: providerName });
      case 'CONFLICT':
        return t(`${copy}.errors.changed`);
      case 'OFFLINE':
        return tc('auth.offline');
      default:
        return tc('auth.failed');
    }
  };

  const submit = async () => {
    const found = check();
    setErrors(found);
    setBanner(null);
    if (Object.keys(found).length > 0 || !v.startDate || !v.address) return;
    const min = digitsOf(v.budgetMin);
    const max = digitsOf(v.budgetMax);
    const place = v.address;
    const address =
      place.kind === 'saved'
        ? { savedAddressId: place.address.id }
        : { address: place.address.address, ...(place.address.details ? { details: place.address.details } : {}), lat: place.address.lat, lng: place.address.lng };
    const brief = {
      startDate: v.startDate,
      days: v.days,
      address,
      budget: min === null && max === null ? null : { min, max },
      notes: v.notes.trim() || null,
      answers: briefAnswersOf(fields, v.answers),
      fileIds: v.files.flatMap((f) => (f.kind === 'saved' ? [f.mediaId] : f.mediaId ? [f.mediaId] : [])),
    };
    try {
      if (mode.kind === 'edit') {
        const body: EditQuoteBriefRequest = { version: mode.version, ...(mode.custom ? { projectName: v.projectName.trim() } : {}), ...brief };
        await edit.mutateAsync(body);
        router.back();
        return;
      }
      const body: CreateQuoteRequest = { providerId: mode.providerId, ...(mode.serviceId ? { serviceId: mode.serviceId } : { projectName: v.projectName.trim() }), ...brief };
      const sent = JSON.stringify(body);
      if (attempt.current?.body !== sent) attempt.current = { body: sent, key: Crypto.randomUUID() };
      const booking = await create.mutateAsync({ body, key: attempt.current.key });
      router.replace({ pathname: '/quote/[id]', params: { id: booking.id } });
    } catch (error) {
      // Without an answer the request may have been made: the next Send retries with the same key.
      if (problemOf(error)?.code !== 'OFFLINE') attempt.current = null;
      setBanner(refusal(error));
    }
  };

  const serviceLine = service
    ? [service.priceFrom !== null ? t(`${copy}.from`, { price: formatRupiah(service.priceFrom) }) : t(`${copy}.customPrice`), ...(service.noticeDays > 0 ? [t(`${copy}.notice`, { count: service.noticeDays })] : [])].join(' · ')
    : t(`${copy}.customLine`, { provider: providerName });
  const title = mode.kind === 'edit' ? t(`${copy}.editTitle`) : custom ? t(`${copy}.customTitle`) : t(`${copy}.title`);
  const currentAddress: SavedAddress | null =
    v.address?.kind === 'saved' ? v.address.address : v.address ? { id: 'current', label: v.address.address.address, address: v.address.address.details ?? '', lat: v.address.address.lat, lng: v.address.address.lng, note: null, isDefault: false } : null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <TopBar title={title} backLabel={tc('auth.back')} onBack={() => router.back()} />
      </View>
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        {banner && <FormBanner tone="problem" message={banner} />}
        <View style={[styles.head, service && styles.headService]}>
          <Avatar name={providerName} size={40} />
          <View style={styles.grow}>
            <Text variant="button" weight="bold">
              {service ? service.title : t(`${copy}.custom`)}
            </Text>
            <Text variant="caption" tone="muted">
              {serviceLine}
            </Text>
          </View>
        </View>
        {mode.kind === 'edit' && (
          <View style={styles.note}>
            <Text variant="label" style={styles.noteText}>
              {t(`${copy}.editNote`, { provider: providerName })}
            </Text>
          </View>
        )}
        <Card title={t(`${copy}.project`)}>
          <Field label={t(`${copy}.projectName`)} required={custom} note={custom ? undefined : t(`${copy}.setByService`)} error={errors.projectName}>
            {custom ? (
              <Input
                label={t(`${copy}.projectName`)}
                value={v.projectName}
                onChange={(projectName) => set({ projectName })}
                placeholder={t(`${copy}.projectPlaceholder`)}
                maxLength={QUOTE_PROJECT_NAME_MAX}
              />
            ) : (
              // A named service's name can't change (the API can't rename it): locked, with why (2 Jan 2027).
              <View testID="project-locked" style={[styles.input, styles.readOnly, styles.locked]}>
                <Text tone="muted" style={styles.grow}>
                  {service?.title}
                </Text>
                <LineIcon name="lock" size={16} color={colors.grey.icon} />
              </View>
            )}
          </Field>
          <View style={styles.pair}>
            <View style={styles.grow}>
              <Field label={t(`${copy}.startDate`)} required error={errors.startDate}>
                <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.startDate`)} onPress={() => setChoosingDate(true)} style={[styles.input, errors.startDate && styles.inputError]}>
                  <Text tone={v.startDate ? 'default' : 'muted'} numberOfLines={1}>
                    {v.startDate ? fullDate(v.startDate, locale) : t(`${copy}.pickDate`)}
                  </Text>
                </Pressable>
              </Field>
            </View>
            <View style={styles.grow}>
              <Field label={t(`${copy}.days`)} required>
                <View style={[styles.input, styles.stepper]}>
                  <StepButton icon="minus" label={t(`${copy}.fewerDays`)} disabled={v.days <= 1} onPress={() => set({ days: v.days - 1 })} />
                  <Text weight="semibold">{t(`${copy}.daysValue`, { count: v.days })}</Text>
                  <StepButton icon="plus" label={t(`${copy}.moreDays`)} disabled={v.days >= QUOTE_MAX_DAYS} onPress={() => set({ days: v.days + 1 })} />
                </View>
              </Field>
            </View>
          </View>
          <AddressSection address={currentAddress} problem={errors.address ?? null} onChange={() => setChoosingAddress(true)} onAdd={() => router.push({ pathname: '/add-address', params: { pick: '1' } })} />
        </Card>
        <Card title={fields.length > 0 ? t(`${copy}.details`) : t(`${copy}.budgetOnly`)}>
          {fields.map((f) => {
            const label = localized(f.label, locale);
            return (
              <Field key={f.key} label={label} required={f.required} error={errors[`answer.${f.key}`]}>
                <Input
                  label={label}
                  value={v.answers[f.key] ?? ''}
                  onChange={(text) => set({ answers: { ...v.answers, [f.key]: f.type === 'number' ? text.replace(/\D/g, '') : text } })}
                  keyboardType={f.type === 'number' ? 'number-pad' : 'default'}
                  maxLength={f.type === 'number' ? 9 : 200}
                />
              </Field>
            );
          })}
          <Field label={t(`${copy}.budget`)} optional error={errors.budget}>
            <View style={styles.pair}>
              {/* Full amounts as typed ("Rp 40.000.000"); the form keeps the digits (C06 as built, 2 Jan 2027). */}
              <Input label={t(`${copy}.budgetFrom`)} prefix={t(`${copy}.budgetFrom`)} value={rupiahField(v.budgetMin)} onChange={(text) => set({ budgetMin: amountDigits(text) })} keyboardType="number-pad" />
              <Input label={t(`${copy}.budgetUpTo`)} prefix={t(`${copy}.budgetUpTo`)} value={rupiahField(v.budgetMax)} onChange={(text) => set({ budgetMax: amountDigits(text) })} keyboardType="number-pad" />
            </View>
          </Field>
        </Card>
        <Card title={t(`${copy}.notes`)}>
          <Field label={t(`${copy}.notesLabel`)} optional>
            <Input label={t(`${copy}.notesLabel`)} value={v.notes} onChange={(notes) => set({ notes })} placeholder={t(`${copy}.notesPlaceholder`)} multiline maxLength={QUOTE_NOTES_MAX} />
          </Field>
        </Card>
        <FilesSection files={v.files} error={errors.files ?? null} onAdd={() => void addFiles()} onRemove={removeFile} onRetry={retryFile} />
      </KeyboardAwareScrollView>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing[4] }]}>
        <Text variant="caption" tone="muted" style={styles.centered}>
          {mode.kind === 'edit' ? t(`${copy}.editFooter`, { provider: providerName }) : t(`${copy}.footer`)}
        </Text>
        <Button label={mode.kind === 'edit' ? t(`${copy}.save`) : t(`${copy}.send`)} loading={busy} disabled={busy} onPress={() => void submit()} />
      </View>
      <StartDateSheet
        open={choosingDate}
        onClose={() => setChoosingDate(false)}
        locale={locale}
        range={range}
        noticeDays={service?.noticeDays ?? 0}
        picked={v.startDate}
        onPick={(startDate) => {
          set({ startDate });
          setErrors((e) => ({ ...e, startDate: undefined }));
          setChoosingDate(false);
        }}
      />
      <LocationSheet
        open={choosingAddress}
        onClose={() => setChoosingAddress(false)}
        addresses={savedAddresses}
        pickedId={v.address?.kind === 'saved' ? v.address.address.id : null}
        onPick={async (id) => {
          const address = savedAddresses.find((a) => a.id === id);
          if (address) set({ address: { kind: 'saved', address } });
          await onPickAddress(id);
          setChoosingAddress(false);
        }}
        onAdd={() => {
          setChoosingAddress(false);
          router.push({ pathname: '/add-address', params: { pick: '1' } });
        }}
      />
    </View>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** The budget's digits, at most 10 (up to Rp 9.999.999.999). */
const amountDigits = (text: string) => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 10);
/** The budget field's text: the amount as Rupiah, or empty. */
const rupiahField = (digits: string) => (digits ? formatRupiah(Number(digits)) : '');

function Field({ label, required = false, optional = false, note, error, children }: { label: string; required?: boolean; optional?: boolean; note?: string; error?: string; children: ReactNode }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text variant="label" weight="bold">
          {label}
        </Text>
        {required ? (
          <Text variant="label" weight="bold" style={styles.star} accessibilityElementsHidden importantForAccessibility="no">
            *
          </Text>
        ) : null}
        {optional && (
          <Text variant="caption" tone="muted">
            {t('quote.request.optional')}
          </Text>
        )}
        {note && (
          <Text variant="caption" tone="muted">
            {note}
          </Text>
        )}
      </View>
      {children}
      {error && (
        <Text variant="caption" tone="danger">
          {error}
        </Text>
      )}
    </View>
  );
}

function Input({
  label,
  value,
  onChange,
  placeholder,
  keyboardType,
  maxLength,
  multiline = false,
  prefix,
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  keyboardType?: KeyboardTypeOptions;
  maxLength?: number;
  multiline?: boolean;
  /** A small caption inside the box ("From", "Up to"). */
  prefix?: string;
}) {
  const textScale = useTextScale();
  return (
    <View style={[styles.input, styles.grow, multiline && styles.multiline, prefix ? styles.withPrefix : null]}>
      {prefix && (
        <Text variant="micro" weight="semibold" tone="muted">
          {prefix}
        </Text>
      )}
      <TextInput
        allowFontScaling={textScale.allowFontScaling}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.grey.icon}
        keyboardType={keyboardType}
        maxLength={maxLength}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        style={[styles.text, multiline && styles.textMultiline, { fontSize: typeScale.label.size * textScale.scale }]}
      />
    </View>
  );
}

function StepButton({ icon, label, disabled, onPress }: { icon: 'plus' | 'minus'; label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={spacing[1]} style={styles.step}>
      <LineIcon name={icon} size={18} color={disabled ? colors.grey.disabled : colors.brand.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  problem: { gap: spacing[3], padding: spacing[4], alignSelf: 'stretch' },
  bar: { backgroundColor: colors.neutral.white },
  scroll: { padding: spacing[4], gap: spacing[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[4], borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  headService: { backgroundColor: colors.brand.primaryLight, borderColor: colors.brand.primary },
  note: { backgroundColor: colors.infoNote.bg, borderRadius: radius.card, padding: spacing[4] },
  noteText: { color: colors.infoNote.fg },
  grow: { flex: 1 },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[4] },
  field: { gap: spacing[2] },
  labelRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing[2] },
  star: { color: colors.red.solid, marginLeft: -spacing[1] },
  pair: { flexDirection: 'row', gap: spacing[3] },
  input: { minHeight: 52, borderRadius: radius.control, borderWidth: 1, borderColor: colors.grey.disabled, paddingHorizontal: spacing[3], justifyContent: 'center', backgroundColor: colors.neutral.white },
  inputError: { borderColor: colors.red.solid },
  readOnly: { backgroundColor: colors.neutral.bg },
  locked: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  withPrefix: { paddingTop: spacing[1] },
  multiline: { minHeight: 88, paddingVertical: spacing[3], justifyContent: 'flex-start' },
  text: { padding: 0, fontFamily: nativeFontFamily.regular, fontSize: typeScale.label.size, color: colors.neutral.ink },
  textMultiline: { minHeight: 64 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing[2] },
  step: { width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  bottom: { gap: spacing[3], paddingHorizontal: spacing[4], paddingTop: spacing[3], borderTopWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  centered: { textAlign: 'center' },
});
