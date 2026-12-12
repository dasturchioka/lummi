import { describe, expect, it } from 'vitest';
import { chatLanguage } from '../src/picker/why';

describe('chatLanguage', () => {
  it('answers a Cyrillic message in Russian, whatever the profile says', () => {
    expect(chatLanguage('Подскажи аромат для мужа', 'uz')).toBe('ru');
  });
  it('answers an Uzbek Latin message in Uzbek, whatever the profile says', () => {
    expect(chatLanguage('salom', 'ru')).toBe('uz');
    expect(chatLanguage('ozbekcha gapir', 'ru')).toBe('uz');
    expect(chatLanguage('Sovg‘a uchun atir tanlab ber', 'ru')).toBe('uz');
  });
  it('keeps the saved language for one unknown Latin word', () => {
    expect(chatLanguage('Sauvage', 'ru')).toBe('ru');
    expect(chatLanguage('iPhone', 'uz')).toBe('uz');
  });
  it('keeps the saved language for mixed or empty text', () => {
    expect(chatLanguage('мне нужен Sauvage', 'uz')).toBe('ru');
    expect(chatLanguage('123 ???', 'ru')).toBe('ru');
    expect(chatLanguage('привет hello', 'uz')).toBe('ru');
  });
});
