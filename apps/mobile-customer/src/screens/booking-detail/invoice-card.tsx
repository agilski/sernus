import type { InvoiceView } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { fullDate } from '@/utils/booking-dates';

/** The chip beside "Final invoice": how the invoice stands (C03 5 Waiting, 5e, 5f, 6). */
export type InvoiceChip = 'notReady' | 'cashConfirmed' | 'cashReview' | 'paid';

export interface InvoiceCardProps {
  /** null while the provider prepares it (5 Finished – Waiting for the invoice). */
  invoice: InvoiceView | null;
  chip: InvoiceChip | null;
  providerName: string;
  /** The day the job was marked Finished (YYYY-MM-DD), when warranties start. */
  finishedOn: string | null;
  locale: Locale;
}

/**
 * C03 5 Final invoice, read-only for the customer: "1 × AC cleaning" lines, Subtotal, the Sernus admin
 * fee (struck through and "Free" while waived), Total with the admin fee note under it, then the
 * warranties folded behind Show.
 */
export function InvoiceCard({ invoice, chip, providerName, finishedOn, locale }: InvoiceCardProps) {
  const { t } = useTranslation('customer');
  const [warrantyOpen, setWarrantyOpen] = useState(false);
  const copy = 'bookingDetail.invoice';

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyLg" weight="bold" style={styles.grow}>
          {t(`${copy}.title`)}
        </Text>
        {chip ? (
          <View style={[styles.chip, chip === 'paid' && styles.chipPaid]}>
            <Text variant="caption" weight="semibold" style={{ color: chip === 'paid' ? colors.tone.done.text : colors.grey.slate }}>
              {t(`${copy}.${chip}`)}
            </Text>
          </View>
        ) : null}
      </View>

      {!invoice ? (
        <Text variant="label" tone="muted">
          {t(`${copy}.notReadyBody`, { provider: providerName })}
        </Text>
      ) : (
        <>
          {invoice.lines.map((line, i) => (
            <Row key={i} label={t(`${copy}.line`, { qty: line.qty, description: line.description })} value={formatRupiah(line.amount)} />
          ))}
          <Row label={t(`${copy}.subtotal`)} value={formatRupiah(invoice.subtotal)} />
          <View style={styles.row}>
            <Text tone="muted" style={styles.grow}>
              {t(`${copy}.adminFee`)}
            </Text>
            {invoice.adminFeeWaived ? (
              <>
                <Text tone="muted" style={styles.struck}>
                  {formatRupiah(invoice.adminFee)}
                </Text>
                <Text weight="semibold" tone="brand">
                  {t(`${copy}.free`)}
                </Text>
              </>
            ) : (
              <Text>{formatRupiah(invoice.adminFeeCharged)}</Text>
            )}
          </View>
          <View style={styles.rule} />
          <View style={styles.row}>
            <Text weight="bold" style={styles.grow}>
              {t(`${copy}.total`)}
            </Text>
            <Text variant="title" weight="bold">
              {formatRupiah(invoice.total)}
            </Text>
          </View>
          <Text variant="caption" tone="muted">
            {invoice.adminFeeWaived ? t(`${copy}.feeWaived`) : t(`${copy}.feeCharged`, { amount: formatRupiah(invoice.adminFeeCharged) })}
          </Text>

          {invoice.warranties.length > 0 ? (
            <View style={styles.fold}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t(`${copy}.warranty`)}, ${warrantyOpen ? t(`${copy}.hide`) : t(`${copy}.show`)}`}
                accessibilityState={{ expanded: warrantyOpen }}
                onPress={() => setWarrantyOpen(!warrantyOpen)}
                style={styles.foldHead}
              >
                <LineIcon name="shield" size={18} color={colors.brand.primary} />
                <Text variant="button" weight="bold" style={styles.grow}>
                  {t(`${copy}.warranty`)}
                </Text>
                <Text variant="label" weight="semibold" tone="brand">
                  {warrantyOpen ? t(`${copy}.hide`) : t(`${copy}.show`)}
                </Text>
                <View style={warrantyOpen ? styles.flipped : undefined}>
                  <LineIcon name="chevronDown" size={14} color={colors.brand.primary} />
                </View>
              </Pressable>
              {warrantyOpen ? (
                <View style={styles.foldBody}>
                  {finishedOn ? (
                    <Text variant="caption" tone="muted">
                      {t(`${copy}.warrantyFrom`, { provider: providerName, date: fullDate(finishedOn, locale) })}
                    </Text>
                  ) : null}
                  {invoice.warranties.map((w, i) => (
                    <View key={i} style={styles.warranty}>
                      <LineIcon name="shield" size={20} color={colors.brand.primary} />
                      <View style={styles.warrantyText}>
                        <Text weight="bold">{w.title}</Text>
                        <Text variant="caption" tone="muted">
                          {w.covered}
                        </Text>
                        <Text variant="caption" weight="semibold" style={styles.covers}>
                          {t(`${copy}.warrantyFor`, { service: w.serviceTitle, date: fullDate(w.endsOn, locale) })}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text tone="muted" style={styles.grow}>
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

/** "Questions about this invoice?" (or "…the work?" before it is sent) with the chat with the business (owner decided 2027-02-16: one "Chat with {provider}"). */
export function QuestionsCard({ title, chatLabel, onChat }: { title: string; chatLabel: string; onChat: () => void }) {
  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {title}
      </Text>
      <Button variant="secondary" label={chatLabel} onPress={onChat} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  grow: { flex: 1 },
  chip: { backgroundColor: colors.grey.fill, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
  chipPaid: { backgroundColor: colors.tone.done.bg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  struck: { textDecorationLine: 'line-through' },
  rule: { height: 1, backgroundColor: colors.neutral.line },
  fold: { borderTopWidth: 1, borderColor: colors.neutral.line, paddingTop: spacing[3] },
  foldHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], minHeight: 32 },
  flipped: { transform: [{ rotate: '180deg' }] },
  foldBody: { marginTop: spacing[2], gap: spacing[2] },
  warranty: { flexDirection: 'row', gap: spacing[3], backgroundColor: colors.neutral.bg, borderRadius: radius.control, padding: spacing[3] },
  warrantyText: { flex: 1, gap: 2 },
  covers: { color: colors.brand.eggshellDeep },
});
