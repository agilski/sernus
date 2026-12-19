/**
 * The Sernus terms templates the quote builder offers (P03, 12.2). The provider picks one and can
 * edit it; the text then belongs to their quote (provider-written, not translated).
 *
 * PLACEHOLDERS: the owner provides the wording (decided 2026-12-30). Replace the bodies below.
 */
export const QUOTE_TERMS_TEMPLATES: { template: 'flexible' | 'standard' | 'strict'; body: string }[] = [
  { template: 'flexible', body: '[Placeholder] Flexible cancellation and refund terms: Sernus will provide this text.' },
  { template: 'standard', body: '[Placeholder] Standard cancellation and refund terms: Sernus will provide this text.' },
  { template: 'strict', body: '[Placeholder] Strict cancellation and refund terms: Sernus will provide this text.' },
];
