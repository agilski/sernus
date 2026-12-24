import { describe, expect, it } from 'vitest';
import {
  EditQuoteBriefRequest,
  QUOTE_BRIEF_FILES_MAX,
  QUOTE_HORIZON_DAYS,
  QUOTE_MAX_DAYS,
  QuoteBriefView,
  BriefQuestion,
  CreateQuoteRequest,
  checkBriefAnswers,
} from './quote.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const ID2 = '0190a000-0000-7000-8000-0000000000b2';
const address = { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 };
const named = { providerId: ID, serviceId: ID2, startDate: '2027-01-09', days: 3, address, answers: { units: 12 } };
const custom = { providerId: ID, projectName: 'Office AC overhaul', startDate: '2027-01-09', days: 1, address };

describe('quote request limits (decided 2026-12-29)', () => {
  it('up to 14 days in a row, 180 days ahead, 5 files', () => {
    expect([QUOTE_MAX_DAYS, QUOTE_HORIZON_DAYS, QUOTE_BRIEF_FILES_MAX]).toEqual([14, 180, 5]);
  });
});

describe('CreateQuoteRequest', () => {
  it('a named quote service, or a custom request with a project name (not both, not neither)', () => {
    expect(CreateQuoteRequest.parse(named)).toMatchObject({ serviceId: ID2, budget: null, notes: null, fileIds: [], answers: { units: 12 } });
    expect(CreateQuoteRequest.parse(custom)).toMatchObject({ projectName: 'Office AC overhaul', answers: {} });
    expect(CreateQuoteRequest.safeParse({ ...named, projectName: 'x' }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, projectName: undefined }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, projectName: ' a ' }).success).toBe(false);
  });

  it('one to 14 days in a row from a start date', () => {
    expect(CreateQuoteRequest.safeParse({ ...custom, days: 0 }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, days: 15 }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, startDate: '9 Jan' }).success).toBe(false);
  });

  it('the budget is optional, either end, and the top not below the bottom', () => {
    expect(CreateQuoteRequest.parse({ ...custom, budget: { max: 10_000_000 } }).budget).toEqual({ min: null, max: 10_000_000 });
    expect(CreateQuoteRequest.parse({ ...custom, budget: { min: 5_000_000, max: 5_000_000 } }).budget).toEqual({ min: 5_000_000, max: 5_000_000 });
    expect(CreateQuoteRequest.safeParse({ ...custom, budget: { min: 6_000_000, max: 5_000_000 } }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, budget: {} }).success).toBe(false);
    expect(CreateQuoteRequest.safeParse({ ...custom, budget: { max: 1_000_000_001 } }).success).toBe(false);
  });

  it('up to 5 files, each once', () => {
    expect(CreateQuoteRequest.parse({ ...custom, fileIds: [ID, ID2, ID] }).fileIds).toEqual([ID, ID2]);
    const six = Array.from({ length: 6 }, (_, i) => `0190a000-0000-7000-8000-00000000000${i}`);
    expect(CreateQuoteRequest.safeParse({ ...custom, fileIds: six }).success).toBe(false);
  });

  it('notes are trimmed, blank is none; unknown fields are refused', () => {
    expect(CreateQuoteRequest.parse({ ...custom, notes: '  ' }).notes).toBeNull();
    expect(CreateQuoteRequest.safeParse({ ...custom, quantity: 2 }).success).toBe(false);
  });
});

describe('EditQuoteBriefRequest', () => {
  it('replaces the whole brief, with the version the screen saw; the provider and service stay', () => {
    const { providerId: _p, serviceId: _s, ...brief } = named;
    expect(EditQuoteBriefRequest.parse({ ...brief, version: 0 })).toMatchObject({ version: 0, days: 3 });
    expect(EditQuoteBriefRequest.safeParse({ ...brief, version: 0, serviceId: ID2 }).success).toBe(false);
    expect(EditQuoteBriefRequest.safeParse(brief).success).toBe(false);
  });
});

describe('checkBriefAnswers', () => {
  const fields = [
    { key: 'units', type: 'number' as const, label: { en: 'Number of units' }, required: true, min: 1, max: 100 },
    { key: 'access', type: 'text' as const, label: { en: 'Access notes' }, required: false },
  ];

  it('accepts answers that fit the category’s questions', () => {
    expect(checkBriefAnswers(fields, { units: 12, access: 'Lift to floor 3' })).toEqual([]);
    expect(checkBriefAnswers(fields, { units: 1 })).toEqual([]);
  });

  it('names each problem by key: missing, wrong type, out of range, unknown, too long', () => {
    expect(checkBriefAnswers(fields, {})).toEqual([{ key: 'units', problem: 'required' }]);
    expect(checkBriefAnswers(fields, { units: '12' })).toEqual([{ key: 'units', problem: 'not_a_number' }]);
    expect(checkBriefAnswers(fields, { units: 1.5 })).toEqual([{ key: 'units', problem: 'not_a_number' }]);
    expect(checkBriefAnswers(fields, { units: 0 })).toEqual([{ key: 'units', problem: 'too_small' }]);
    expect(checkBriefAnswers(fields, { units: 101 })).toEqual([{ key: 'units', problem: 'too_large' }]);
    expect(checkBriefAnswers(fields, { units: 2, access: 5 })).toEqual([{ key: 'access', problem: 'not_text' }]);
    expect(checkBriefAnswers(fields, { units: 2, access: 'x'.repeat(201) })).toEqual([{ key: 'access', problem: 'too_long' }]);
    expect(checkBriefAnswers(fields, { units: 2, colour: 'red' })).toEqual([{ key: 'colour', problem: 'unknown' }]);
  });

  it('a blank text answer counts as none', () => {
    expect(checkBriefAnswers([{ ...fields[1]!, required: true }], { access: '  ' })).toEqual([{ key: 'access', problem: 'required' }]);
  });
});

describe('QuoteBriefView', () => {
  it('shows the request as both sides see it', () => {
    const view = {
      custom: false, projectName: null, startDate: '2027-01-09', days: 3, budget: { min: null, max: 10_000_000 },
      questions: [{ key: 'units', type: 'number', label: { en: 'Number of units' } }],
      answers: { units: 12 }, fileIds: [ID],
    };
    expect(QuoteBriefView.parse(view)).toEqual(view);
  });

  it('keeps the wording of the questions as they were asked, so a later category edit changes nothing', () => {
    const view = { custom: true, projectName: 'Hall', startDate: '2027-01-09', days: 1, budget: null, answers: {}, fileIds: [] };
    expect(QuoteBriefView.safeParse(view).success).toBe(false);
    expect(BriefQuestion.safeParse({ key: 'units', type: 'number', label: { en: 'Units' }, required: true }).success).toBe(false);
  });
});
