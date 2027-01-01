import { BANK_NAMES, type PaymentMethod, type SubmitPaymentRequest } from '@sernus/contracts';
import { Button, FormBanner, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { useOnline } from '@sernus/mobile-core';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import { onlineManager } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { useBooking, usePaymentScreen, useSubmitPayment, useUploadPhoto } from '@/hooks/use-booking';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { problemOf } from '@/utils/problem';
import { accountGroups, proofFileOf, proofSize, type ProofFile } from '@/utils/payment-proof';

import { DetailSkeleton } from '../booking-detail/detail-skeleton';

/** The picked proof and how its upload stands; `waiting` while there is no connection. */
interface Proof {
  file: ProofFile;
  status: 'waiting' | 'uploading' | 'uploaded' | 'failed';
  mediaId: string | null;
}

/**
 * Clipboard, the document picker and the media library are native modules added on 2027-02-16: they
 * load when their button is tapped, so a dev build made before then still opens (only they fail).
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const clipboard = async (): Promise<typeof import('expo-clipboard')> => require('expo-clipboard');
const documentPicker = async (): Promise<typeof import('expo-document-picker')> => require('expo-document-picker');
const mediaLibrary = async (): Promise<typeof import('expo-media-library')> => require('expo-media-library');
/* eslint-enable @typescript-eslint/no-require-imports */

/** Deletes the picker's copy of a receipt (kept in the app's cache): no copy stays on the phone once it isn't needed. */
const discard = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // Already gone.
  }
};

/** The API's refusals, in the customer's words. */
const REFUSALS: Record<string, 'paymentOpen' | 'underReview' | 'changed'> = {
  PAYMENT_OPEN: 'paymentOpen',
  CONFLICT: 'paymentOpen',
  PAYMENT_UNDER_REVIEW: 'underReview',
  INVOICE_NOT_DUE: 'changed',
  METHOD_NOT_OFFERED: 'changed',
  NOT_FOR_CASH: 'changed',
  ONLY_FOR_CASH: 'changed',
  PROOF_REQUIRED: 'changed',
  PROOF_NOT_ALLOWED: 'changed',
  INVALID_PROOF: 'changed',
  PAYMENT_DECIDED: 'changed',
};

/**
 * C03 Payment: the amount, the methods the business takes, then where to pay (bank account with Copy,
 * the QRIS code with Save QR code, or the cash steps), the proof for a transfer or QRIS, and Submit
 * proof / I paid in cash. Without a connection the picked proof waits and goes by itself once it is
 * back, while the app stays open (owner decided 2027-02-16).
 */
