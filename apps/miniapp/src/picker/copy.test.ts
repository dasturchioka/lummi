import { pickerMessages } from '@lummi/i18n/picker';
import { describe, expect, it } from 'vitest';

const strings = (o: unknown): string[] =>
  typeof o === 'string' ? [o] : Object.values(o as object).flatMap(strings);

describe('the picker copy', () => {
  it('has the same number of strings in both languages and none of the banned words', () => {
    const ru = strings(pickerMessages.ru);
    const uz = strings(pickerMessages.uz);
    expect(ru).toHaveLength(uz.length);
    for (const s of [...ru, ...uz]) {
      expect(s).not.toMatch(/копи[яий]|реплик|оригинал|oil perfume|масляные/i);
    }
  });

  it('writes Uzbek apostrophes as ʻ (U+02BB), never a straight or curly one', () => {
    for (const s of strings(pickerMessages.uz)) expect(s).not.toMatch(/[a-z]['’‘]/i);
  });

  it('keeps emoji out', () => {
    for (const s of [...strings(pickerMessages.ru), ...strings(pickerMessages.uz)])
      expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
