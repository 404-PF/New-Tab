import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { injectScript } from './helpers/inject-script.js';

async function waitFor(predicate, timeout = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const result = predicate();
    if (result) return result;
    await new Promise(r => setTimeout(r, 10));
  }
  return predicate();
}

describe('bootstrap script preloading', () => {
  it('preloads every script while the storage bridge is pending and executes them only after it resolves', async () => {
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
      url: 'https://example.com',
      runScripts: 'dangerously',
      pretendToBeVisual: true,
    });

    try {
      let resolveBridge;
      dom.window.__storageBridgeReady = new Promise(resolve => { resolveBridge = resolve; });

      const insertedScriptSrcs = [];
      const originalCreateElement = dom.window.document.createElement.bind(dom.window.document);
      dom.window.document.createElement = function (tag) {
        const el = originalCreateElement(tag);
        if (tag === 'script') {
          let srcValue = '';
          Object.defineProperty(el, 'src', {
            get() { return srcValue; },
            set(value) {
              srcValue = value;
              insertedScriptSrcs.push(value);
              setTimeout(() => el.onload?.(new Event('load')), 0);
            },
            configurable: true,
          });
        }
        return el;
      };

      let bootstrapCompleteFired = false;
      dom.window.addEventListener('bootstrapComplete', () => { bootstrapCompleteFired = true; });

      injectScript('src/core/bootstrap.js', dom.getInternalVMContext());

      const preloadLinks = Array.from(
        dom.window.document.head.querySelectorAll('link[rel="preload"][as="script"]')
      );
      const preloadHrefs = preloadLinks.map(link => link.getAttribute('href'));
      expect(preloadHrefs.length).toBeGreaterThan(0);
      expect(new Set(preloadHrefs).size).toBe(preloadHrefs.length);
      expect(preloadHrefs).toContain('src/core/utils.js');

      await new Promise(r => setTimeout(r, 20));
      expect(insertedScriptSrcs).toEqual([]);
      expect(bootstrapCompleteFired).toBe(false);

      resolveBridge();
      await waitFor(() => bootstrapCompleteFired);

      const deferredSrcs = ['src/features/release-notes.js', 'src/features/onboarding.js'];
      expect(insertedScriptSrcs).toEqual([...preloadHrefs, ...deferredSrcs]);
      expect(bootstrapCompleteFired).toBe(true);
    } finally {
      dom.window.close();
    }
  });
});