export function PaymentScreenView({ id }: { id: string }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const online = useOnline();
  const payment = usePaymentScreen(id);
  const booking = useBooking(id);
  const profile = useProviderProfile(booking.data?.provider.orgId ?? '', null, { enabled: !!booking.data });
  const categories = useCategories().data ?? [];
  const upload = useUploadPhoto('payment_proof');
  const submit = useSubmitPayment(id);

  const [picked, setPicked] = useState<PaymentMethod | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrNote, setQrNote] = useState<{ tone: 'info' | 'problem'; message: string } | null>(null);
  // Send once the connection is back (a proof picked or Submit tapped while offline).
  const [queued, setQueued] = useState(false);
  const [sending, setSending] = useState(false);
  const uploading = useRef<{ uri: string; promise: Promise<string> } | null>(null);
  const keyOf = useRef<{ body: string; key: string } | null>(null);
  // The proof on screen, for deleting its copy when the screen closes.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    shown.current = proof?.file.uri ?? null;
  });
  useEffect(
    () => () => {
      if (shown.current) discard(shown.current);
    },
    [],
  );

  const screenData = payment.data;
  const methods = screenData?.methods ?? [];
  const method: PaymentMethod | null = picked && methods.includes(picked) ? picked : (methods[0] ?? null);
  const skeleton = useShowSkeleton(!screenData && !(payment.isError && !payment.isFetching));

  const startUpload = (file: ProofFile): Promise<string> => {
    if (uploading.current?.uri === file.uri) return uploading.current.promise;
    setProof({ file, status: 'uploading', mediaId: null });
    const promise = upload.mutateAsync(file).then(
      (mediaId) => {
        setProof((p) => (p?.file.uri === file.uri ? { ...p, status: 'uploaded', mediaId } : p));
        return mediaId;
      },
      (error: unknown) => {
        uploading.current = null;
        setProof((p) => (p?.file.uri === file.uri ? { ...p, status: 'failed' } : p));
        throw error;
      },
    );
    uploading.current = { uri: file.uri, promise };
    // The screen shows a failed upload on the proof; Submit reports it if tapped.
    promise.catch(() => {});
    return promise;
  };

  const send = async () => {
    if (!method || sending) return;
    if (method !== 'cash' && !proof) {
      setProofError(t('payment.errors.proofRequired'));
      return;
    }
    setBanner(null);
    // The live value: the back-online listener runs before the screen has re-rendered.
    if (!onlineManager.isOnline()) {
      setQueued(true);
      return;
    }
    setSending(true);
    try {
      const body: SubmitPaymentRequest = method === 'cash' ? { method } : { method, proofMediaId: proof!.mediaId ?? (await startUpload(proof!.file)) };
      // One key per payment the customer means to send: a retry of the same one is answered once.
      const text = JSON.stringify(body);
      if (keyOf.current?.body !== text) keyOf.current = { body: text, key: Crypto.randomUUID() };
      await submit.mutateAsync({ body, key: keyOf.current.key });
      if (proof) discard(proof.file.uri);
      shown.current = null;
      router.back();
    } catch (error) {
      const code = problemOf(error)?.code ?? 'FAILED';
      if (code === 'OFFLINE') setQueued(true);
      else if (code === 'UPLOAD_FAILED' || code === 'UPLOAD_REJECTED') setProofError(t('payment.errors.uploadFailed'));
      else setBanner(REFUSALS[code] ? t(`payment.errors.${REFUSALS[code]}`) : tc('auth.failed'));
    } finally {
      setSending(false);
    }
  };

  // Back online: send what waited (the latest state's send, through a ref the subscription reads).
  const resume = useRef<() => void>(() => {});
  useEffect(() => {
    resume.current = () => {
      if (!queued) return;
      setQueued(false);
      void send();
    };
  });
  useEffect(() => onlineManager.subscribe((isOnline) => isOnline && resume.current()), []);

  const choose = async () => {
    setProofError(null);
    let result: Awaited<ReturnType<Awaited<ReturnType<typeof documentPicker>>['getDocumentAsync']>>;
    try {
      result = await (await documentPicker()).getDocumentAsync({ type: ['image/png', 'image/jpeg', 'application/pdf'], copyToCacheDirectory: true });
    } catch {
      setProofError(tc('auth.failed'));
      return;
    }
    if (result.canceled || !result.assets[0]) return;
    const file = proofFileOf(result.assets[0]);
    if (file === 'wrongType' || file === 'tooBig') {
      discard(result.assets[0].uri);
      setProofError(t(`payment.errors.${file}`));
      return;
    }
    if (proof) discard(proof.file.uri);
    uploading.current = null;
    if (onlineManager.isOnline()) void startUpload(file);
    else {
      setProof({ file, status: 'waiting', mediaId: null });
      setQueued(true);
    }
  };

  const remove = () => {
    if (proof) discard(proof.file.uri);
    uploading.current = null;
    setProof(null);
    setQueued(false);
  };

  const copyAccount = async (number: string) => {
    try {
      await (await clipboard()).setStringAsync(number);
    } catch {
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const saveQr = async (url: string) => {
    setQrNote(null);
    try {
      const { Asset, requestPermissionsAsync } = await mediaLibrary();
      const permission = await requestPermissionsAsync(true);
      if (!permission.granted) {
        setQrNote({ tone: 'problem', message: t('payment.scan.noPermission') });
        return;
      }
      const file = await File.downloadFileAsync(url, new File(Paths.cache, `sernus-qris-${Date.now()}.png`));
      await Asset.create(file.uri);
      file.delete();
      setQrNote({ tone: 'info', message: t('payment.scan.saved') });
    } catch {
      setQrNote({ tone: 'problem', message: t('payment.scan.saveFailed') });
    }
  };

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/bookings'));

  if (!screenData || !method) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <TopBar title={t('payment.title')} backLabel={tc('auth.back')} onBack={back} />
        {payment.isError && !payment.isFetching ? (
          <View style={styles.problem}>
            <FormBanner tone="problem" message={t('payment.loadFailed')} />
            <Button variant="secondary" label={t('payment.tryAgain')} onPress={() => void payment.refetch()} />
          </View>
        ) : skeleton ? (
          <DetailSkeleton />
        ) : null}
      </View>
    );
  }

  const providerName = booking.data?.provider.name ?? profile.data?.name ?? '';
  const doer = categories.find((c) => c.id === profile.data?.categoryId)?.doerTitle ?? 'technician';
  const doerWord = t(`bookingDetail.doer.${doer}`);
  const operator = booking.data?.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`);
  const waiting = !online && queued;
  const bank = screenData.bank;
  const qris = screenData.qris;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('payment.title')} backLabel={tc('auth.back')} onBack={back} />
      {!online && (
        <View style={styles.offline}>
          <LineIcon name="wifiOff" size={18} color={colors.neutral.white} />
          <Text variant="caption" tone="inverse" style={styles.grow}>
            {t('payment.offline.bar')}
          </Text>
        </View>
      )}
      <ScrollView contentContainerStyle={styles.scroll}>
        {banner && <FormBanner tone="problem" message={banner} />}

        <View style={styles.card}>
          <Text variant="label" tone="muted">
            {t(`payment.amount.${method}`)}
          </Text>
          <Text variant="titleLg" weight="bold">
            {formatRupiah(screenData.amount)}
          </Text>
          <Text variant="caption" tone="muted">
            {t('payment.paidDirect')}
          </Text>
        </View>

        <View style={styles.card}>
          <Text variant="bodyLg" weight="bold">
            {t('payment.method')}
          </Text>
          <View accessibilityRole="radiogroup" style={styles.methods}>
            {methods.map((m) => {
              const on = m === method;
              const title = t(`payment.methods.${m}.title`);
              const hint = t(`payment.methods.${m}.hint`, { doer: doerWord });
              return (
                <Pressable
                  key={m}
                  accessibilityRole="radio"
                  accessibilityLabel={`${title}, ${hint}`}
                  accessibilityState={{ checked: on }}
                  onPress={() => setPicked(m)}
                  style={[styles.method, on && styles.methodOn]}
                >
                  <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
                  <View style={styles.grow}>
                    <Text weight="bold">{title}</Text>
                    <Text variant="caption" tone="muted">
                      {hint}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        {method === 'bank_transfer' && bank && (
          <View style={styles.card}>
            <Text variant="bodyLg" weight="bold">
              {t('payment.transfer.title')}
            </Text>
            <Field label={t('payment.transfer.bank')} value={BANK_NAMES[bank.bank]} />
            <View style={styles.accountRow}>
              <View style={styles.grow}>
                <Field label={t('payment.transfer.account')} value={accountGroups(bank.accountNumber)} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('payment.transfer.copy')} onPress={() => void copyAccount(bank.accountNumber)} style={styles.copy}>
                <Text variant="label" weight="bold" tone="brand">
                  {copied ? t('payment.transfer.copied') : t('payment.transfer.copy')}
                </Text>
              </Pressable>
            </View>
            <Field label={t('payment.transfer.name')} value={bank.accountHolder} />
          </View>
        )}

        {method === 'qris' && qris && (
          <View style={styles.card}>
            <Text variant="bodyLg" weight="bold">
              {t('payment.scan.title')}
            </Text>
            <Image source={qris.url} accessibilityLabel={t('payment.scan.code', { provider: providerName })} accessible style={styles.qr} contentFit="contain" />
            <View style={styles.center}>
              <Text weight="bold">{providerName}</Text>
              <Text variant="caption" tone="muted">
                {t('payment.scan.hint')}
              </Text>
            </View>
            {qrNote && <FormBanner tone={qrNote.tone} message={qrNote.message} />}
            <Button variant="secondary" size="md" label={t('payment.scan.save')} onPress={() => void saveQr(qris.url)} />
          </View>
        )}

        {method === 'cash' && (
          <View style={styles.card}>
            <Text variant="bodyLg" weight="bold">
              {t('payment.cash.title')}
            </Text>
            <Text tone="muted">{t('payment.cash.body', { name: operator, doer: doerWord })}</Text>
          </View>
        )}

        {method !== 'cash' && (
          <View style={styles.card}>
            <Text variant="bodyLg" weight="bold">
              {t(`payment.proof.title.${method}`)}
            </Text>
            {proof ? (
              <ProofRow proof={proof} waitingLabel={t('payment.offline.chip')} onRemove={remove} onRetry={() => void startUpload(proof.file).catch(() => {})} />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t(`payment.proof.upload.${method}`)}, ${t('payment.proof.hint')}`}
                onPress={() => void choose()}
                style={styles.drop}
              >
                <LineIcon name="upload" size={22} color={colors.brand.primary} />
                <Text weight="bold" tone="brand">
                  {t(`payment.proof.upload.${method}`)}
                </Text>
                <Text variant="caption" tone="muted">
                  {t('payment.proof.hint')}
                </Text>
              </Pressable>
            )}
            {proofError && (
              <Text variant="caption" style={styles.error}>
                {proofError}
              </Text>
            )}
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing[3] }]}>
        {waiting ? (
          <>
            <Text variant="caption" tone="muted" style={styles.center}>
              {t('payment.offline.note')}
            </Text>
            <Button label={t('payment.offline.waiting')} disabled onPress={() => {}} />
          </>
        ) : (
          <Button label={method === 'cash' ? t('payment.paidCash') : t('payment.submit')} loading={sending} disabled={!screenData.canPay} onPress={() => void send()} />
        )}
      </View>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.field}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <Text weight="bold">{value}</Text>
    </View>
  );
}

