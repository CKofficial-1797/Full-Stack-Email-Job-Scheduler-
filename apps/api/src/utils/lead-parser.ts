const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

export interface LeadParseResult {
  invalidValueCount: number;
  duplicateCount: number;
  emails: string[];
}

const normalizeCandidate = (value: unknown) => String(value).trim().toLowerCase();

const parseCsvRows = (input: string) => {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index];
    const nextCharacter = input[index + 1];

    if (character === '"' && inQuotes && nextCharacter === '"') {
      field += '"';
      index += 1;
    } else if (character === '"') {
      inQuotes = !inQuotes;
    } else if (character === ',' && !inQuotes) {
      row.push(field.trim());
      field = '';
    } else if ((character === '\n' || character === '\r') && !inQuotes) {
      if (character === '\r' && nextCharacter === '\n') {
        index += 1;
      }
      row.push(field.trim());
      if (row.some((value) => value.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  row.push(field.trim());
  if (row.some((value) => value.length > 0)) {
    rows.push(row);
  }

  return rows;
};

export const parseLeadFile = (fileContents: string, mimeType?: string): LeadParseResult => {
  const candidates: string[] = [];
  const isText = mimeType === 'text/plain';

  if (isText) {
    candidates.push(...fileContents.split(/[\s,;]+/u));
  } else {
    const rows = parseCsvRows(fileContents.replace(/^\uFEFF/u, ''));
    const header = rows[0] ?? [];
    const emailColumnIndexes = header
      .map((columnName, index) => (/e-?mail/iu.test(columnName) ? index : -1))
      .filter((index) => index >= 0);
    const dataRows = emailColumnIndexes.length > 0 ? rows.slice(1) : rows;

    for (const row of dataRows) {
      const values =
        emailColumnIndexes.length > 0 ? emailColumnIndexes.map((index) => row[index] ?? '') : row;
      candidates.push(...values);
    }
  }

  const emails: string[] = [];
  const seen = new Set<string>();
  let invalidValueCount = 0;
  let duplicateCount = 0;

  for (const candidate of candidates) {
    const email = normalizeCandidate(candidate);

    if (!email) {
      continue;
    }

    if (!EMAIL_PATTERN.test(email)) {
      invalidValueCount += 1;
      continue;
    }

    if (seen.has(email)) {
      duplicateCount += 1;
      continue;
    }

    seen.add(email);
    emails.push(email);
  }

  return { emails, invalidValueCount, duplicateCount };
};
