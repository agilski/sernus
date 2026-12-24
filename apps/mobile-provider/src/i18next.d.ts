import type { Messages } from '@sernus/i18n';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'provider';
    resources: Pick<Messages, 'common' | 'provider'>;
  }
}
