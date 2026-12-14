import { describe, expect, it } from 'vitest';
import { byName, mentioned, type Known } from '../src/picker/knowledge';
import { sanitizeChat } from '../src/picker/why';

const f = (name: string, aliases: string[] = []) => ({ name, brand: 'B', aliases }) as Known;
const catalog = [
  f('Imagination'),
  f('Aventus', ['Авентус']),
  f('Absolu Aventus'),
  f('212 Men'),
  f('My Way'),
  f('Tilia'),
  f('Le Male'),
  f('Le Male Elixir'),
];
const names = (text: string) => mentioned(catalog, text).map((x) => x.name);

describe('which fragrance the words name', () => {
  it('reads a typo, another alphabet and a case ending', () => {
    expect(names('faqat imadination haqida')).toEqual(['Imagination']);
    expect(names('Imaginationning turgʻunligi')).toEqual(['Imagination']);
    expect(names('расскажите про авентус')).toEqual(['Aventus']);
  });

  it('means the longer name only when it is said in full', () => {
    expect(names('absolu aventus bormi')).toEqual(['Absolu Aventus']);
    expect(names('le male elixir notalari')).toEqual(['Le Male Elixir']);
    expect(names('le male va aventus')).toEqual(['Aventus', 'Le Male']);
  });

  it('takes no everyday words for a name', () => {
    expect(names('men oʻzimga atir qidiryapman, uzbek tili')).toEqual([]);
    expect(names('салом, хочу свежий аромат')).toEqual([]);
  });

  it('forgives a missing apostrophe', () => {
    expect(mentioned([f("Devil's Intrigue")], 'devils intrigue haqida')).toHaveLength(1);
  });

  it('finds the name the AI gave back', () => {
    expect(byName(catalog, 'my way')?.name).toBe('My Way');
    expect(byName(catalog, 'B Imagination')?.name).toBe('Imagination');
    expect(byName(catalog, 'Sauvage')).toBeUndefined();
  });
});

describe('what a reply may say', () => {
  const facts = 'sizes: 10 ml, 30 ml; longevity=24 soatgacha';
  const reply = (text: string) =>
    sanitizeChat({ intent: 'info', reply: text }, 'uz', facts, ['No.4', 'Creed'], ['Creed'])?.reply;

  it('passes the facts’ own numbers and names', () => {
    expect(reply('10 ml va 30 ml bor, turgʻunligi 24 soatgacha.')).toBeTruthy();
    expect(reply('No.4 juda yoqimli.')).toBeTruthy();
    expect(reply('Bu Creed asosida, juda salqin hid.')).toBeTruthy();
  });

  it('drops money, «free», a discount and a brand without its line', () => {
    for (const bad of [
      'Narxi 30 ming.',
      'Narxi 85 000.',
      '10 ml narxi oʻn ming soʻm.',
      'Yetkazib berish bor, ikkinchi flakon bepul.',
      'Chegirma bor.',
      'Bu Creed atiri, juda salqin.',
    ])
      expect(reply(bad), bad).toBeNull();
  });
});
