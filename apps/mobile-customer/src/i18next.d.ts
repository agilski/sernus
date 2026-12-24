import type { Messages } from '@sernus/i18n';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'customer';
    resources: Pick<Messages, 'common' | 'customer'>;
  }
}
