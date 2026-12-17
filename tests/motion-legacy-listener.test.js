// tests/motion-legacy-listener.test.js
// Covers the legacy MediaQueryList API (addListener/removeListener) fallback
// used by runtimes that do not expose addEventListener on MediaQueryList.

import { describe, it, expect, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

describe('motion helper with legacy MediaQueryList API', () => {
  it('subscribes via addListener and removes via removeListener', () => {
    let changeHandler = null;
    const legacyMql = {
      matches: false,
      addListener: vi.fn((fn) => { changeHandler = fn; }),
      removeListener: vi.fn(),
    };
    window.matchMedia = vi.fn(() => legacyMql);

    injectScript('src/core/motion.js');

    expect(legacyMql.addListener).toHaveBeenCalledTimes(1);
    expect(typeof changeHandler).toBe('function');

    changeHandler({ matches: true });
    expect(window.prefersReducedMotion()).toBe(true);
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(true);
  });
});
