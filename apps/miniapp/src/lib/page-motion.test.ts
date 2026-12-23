import { describe, expect, it } from 'vitest';
import { moveBetween } from './page-motion';

const at = (pathname: string, index = 0) => ({ pathname, state: { __TSR_index: index } });

describe('moveBetween', () => {
  it('slides deeper and back by the place in history', () => {
    expect(moveBetween(at('/catalog', 1), at('/p/rain-tea', 2))).toBe('page-push');
    expect(moveBetween(at('/p/rain-tea', 2), at('/catalog', 1))).toBe('page-pop');
    expect(moveBetween(at('/p/a', 2), at('/p/b', 3))).toBe('page-push');
  });
  it('fades between tabs in either direction', () => {
    expect(moveBetween(at('/', 0), at('/cart', 1))).toBe('page-tab');
    expect(moveBetween(at('/cart', 1), at('/', 0))).toBe('page-tab');
  });
  it('goes back out of a deep link that has no history behind it', () => {
    expect(moveBetween(at('/p/rain-tea', 0), at('/catalog', 0))).toBe('page-pop');
  });
  it('goes deeper when a task screen replaces the one before it', () => {
    expect(moveBetween(at('/checkout', 2), at('/orders/7/pay', 2))).toBe('page-push');
  });
  it('leaves the first screen, a filter on the same screen and the advisor alone', () => {
    expect(moveBetween(undefined, at('/'))).toBeNull();
    expect(moveBetween(at('/catalog', 1), at('/catalog', 2))).toBeNull();
    expect(moveBetween(at('/', 0), at('/advisor', 1))).toBeNull();
    expect(moveBetween(at('/advisor', 1), at('/', 0))).toBeNull();
  });
});
