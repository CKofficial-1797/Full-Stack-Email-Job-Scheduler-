import { describe, expect, it } from 'vitest';

import { parseLeadFile } from '../utils/lead-parser.js';

describe('parseLeadFile', () => {
  it('extracts and deduplicates valid email addresses from a CSV file', () => {
    const result = parseLeadFile(
      'name,email\nAda,ADA@example.com\nGrace,grace@example.com\nDuplicate,ada@example.com\nBad,not-an-email',
      'text/csv',
    );

    expect(result).toEqual({
      emails: ['ada@example.com', 'grace@example.com'],
      duplicateCount: 1,
      invalidValueCount: 1,
    });
  });

  it('extracts comma and newline-separated addresses from plain text', () => {
    const result = parseLeadFile(
      'one@example.com, two@example.com\nthree@example.com',
      'text/plain',
    );

    expect(result.emails).toEqual(['one@example.com', 'two@example.com', 'three@example.com']);
    expect(result.invalidValueCount).toBe(0);
  });
});
