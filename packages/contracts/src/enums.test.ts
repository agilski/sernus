import { describe, expect, it } from 'vitest';
import { PaymentMethod } from './billing.js';
import { LAUNCH_CATEGORIES, ServiceType } from './catalog.js';
import { ApiError } from './common.js';
import { ProviderAccessErrorCode, ProviderMemberRole, ProviderOrgStatus } from './roles.js';

describe('provider roles', () => {
  it('are owner, admin and operator', () => {
    expect(ProviderMemberRole.options).toEqual(['owner', 'admin', 'operator']);
  });

  it('a staff account outside any team gets its own 403 code', () => {
    expect(ProviderAccessErrorCode.options).toEqual(['NOT_A_MEMBER', 'FORBIDDEN']);
  });
});

describe('provider org status', () => {
  it('covers the Sernus review flow and suspension', () => {
    expect(ProviderOrgStatus.options).toEqual([
      'draft',
      'in_review',
      'changes_requested',
      'rejected',
      'live',
      'suspended',
    ]);
  });
});

describe('payment methods', () => {
  it('include cash next to bank transfer and QRIS', () => {
    expect(PaymentMethod.options).toEqual(['bank_transfer', 'qris', 'cash']);
  });
});

describe('catalog', () => {
  it('launches with AC, Stove, Massage and Event Organizer', () => {
    expect(LAUNCH_CATEGORIES).toEqual(['ac', 'stove', 'massage', 'event_organizer']);
  });

  it('has standard and quote service types', () => {
    expect(ServiceType.options).toEqual(['standard', 'quote']);
  });
});

describe('ApiError', () => {
  it('parses the one error body every endpoint returns', () => {
    const body = {
      error: {
        code: 'CONFLICT',
        message: 'This booking was just updated by Siti',
        requestId: 'req-1',
        details: { changedBy: { name: 'Siti' } },
      },
    };
    expect(ApiError.parse(body)).toEqual(body);
  });

  it('carries field issues for validation errors', () => {
    const body = {
      error: { code: 'VALIDATION_FAILED', message: 'Check the highlighted fields', issues: [{ path: 'phone', message: 'Required' }] },
    };
    expect(ApiError.parse(body).error.issues).toHaveLength(1);
  });
});
