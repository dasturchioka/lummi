import { describe, expect, it } from 'vitest';
import { buyNowParam, parseBuyNowParam } from './buy-now';

describe('the buy-now item of a Discovery set', () => {
  it('names any set by its key and reads it back', () => {
    const text = buyNowParam({ kind: 'discovery_set', key: 'set-3' });
    expect(text).toBe('discovery_set:set-3');
    expect(parseBuyNowParam(text)).toEqual({ kind: 'discovery_set', key: 'set-3' });
  });

  it('still reads the texts from before the keys', () => {
    expect(parseBuyNowParam('discovery_set')).toEqual({ kind: 'discovery_set', key: 'discovery' });
    expect(parseBuyNowParam('discovery_set:5')).toEqual({
      kind: 'discovery_set',
      key: 'discovery-5',
    });
  });

  it('refuses a key that is not one', () => {
    expect(parseBuyNowParam('discovery_set:Bad Key')).toBeNull();
    expect(parseBuyNowParam('discovery_set:a:b')).toBeNull();
  });
});

describe('the buy-now item of a builder set', () => {
  const five = ['a', 'b', 'c', 'd', 'e'];

  it('keeps the main set’s builder text as it was', () => {
    const text = buyNowParam({ kind: 'builder_set', slugs: five });
    expect(text).toBe('builder_set:a,b,c,d,e');
    expect(parseBuyNowParam(text)).toEqual({ kind: 'builder_set', slugs: five });
  });

  it('names a constructor set by its key, with its own count', () => {
    const text = buyNowParam({ kind: 'builder_set', slugs: ['a', 'b', 'c'], key: 'set-3' });
    expect(text).toBe('builder_set:set-3:a,b,c');
    expect(parseBuyNowParam(text)).toEqual({
      kind: 'builder_set',
      slugs: ['a', 'b', 'c'],
      key: 'set-3',
    });
  });

  it('refuses a repeat, a count outside 2 to 10 and a key that is not one', () => {
    expect(parseBuyNowParam('builder_set:a')).toBeNull();
    expect(parseBuyNowParam('builder_set:a,a,b')).toBeNull();
    expect(parseBuyNowParam('builder_set:a,b,c,d,e,f,g,h,i,j,k')).toBeNull();
    expect(parseBuyNowParam('builder_set:Bad Key:a,b')).toBeNull();
    expect(parseBuyNowParam('builder_set:set-3:a:b')).toBeNull();
  });
});
