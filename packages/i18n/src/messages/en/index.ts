import { admin } from './admin.js';
import { common } from './common.js';
import { customer } from './customer.js';
import { provider } from './provider.js';

/** English, the source language: other locales translate these keys exactly. */
export const en = { common, customer, provider, admin } as const;