/** C03 Payment – Proof added: the file, its size and how the upload stands, with Remove. */
function ProofRow({ proof, waitingLabel, onRemove, onRetry }: { proof: Proof; waitingLabel: string; onRemove: () => void; onRetry: () => void }) {
  const { t } = useTranslation('customer');
  const size = t('payment.proof.size', { size: proofSize(proof.file.fileSize) });
  const isImage = proof.file.mimeType.startsWith('image/');
  return (
    <View style={styles.proof}>
      <View style={styles.thumb}>
        {isImage ? <Image source={proof.file.uri} style={StyleSheet.absoluteFill} contentFit="cover" /> : <LineIcon name="file" size={24} color={colors.brand.primary} />}
      </View>
      <View style={styles.grow}>
        <Text weight="bold" numberOfLines={1}>
          {proof.file.name}
        </Text>
        {proof.status === 'waiting' ? (
          <View style={styles.chip}>
            <LineIcon name="clock" size={14} color={colors.grey.slate} />
            <Text variant="caption" weight="semibold" style={{ color: colors.grey.slate }}>
              {waitingLabel}
            </Text>
          </View>
        ) : (
          <Text variant="caption" tone="muted">
            {t(`payment.proof.${proof.status}`, { size })}
          </Text>
        )}
      </View>
      {proof.status === 'failed' ? (
        <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={spacing[2]}>
          <Text variant="label" weight="bold" tone="brand">
            {t('payment.proof.retry')}
          </Text>
        </Pressable>
      ) : null}
      {proof.status !== 'waiting' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('payment.proof.remove')} onPress={onRemove} hitSlop={spacing[2]}>
          <Text variant="label" weight="bold" style={styles.remove}>
            {t('payment.proof.remove')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  problem: { padding: spacing[4], gap: spacing[3] },
  offline: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3], backgroundColor: colors.grey.slate },
  scroll: { padding: spacing[4], gap: spacing[3] },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  grow: { flex: 1 },
  center: { alignItems: 'center', textAlign: 'center' },
  methods: { gap: spacing[2] },
  method: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], borderRadius: radius.control, borderWidth: 1, borderColor: colors.neutral.line },
  methodOn: { borderColor: colors.brand.primary, borderWidth: 2, backgroundColor: colors.brand.primarySoft },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.grey.border, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.brand.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary },
  field: { gap: 2 },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  copy: { backgroundColor: colors.brand.primaryLight, borderRadius: radius.control, paddingHorizontal: spacing[4], paddingVertical: spacing[2] },
  qr: { width: 200, height: 200, alignSelf: 'center' },
  drop: { alignItems: 'center', gap: spacing[1], paddingVertical: spacing[4], borderRadius: radius.control, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.brand.primary },
  proof: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3], borderRadius: radius.control, borderWidth: 1, borderColor: colors.neutral.line },
  thumb: { width: 56, height: 56, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing[1], marginTop: spacing[1], backgroundColor: colors.grey.fill, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2 },
  remove: { color: colors.red.text },
  error: { color: colors.red.text },
  footer: { paddingHorizontal: spacing[4], paddingTop: spacing[3], gap: spacing[2], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
});
