import { CHAT_TEXT_MAX } from '@sernus/contracts';
import { FormBanner, MAX_FONT_SCALE, Text, useTextScale } from '@sernus/mobile-ui';
import { colors, radius, spacing, typeScale } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, TextInput, View } from 'react-native';

import { Checkbox } from '@/components/checkbox';
import { Sheet, type SheetAction } from '@/components/sheet';

/** Why Accept was refused, for the sheet's red box (C06 2 – Accept quote – Day taken, Newer quote). */
export type AcceptProblem =
  | { kind: 'daysTaken'; days: string[] }
  | { kind: 'stale' }
  | { kind: 'expired' }
  | { kind: 'provider' }
  | { kind: 'banned' }
  | { kind: 'message'; text: string };

export interface AcceptSheetProps {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  providerName: string;
  /** The deposit as "Rp 15.750.000", or null without one. */
  deposit: string | null;
  terms: string;
  problem: AcceptProblem | null;
  onAccept: () => void;
  onChat: () => void;
  onViewLatest: () => void;
}

/**
 * C06 Accept this quote?: what accepting does, the terms checkbox (unticked; the button stays grey until
 * it is ticked), and when the API refuses, why in a red box with the way on (Chat, View latest quote).
 */
export function AcceptSheet({ open, onClose, busy, providerName: provider, deposit, terms, problem, onAccept, onChat, onViewLatest }: AcceptSheetProps) {
  const { t } = useTranslation('customer');
  const [agreed, setAgreed] = useState(false);
  const copy = 'quote.accept';
  const acceptLabel = deposit ? t('quote.actions.acceptPay') : t('quote.actions.accept');
  const box = problem ? boxOf(problem) : null;

  let main: SheetAction | undefined = { label: acceptLabel, disabled: !agreed, loading: busy, onPress: onAccept };
  if (problem?.kind === 'daysTaken') main = { label: t('bookingDetail.actions.chatProvider', { provider }), onPress: onChat };
  else if (problem?.kind === 'stale') main = { label: t(`${copy}.viewLatest`), onPress: onViewLatest };
  else if (problem && problem.kind !== 'message') main = undefined;

  function boxOf(p: AcceptProblem): { title: string; body: string } | null {
    switch (p.kind) {
      case 'daysTaken': {
        const dates = p.days.join(', ');
        return { title: t(`${copy}.errors.daysTakenTitle`, { count: p.days.length, dates }), body: t(`${copy}.errors.daysTakenBody`, { provider, dates }) };
      }
      case 'stale':
        return { title: t(`${copy}.errors.staleTitle`), body: t(`${copy}.errors.staleBody`, { provider }) };
      case 'expired':
        return { title: t(`${copy}.errors.expiredTitle`), body: t(`${copy}.errors.expiredBody`, { provider }) };
      case 'provider':
        return { title: t(`${copy}.errors.providerTitle`), body: t(`${copy}.errors.providerBody`, { provider }) };
      case 'banned':
        return { title: t(`${copy}.errors.bannedTitle`), body: t(`${copy}.errors.bannedBody`) };
      case 'message':
        return null;
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t(`${copy}.title`)}
      body={deposit ? t(`${copy}.bodyDeposit`, { amount: deposit, provider }) : t(`${copy}.bodyNoDeposit`, { provider })}
      main={main}
      other={{ label: t(`${copy}.back`) }}
    >
      <Checkbox label={t(`${copy}.terms`, { terms })} checked={agreed} onChange={setAgreed} disabled={!!problem && problem.kind !== 'message'} />
      {problem?.kind === 'message' && <FormBanner tone="problem" message={problem.text} />}
      {box && (
        <View accessibilityRole="alert" style={styles.problem}>
          <Text weight="bold" style={styles.problemText}>
            {box.title}
          </Text>
          <Text variant="label" style={styles.problemText}>
            {box.body}
          </Text>
        </View>
      )}
    </Sheet>
  );
}

/** Why the changes didn't go: a phone number or link in the text (ask first), or a message for a banner. */
export type ChangesProblem = { kind: 'contact' } | { kind: 'message'; text: string };

export interface ChangesSheetProps {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  /** The sheet's text, with the provider and until when the quote stays open. */
  body: string;
  text: string;
  onChangeText: (text: string) => void;
  problem: ChangesProblem | null;
  /** `confirmContact` after the customer chose Send anyway. */
  onSend: (confirmContact: boolean) => void;
}

/**
 * C06 Request changes: what to change goes to the chat with the provider as a message (owner decided
 * 2027-02-16). A phone number or link asks first, as the chat does ("Keep payments and contact in Sernus").
 */
export function ChangesSheet({ open, onClose, busy, body, text, onChangeText, problem, onSend }: ChangesSheetProps) {
  const { t } = useTranslation('customer');
  const textScale = useTextScale();
  const copy = 'quote.changes';
  const contact = problem?.kind === 'contact';
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t(`${copy}.title`)}
      body={body}
      main={{ label: contact ? t(`${copy}.sendAnyway`) : t(`${copy}.send`), disabled: !text.trim(), loading: busy, onPress: () => onSend(contact) }}
      other={{ label: t(`${copy}.cancel`) }}
    >
      <View style={styles.field}>
        <TextInput
          allowFontScaling={textScale.allowFontScaling}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          value={text}
          onChangeText={onChangeText}
          placeholder={t(`${copy}.label`)}
          placeholderTextColor={colors.grey.icon}
          accessibilityLabel={t(`${copy}.label`)}
          multiline
          maxLength={CHAT_TEXT_MAX}
          textAlignVertical="top"
          style={[styles.input, { fontSize: typeScale.body.size * textScale.scale }]}
        />
      </View>
      {contact && <FormBanner tone="info" message={t(`${copy}.contact`)} />}
      {problem?.kind === 'message' && <FormBanner tone="problem" message={problem.text} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  problem: { backgroundColor: colors.tone.problem.bg, borderRadius: radius.card, padding: spacing[3], gap: spacing[1] },
  problemText: { color: colors.tone.problem.text },
  field: { borderWidth: 1, borderColor: colors.neutral.line, borderRadius: radius.card, padding: spacing[3], minHeight: 64 },
  input: { color: colors.neutral.ink, padding: 0, minHeight: 40 },
});
