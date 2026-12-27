import { MAX_BOOKING_SERVICES } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { addState, bookingTotal, visitHours, visitSummary, type PickedService, type StandardService } from '@/utils/booking-form';

import { SectionTitle } from './section-title';

export interface ServicesSectionProps {
  services: StandardService[];
  lines: PickedService[];
  onQuantity: (serviceId: string, quantity: number) => void;
}

/** 1. Services: each Book now service with Add, or its stepper once added; the visit's length and total under them. */
export function ServicesSection({ services, lines, onQuantity }: ServicesSectionProps) {
  const { t } = useTranslation('customer');
  const hours = visitHours(lines, services);
  const { services: count, units } = visitSummary(lines);

  const summary =
    lines.length === 0
      ? null
      : hours === null
        ? t('booking.services.summaryFullDay', { services: count })
        : units === null
          ? t('booking.services.summary', { services: count, hours })
          : t('booking.services.summaryUnits', { services: count, units, hours });

  return (
    <View style={styles.section}>
      <SectionTitle title={t('booking.services.heading')} required />
      <Text variant="caption" tone="muted">
        {t('booking.services.hint', { max: MAX_BOOKING_SERVICES })}
      </Text>
      <View style={styles.list}>
        {services.map((service) => (
          <ServiceRow key={service.id} service={service} line={lines.find((l) => l.serviceId === service.id)} state={addState(service, lines, services)} onQuantity={(q) => onQuantity(service.id, q)} />
        ))}
      </View>
      {summary === null ? (
        <Text variant="label" tone="muted">
          {t('booking.services.empty')}
        </Text>
      ) : (
        <View style={styles.summary}>
          <Text variant="label" weight="semibold" tone="muted">
            {summary}
          </Text>
          <Text variant="button" weight="bold">
            {formatRupiah(bookingTotal(lines, services))}
          </Text>
        </View>
      )}
    </View>
  );
}

interface ServiceRowProps {
  service: StandardService;
  line: PickedService | undefined;
  state: ReturnType<typeof addState>;
  onQuantity: (quantity: number) => void;
}

function ServiceRow({ service, line, state, onQuantity }: ServiceRowProps) {
  const { t } = useTranslation('customer');
  const price = formatRupiah(service.price);
  const meta =
    service.duration.kind === 'full_day'
      ? t('booking.services.metaFullDay', { price })
      : service.maxQuantity > 1
        ? t('booking.services.meta', { price, hours: service.duration.hours, max: service.maxQuantity })
        : t('booking.services.metaOne', { price, hours: service.duration.hours });
  const name = service.title;

  return (
    <View style={[styles.row, line && styles.rowPicked]}>
      <View style={styles.rowText}>
        <Text variant="button" weight="semibold">
          {name}
        </Text>
        <Text variant="caption" tone="muted">
          {meta}
        </Text>
        {state === 'otherKind' && (
          <Text variant="caption" tone="muted">
            {t('booking.services.otherKind')}
          </Text>
        )}
      </View>
      {line ? (
        <View style={styles.stepper} accessibilityLabel={t('booking.services.unitsLabel', { count: line.quantity, service: name })}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={line.quantity === 1 ? t('booking.services.removeLabel', { service: name }) : t('booking.services.fewerLabel', { service: name })}
            onPress={() => onQuantity(line.quantity - 1)}
            hitSlop={spacing[1]}
            style={styles.step}
          >
            <LineIcon name={line.quantity === 1 ? 'trash' : 'minus'} size={16} color={line.quantity === 1 ? colors.action.delete : colors.neutral.ink} strokeWidth={2.2} />
          </Pressable>
          <Text variant="button" weight="bold" style={styles.count}>
            {line.quantity}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('booking.services.moreLabel', { service: name })}
            accessibilityState={{ disabled: line.quantity >= service.maxQuantity }}
            disabled={line.quantity >= service.maxQuantity}
            onPress={() => onQuantity(line.quantity + 1)}
            hitSlop={spacing[1]}
            style={[styles.step, line.quantity < service.maxQuantity && styles.stepOn]}
          >
            <LineIcon name="plus" size={16} color={line.quantity < service.maxQuantity ? colors.brand.primary : colors.grey.disabled} strokeWidth={2.2} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('booking.services.addLabel', { service: name })}
          accessibilityState={{ disabled: state !== 'add' }}
          disabled={state !== 'add'}
          onPress={() => onQuantity(1)}
          hitSlop={spacing[1]}
          style={[styles.add, state !== 'add' && styles.addOff]}
        >
          <Text variant="body" weight="bold" style={{ color: state === 'add' ? colors.brand.primary : colors.grey.placeholder }}>
            {t('booking.services.add')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing[4], gap: spacing[1] },
  list: { gap: spacing[2], marginTop: spacing[2], marginBottom: spacing[3] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    minHeight: 64,
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[2],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  rowPicked: { backgroundColor: colors.brand.primarySoft, borderColor: colors.brand.primary },
  rowText: { flex: 1, gap: 2 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  step: { width: 32, height: 32, borderRadius: 10, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  stepOn: { borderColor: colors.brand.primary },
  count: { minWidth: 16, textAlign: 'center' },
  add: { width: 60, height: 32, borderRadius: radius.full, borderWidth: 1, borderColor: colors.brand.primary, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  addOff: { borderColor: colors.grey.disabled },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
