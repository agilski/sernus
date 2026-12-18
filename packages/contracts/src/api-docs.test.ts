import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as contracts from './index.js';

/**
 * The API docs (`/docs-json`) describe responses in their output form, and a transform's output
 * can't be put in JSON Schema: one response shape with a transform breaks the whole document. So
 * transforms belong in requests only (names ending in Request or Query) and in input-only values.
 */
// PhoneNumber normalises what people type; StandardListing and QuoteListing are the two halves of ListingRequest; QuoteBudget is part of a quote request's brief.
const INPUT_ONLY = new Set(['PhoneNumber', 'StandardListing', 'QuoteListing', 'QuoteBudget']);

describe('Shapes the API docs can describe', () => {
  it('every response shape converts to JSON Schema in its output form', () => {
    const failing = Object.entries(contracts)
      .filter(([name, value]) => !name.endsWith('Request') && !name.endsWith('Query') && !INPUT_ONLY.has(name) && value instanceof z.ZodType)
      .filter(([, schema]) => {
        try {
          z.toJSONSchema(schema as z.ZodType, { io: 'output' });
          return false;
        } catch {
          return true;
        }
      })
      .map(([name]) => name);
    expect(failing).toEqual([]);
  });
});
