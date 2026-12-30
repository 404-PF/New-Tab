/* global validateIconUrl */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/core/app-grid-storage.js');
  injectScript('src/core/app-grid-state.js');
  injectScript('src/core/utils.js');
});

beforeEach(() => {
  localStorage.clear();
  if (typeof iconCache !== 'undefined' && typeof iconCache.__originalGetIconWithCache === 'function') {
    iconCache.getIconWithCache = iconCache.__originalGetIconWithCache;
  }
});

describe('URL validation', () => {
  it('validates simple https URL', () => {
    const result = validateUrl('https://example.com');
    expect(result.status).toBe('valid');
    expect(result.url.href).toBe('https://example.com/');
  });

  it('validates URL with path', () => {
    const result = validateUrl('https://example.com/path?query=1');
    expect(result.status).toBe('valid');
  });

  it('adds https protocol when missing', () => {
    const result = validateUrl('example.com');
    expect(result.status).toBe('valid');
    expect(result.url.href).toBe('https://example.com/');
  });

  it('validates localhost', () => {
    const result = validateUrl('localhost:3000');
    expect(result.status).toBe('valid');
  });

  it('validates IPv4 address', () => {
    const result = validateUrl('192.168.1.1');
    expect(result.status).toBe('valid');
  });

  it('validates IPv4 with port', () => {
    const result = validateUrl('127.0.0.1:8080');
    expect(result.status).toBe('valid');
  });

  it('validates IPv4 with protocol', () => {
    const result = validateUrl('http://192.168.1.1');
    expect(result.status).toBe('valid');
  });

  it('validates IPv4 with protocol and port', () => {
    const result = validateUrl('https://127.0.0.1:8080');
    expect(result.status).toBe('valid');
  });

  it('rejects malformed URL', () => {
    const result = validateUrl('example.c');
    expect(result.status).toBe('malformed');
  });

  it('rejects missing hostname', () => {
    const result = validateUrl('https://');
    expect(result.status).toBe('malformed');
  });

  it('rejects incomplete domain', () => {
    const result = validateUrl('example');
    expect(result.status).toBe('undetectable');
  });

  it('rejects search query', () => {
    const result = validateUrl('hello world');
    expect(result.status).toBe('undetectable');
  });

  it('rejects empty input', () => {
    const result = validateUrl('');
    expect(result.status).toBe('undetectable');
  });

  it('rejects IP out of range', () => {
    const result = validateUrl('256.0.0.1');
    expect(result.status).toBe('malformed');
  });

  it('rejects out-of-range IPv4 with path', () => {
    const result = validateUrl('256.0.0.1/foo');
    expect(result.status).toBe('malformed');
  });

  it('rejects out-of-range IPv4 with query', () => {
    const result = validateUrl('999.999.999.999?x=1');
    expect(result.status).toBe('malformed');
  });

  it('rejects out-of-range IPv4 with protocol', () => {
    const result = validateUrl('http://256.0.0.1');
    expect(result.status).toBe('malformed');
  });

  it('validates IPv4 with path', () => {
    const result = validateUrl('192.168.1.1/path');
    expect(result.status).toBe('valid');
  });

  it.each(['node.js tutorial', 'best laptop 2.0 review', 'what is 3.14', 'Mr. Smith', 'exa mple.com', 'mailto:foo bar@example.com'])(
    'treats dotted input with whitespace as a search query: %s',
    (input) => {
      expect(validateUrl(input).status).toBe('undetectable');
    }
  );

  it('keeps whitespace in the path or query of a protocol-less URL', () => {
    expect(validateUrl('example.com/docs with spaces').status).toBe('valid');
    expect(validateUrl('example.com/search?q=a b').status).toBe('valid');
  });

  it('keeps malformed feedback for whitespace-free URL-like input', () => {
    expect(validateUrl('exa-mple.com').status).toBe('valid');
    expect(validateUrl('exa_mple.com').status).toBe('malformed');
  });

  it('rejects invalid hostname characters', () => {
    const result = validateUrl('exa_mple.com');
    expect(result.status).toBe('malformed');
  });

  it.each([
    ['https://localhost:5173/preview', 'localhost'],
    ['http://localhost/preview', 'localhost'],
    ['http://127.0.0.1:8080/app/', '127.0.0.1']
  ])('validates localhost/loopback %s with path', (url, expectedHostname) => {
    const result = validateUrl(url);
    expect(result.status).toBe('valid');
    expect(result.url.hostname).toBe(expectedHostname);
  });

  it('rejects single-label hostname with path as incomplete domain', () => {
    const result = validateUrl('https://example/foo');
    expect(result.status).toBe('malformed');
    expect(result.message).toBe('Invalid URL: incomplete domain name');
  });
});

describe('translate', () => {
  it('delegates to window.i18n.t with args when i18n is loaded', () => {
    const originalI18n = window.i18n;
    window.i18n = { t: vi.fn((key, args) => `T:${key}:${args ? args.count : ''}`) };
    try {
      expect(translate('todoSaveError', 'Fallback')).toBe('T:todoSaveError:');
      expect(window.i18n.t).toHaveBeenLastCalledWith('todoSaveError', undefined);
      expect(translate('todosDeletedUndo', 'Fallback', { count: 2 })).toBe('T:todosDeletedUndo:2');
    } finally {
      window.i18n = originalI18n;
    }
  });

  it('returns the fallback when window.i18n is absent', () => {
    const originalI18n = window.i18n;
    window.i18n = undefined;
    try {
      expect(translate('todoSaveError', 'Failed to save')).toBe('Failed to save');
    } finally {
      window.i18n = originalI18n;
    }
  });
});

describe('translateValidationMessage', () => {
  it('translates known messages', () => {
    expect(translateValidationMessage('Valid URL')).toBe('Valid URL');
    expect(translateValidationMessage('Please enter a URL or search query')).toBe('Please enter a URL or search query');
  });

  it('returns key for unknown messages', () => {
    expect(translateValidationMessage('Something else')).toBe('Something else');
  });

  it('handles malformed prefix', () => {
    expect(translateValidationMessage('Malformed URL: error')).toBe('Malformed URL');
  });

  it('translates the chrome.search fallback message (#973)', () => {
    const originalT = window.i18n.t;
    window.i18n.t = (key) => (key === 'validationSearchUnavailable' ? 'localized search unavailable' : originalT(key));
    try {
      expect(translateValidationMessage('Search is unavailable in this browser.')).toBe('localized search unavailable');
    } finally {
      window.i18n.t = originalT;
    }
  });
});

describe('iconCache', () => {
  it('is globally available', () => {
    expect(typeof iconCache).toBe('object');
  });

  it('isOffline reflects navigator.onLine', () => {
    expect(typeof iconCache.isOffline()).toBe('boolean');
  });

  it('redraws raster icons as a resampled PNG before caching', async () => {
    const originalFetch = globalThis.fetch;
    const originalBitmap = globalThis.createImageBitmap;
    const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const drawImage = vi.fn();
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([0, 0, 1, 0, 1, 0])], { type: 'application/octet-stream' })
    }));
    globalThis.createImageBitmap = vi.fn(async () => ({ width: 16, height: 16, close: vi.fn() }));
    const context = { drawImage, imageSmoothingEnabled: false };
    HTMLCanvasElement.prototype.getContext = vi.fn(() => context);
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,SMOOTH');
    try {
      await expect(iconCache.fetchIconAsDataUrl('https://cdn.example/icon.ico')).resolves.toBe('data:image/png;base64,SMOOTH');
      expect(context.imageSmoothingEnabled).toBe(true);
      expect(context.imageSmoothingQuality).toBe('high');
      expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 128, 128);
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.createImageBitmap = originalBitmap;
      HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it('keeps original bytes for animated icons instead of resampling them', async () => {
    const originalFetch = globalThis.fetch;
    const originalBitmap = globalThis.createImageBitmap;
    const bitmapSpy = vi.fn(async () => ({ width: 16, height: 16, close: vi.fn() }));
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['GIF89a'], { type: 'image/gif' })
    }));
    globalThis.createImageBitmap = bitmapSpy;
    try {
      const result = await iconCache.fetchIconAsDataUrl('https://cdn.example/anim.gif');
      expect(bitmapSpy).not.toHaveBeenCalled();
      expect(result).toBe('data:image/gif;base64,R0lGODlh');
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.createImageBitmap = originalBitmap;
    }
  });

  it('does not return raw bytes for a static raster icon whose resampling fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' })
    })));
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('decode failed'); }));
    try {
      await expect(iconCache.fetchIconAsDataUrl('https://cdn.example/broken.png')).resolves.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe('animation detection by container bytes', () => {
    const ascii = (text) => Array.from(text, (char) => char.charCodeAt(0));
    const u32le = (n) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
    const u32be = (n) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
    const webpChunk = (type, payload) => [...ascii(type), ...u32le(payload.length), ...payload];
    const pngChunk = (type, payload) => [...u32be(payload.length), ...ascii(type), ...payload, 0, 0, 0, 0];
    const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const IHDR = pngChunk('IHDR', new Array(13).fill(0));
    const webp = (chunks) => [...ascii('RIFF'), ...u32le(0), ...ascii('WEBP'), ...chunks];
    const avif = (brands) => [...u32be(8 + 8 + brands.length * 4), ...ascii('ftyp'), ...ascii('avif'), 0, 0, 0, 0, ...ascii(brands.join(''))];

    const cases = [
      ['animated WebP (VP8X animation flag)', webp(webpChunk('VP8X', [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/webp', true],
      ['animated WebP (ANIM chunk)', webp([...webpChunk('VP8X', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...webpChunk('ANIM', [0, 0, 0, 0, 0, 0])]), 'image/webp', true],
      ['static WebP with ANIM text in metadata', webp([...webpChunk('VP8X', [0x08, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...webpChunk('EXIF', ascii('ANIM'))]), 'image/webp', false],
      ['animated APNG served as image/apng', [...PNG_SIGNATURE, ...IHDR, ...pngChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0]), ...pngChunk('IDAT', [])], 'image/apng', true],
      ['static PNG with acTL text in tEXt', [...PNG_SIGNATURE, ...IHDR, ...pngChunk('tEXt', ascii('acTL')), ...pngChunk('IDAT', [])], 'image/png', false],
      ['animated AVIF (avis brand)', avif(['mif1', 'avis']), 'image/avif', true],
      ['animated AVIF with extended-size ftyp box', [...u32be(1), ...ascii('ftyp'), ...u32be(0), ...u32be(28), ...ascii('avif'), 0, 0, 0, 0, ...ascii('avis')], 'image/avif', true],
      ['static AVIF (no avis brand)', avif(['mif1', 'miaf']), 'image/avif', false]
    ];

    it.each(cases)('%s', async (_name, bytes, mimeType, animated) => {
      const originalFetch = globalThis.fetch;
      const originalBitmap = globalThis.createImageBitmap;
      const originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
      const originalGetContext = HTMLCanvasElement.prototype.getContext;
      const bitmapSpy = vi.fn(async () => ({ width: 16, height: 16, close: vi.fn() }));
      globalThis.fetch = vi.fn(async () => ({
        ok: true,
        blob: async () => new Blob([new Uint8Array(bytes)], { type: mimeType })
      }));
      globalThis.createImageBitmap = bitmapSpy;
      HTMLCanvasElement.prototype.getContext = vi.fn(() => ({ drawImage: vi.fn() }));
      HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,SMOOTH');
      try {
        const result = await iconCache.fetchIconAsDataUrl('https://cdn.example/icon');
        if (animated) {
          expect(bitmapSpy).not.toHaveBeenCalled();
          expect(result).toBe(`data:${mimeType};base64,${btoa(String.fromCharCode(...bytes))}`);
        } else {
          expect(bitmapSpy).toHaveBeenCalled();
          expect(result).toBe('data:image/png;base64,SMOOTH');
        }
      } finally {
        globalThis.fetch = originalFetch;
        globalThis.createImageBitmap = originalBitmap;
        HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
        HTMLCanvasElement.prototype.getContext = originalGetContext;
      }
    });
  });

  it('aborts a hung icon fetch after the timeout and resolves to null', async () => {
    vi.useFakeTimers();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const originalFetch = globalThis.fetch;
    let receivedSignal;
    globalThis.fetch = vi.fn((url, options) => {
      receivedSignal = options && options.signal;
      return new Promise((_resolve, reject) => {
        receivedSignal.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    try {
      const pending = iconCache.fetchIconAsDataUrl('https://cdn.example/slow.svg');
      await vi.advanceTimersByTimeAsync(5999);
      expect(receivedSignal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(receivedSignal.aborted).toBe(true);
      await expect(pending).resolves.toBeNull();
      expect(globalThis.fetch).toHaveBeenCalledWith('https://cdn.example/slow.svg', expect.objectContaining({ signal: receivedSignal }));
    } finally {
      globalThis.fetch = originalFetch;
      warnSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('preserves app changes while caching icons', async () => {
    AppGridStorage.saveCustomApps([
      {
        id: 'app1',
        url: 'https://one.example',
        name: 'One',
        icon: 'https://cdn.example/one.svg'
      },
      {
        id: 'app2',
        url: 'https://two.example',
        name: 'Two',
        icon: 'https://cdn.example/two.svg'
      }
    ]);
    AppGridStorage.saveOrder(['app1', 'app2']);

    const createDeferred = () => {
      let resolve;
      const promise = new Promise((innerResolve) => {
        resolve = innerResolve;
      });
      return { promise, resolve };
    };

    const first = createDeferred();
    const second = createDeferred();
    const originalGetIconWithCache = iconCache.getIconWithCache.bind(iconCache);
    iconCache.__originalGetIconWithCache = originalGetIconWithCache;
    iconCache.getIconWithCache = (iconUrl) => {
      if (iconUrl.includes('one.svg')) return first.promise;
      return second.promise;
    };

    const cachingPromise = iconCache.cacheExistingAppIcons();
    AppGridState.deleteApp('app1');
    AppGridState.updateThumbnail('app2', 'https://cdn.example/two-new.svg');

    first.resolve('data:image/png;base64,one');
    second.resolve('data:image/png;base64,two');
    await cachingPromise;

    expect(AppGridState.getCustomApps()).toEqual([
      {
        id: 'app2',
        url: 'https://two.example',
        name: 'Two',
        icon: 'https://cdn.example/two-new.svg'
      }
    ]);
  });

  it('replaces an existing cached icon with the freshly resampled one', async () => {
    AppGridStorage.saveCustomApps([
      {
        id: 'app3',
        url: 'https://three.example',
        name: 'Three',
        icon: 'https://cdn.example/three.svg',
        cachedIcon: 'data:image/png;base64,legacy-raw'
      }
    ]);

    const deferred = (() => {
      let resolve;
      const promise = new Promise((innerResolve) => {
        resolve = innerResolve;
      });
      return { promise, resolve };
    })();

    const originalGetIconWithCache = iconCache.getIconWithCache.bind(iconCache);
    iconCache.__originalGetIconWithCache = originalGetIconWithCache;
    iconCache.getIconWithCache = () => deferred.promise;

    const cachingPromise = iconCache.cacheExistingAppIcons();
    deferred.resolve('data:image/png;base64,resampled');
    await cachingPromise;

    expect(AppGridState.getCustomApps()).toEqual([
      {
        id: 'app3',
        url: 'https://three.example',
        name: 'Three',
        icon: 'https://cdn.example/three.svg',
        cachedIcon: 'data:image/png;base64,resampled'
      }
    ]);
  });
});

describe('iconCache pruning', () => {
  const oneWeek = 7 * 24 * 60 * 60 * 1000;
  const cachePrefix = 'iconCache_';
  const cacheKeyFor = (url) => `${cachePrefix}${btoa(encodeURIComponent(url))}`;

  const seedEntry = (url, timestamp, extra = { version: 2 }) => {
    localStorage.setItem(
      cacheKeyFor(url),
      JSON.stringify({ url, dataUrl: 'data:image/png;base64,icon', timestamp, ...extra })
    );
  };

  const countIconCacheKeys = () => {
    let count = 0;
    for (let index = 0; index < localStorage.length; index += 1) {
      if (localStorage.key(index).startsWith(cachePrefix)) count += 1;
    }
    return count;
  };

  it('removes stale and corrupt entries but keeps fresh and non-cache keys', () => {
    seedEntry('https://fresh.example', Date.now());
    seedEntry('https://stale.example', Date.now() - oneWeek - 1);
    localStorage.setItem(cacheKeyFor('https://corrupt.example'), '{not valid json');
    localStorage.setItem('theme', 'dark');

    iconCache.pruneIconCache();

    expect(localStorage.getItem(cacheKeyFor('https://fresh.example'))).not.toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://stale.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://corrupt.example'))).toBeNull();
    expect(localStorage.getItem('theme')).toBe('dark');
  });

  it('drops structurally invalid entries even when the JSON parses', () => {
    localStorage.setItem(
      cacheKeyFor('https://missing-url.example'),
      JSON.stringify({ dataUrl: 'data:image/png;base64,icon', timestamp: Date.now() })
    );
    localStorage.setItem(
      cacheKeyFor('https://missing-dataurl.example'),
      JSON.stringify({ url: 'https://missing-dataurl.example', timestamp: Date.now() })
    );
    localStorage.setItem(
      cacheKeyFor('https://nonstring-url.example'),
      JSON.stringify({ url: 42, dataUrl: 'data:image/png;base64,icon', timestamp: Date.now() })
    );
    localStorage.setItem(
      cacheKeyFor('https://infinite-timestamp.example'),
      '{"url":"https://infinite-timestamp.example","dataUrl":"data:image/png;base64,icon","timestamp":1e999}'
    );

    iconCache.pruneIconCache();

    expect(localStorage.getItem(cacheKeyFor('https://missing-url.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://missing-dataurl.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://nonstring-url.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://infinite-timestamp.example'))).toBeNull();
  });

  it('keeps only the newest entries when the count cap is exceeded', () => {
    for (let i = 0; i < 105; i += 1) {
      // app-0 is oldest, app-104 is newest; all well within the TTL
      seedEntry(`https://app-${i}.example`, Date.now() - (104 - i) * 1000);
    }

    iconCache.pruneIconCache();

    // The 5 oldest entries (app-0..app-4) are evicted, the 100 newest remain
    expect(localStorage.getItem(cacheKeyFor('https://app-0.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://app-4.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://app-5.example'))).not.toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://app-104.example'))).not.toBeNull();
    expect(countIconCacheKeys()).toBe(100);
  });

  it('does not sweep the cache when saving a new icon', () => {
    seedEntry('https://stale.example', Date.now() - oneWeek - 1);

    expect(iconCache.saveIconToCache('https://new.example', 'data:image/png;base64,new')).toBe(true);

    // The write path stays O(1): stale entries are left for the page-load sweep
    expect(localStorage.getItem(cacheKeyFor('https://new.example'))).not.toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://stale.example'))).not.toBeNull();
  });

  it('prunes stale entries when saving hits the storage quota', () => {
    seedEntry('https://stale.example', Date.now() - oneWeek - 1);
    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('quota exceeded', 'QuotaExceededError');
    });

    try {
      expect(iconCache.saveIconToCache('https://new.example', 'data:image/png;base64,new')).toBe(false);
      expect(localStorage.getItem(cacheKeyFor('https://stale.example'))).toBeNull();
    } finally {
      setItem.mockRestore();
    }
  });

  it('prunes once per page load through cacheExistingAppIcons', async () => {
    seedEntry('https://stale.example', Date.now() - oneWeek - 1);

    await iconCache.cacheExistingAppIcons();

    expect(localStorage.getItem(cacheKeyFor('https://stale.example'))).toBeNull();
  });

  it('serves a fresh valid entry and evicts a stale one on read', () => {
    seedEntry('https://fresh.example', Date.now());
    seedEntry('https://stale.example', Date.now() - oneWeek - 1);

    expect(iconCache.loadIconFromCache('https://fresh.example')).toBe('data:image/png;base64,icon');
    // The stale entry is evicted on the read path, not merely skipped
    expect(iconCache.loadIconFromCache('https://stale.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://stale.example'))).toBeNull();
  });

  it('treats an entry dated in the future as stale on read and sweep', () => {
    const future = Date.now() + 365 * 24 * 60 * 60 * 1000;
    seedEntry('https://future.example', future);
    seedEntry('https://future-sweep.example', future);

    expect(iconCache.loadIconFromCache('https://future.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://future.example'))).toBeNull();

    iconCache.pruneIconCache();
    expect(localStorage.getItem(cacheKeyFor('https://future-sweep.example'))).toBeNull();
  });

  it('does not serve a legacy entry written without a version', () => {
    seedEntry('https://legacy.example', Date.now(), {});

    expect(iconCache.loadIconFromCache('https://legacy.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://legacy.example'))).toBeNull();
  });

  it('does not serve a JSON-parseable entry with a non-string dataUrl', () => {
    localStorage.setItem(
      cacheKeyFor('https://numeric-dataurl.example'),
      JSON.stringify({ url: 'https://numeric-dataurl.example', dataUrl: 42, timestamp: Date.now() })
    );
    localStorage.setItem(
      cacheKeyFor('https://object-dataurl.example'),
      JSON.stringify({ url: 'https://object-dataurl.example', dataUrl: { nope: true }, timestamp: Date.now() })
    );

    expect(iconCache.loadIconFromCache('https://numeric-dataurl.example')).toBeNull();
    expect(iconCache.loadIconFromCache('https://object-dataurl.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://numeric-dataurl.example'))).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://object-dataurl.example'))).toBeNull();
  });

  it('does not let a non-finite timestamp bypass the TTL on read', () => {
    localStorage.setItem(
      cacheKeyFor('https://nan-timestamp.example'),
      JSON.stringify({ url: 'https://nan-timestamp.example', dataUrl: 'data:image/png;base64,icon', timestamp: 'not-a-number' })
    );

    expect(iconCache.loadIconFromCache('https://nan-timestamp.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://nan-timestamp.example'))).toBeNull();
  });

  it('rejects an entry whose stored url does not match the requested one', () => {
    localStorage.setItem(
      cacheKeyFor('https://requested.example'),
      JSON.stringify({ url: 'https://different.example', dataUrl: 'data:image/png;base64,icon', timestamp: Date.now() })
    );

    expect(iconCache.loadIconFromCache('https://requested.example')).toBeNull();
    expect(localStorage.getItem(cacheKeyFor('https://requested.example'))).toBeNull();
  });
});

describe('VisibilityInterval', () => {
  it('is globally available', () => {
    expect(typeof VisibilityInterval).toBe('function');
  });

  it('continues running after a callback error', () => {
    vi.useFakeTimers();

    const error = new Error('temporary failure');
    const callback = vi.fn()
      .mockImplementationOnce(() => {
        throw error;
      });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const interval = new VisibilityInterval(callback, 1000);

    try {
      vi.advanceTimersByTime(2000);

      expect(callback).toHaveBeenCalledTimes(2);
      expect(consoleError).toHaveBeenCalledWith('VisibilityInterval callback error:', error);
      expect(interval.isRunning).toBe(true);
    } finally {
      interval.destroy();
      consoleError.mockRestore();
      vi.useRealTimers();
    }
  });

  it('catches and logs a throwing runImmediately constructor callback and still starts', () => {
    vi.useFakeTimers();

    const error = new Error('constructor failure');
    const callback = vi.fn()
      .mockImplementationOnce(() => {
        throw error;
      });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let interval;

    try {
      interval = new VisibilityInterval(callback, 1000, true);

      expect(callback).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith('VisibilityInterval callback error:', error);
      expect(interval.isRunning).toBe(true);

      vi.advanceTimersByTime(1000);
      expect(callback).toHaveBeenCalledTimes(2);
      expect(interval.isRunning).toBe(true);
    } finally {
      if (interval) interval.destroy();
      consoleError.mockRestore();
      vi.useRealTimers();
    }
  });

  it('catches and logs a throwing runOnResume callback without starving later visibility subscribers', () => {
    vi.useFakeTimers();

    const error = new Error('resume failure');
    const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
    const callback = vi.fn()
      .mockImplementationOnce(() => {
        throw error;
      });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const laterSubscriber = vi.fn();
    let interval;
    let unsubscribe;

    try {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      interval = new VisibilityInterval(callback, 1000);
      unsubscribe = visibilityManager.onChange(laterSubscriber);

      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(callback).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith('VisibilityInterval callback error:', error);
      expect(laterSubscriber).toHaveBeenCalledWith(true);
    } finally {
      if (unsubscribe) unsubscribe();
      if (interval && typeof interval.destroy === 'function') interval.destroy();

      if (originalHiddenDescriptor) {
        Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
      } else {
        delete document.hidden;
      }
      consoleError.mockRestore();
      vi.useRealTimers();
    }
  });

  const visibilityResumeCases = [
    {
      name: 'visibilitychange',
      target: document,
    },
    {
      name: 'focus',
      target: window,
    },
    {
      name: 'pageshow',
      target: window,
    },
  ];

  visibilityResumeCases.forEach(({ name, target }) => {
    it(`pauses while hidden and resumes on ${name}`, () => {
      vi.useFakeTimers();

      const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
      const callback = vi.fn();
      let interval;

      try {
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        interval = new VisibilityInterval(callback, 1000);

        expect(callback).not.toHaveBeenCalled();

        vi.advanceTimersByTime(1000);
        expect(callback).toHaveBeenCalledTimes(1);

        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));

        vi.advanceTimersByTime(2000);
        expect(callback).toHaveBeenCalledTimes(1);

        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        target.dispatchEvent(new Event(name));

        expect(callback).toHaveBeenCalledTimes(2);

        vi.advanceTimersByTime(1000);
        expect(callback).toHaveBeenCalledTimes(3);
      } finally {
        if (interval && typeof interval.destroy === 'function') {
          interval.destroy();
        }

        if (originalHiddenDescriptor) {
          Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
        } else {
          delete document.hidden;
        }
        vi.useRealTimers();
      }
    });
  });

  it('does not invoke the callback immediately on resume when runOnResume is false', () => {
    vi.useFakeTimers();

    const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
    const callback = vi.fn();
    let interval;

    try {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      interval = new VisibilityInterval(callback, 1000, false, false);

      expect(callback).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1000);
      expect(callback).toHaveBeenCalledTimes(1);

      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      // Resume restarts the interval without an immediate sync call.
      expect(callback).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(1000);
      expect(callback).toHaveBeenCalledTimes(2);
    } finally {
      if (interval && typeof interval.destroy === 'function') {
        interval.destroy();
      }

      if (originalHiddenDescriptor) {
        Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
      } else {
        delete document.hidden;
      }
      vi.useRealTimers();
    }
  });
});

describe('visibilityManager', () => {
  it('is globally available', () => {
    expect(typeof visibilityManager).toBe('object');
  });

  it('still notifies later subscribers when an earlier subscriber throws', () => {
    const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const error = new Error('subscriber failure');
    const throwingSubscriber = vi.fn(() => {
      throw error;
    });
    const laterSubscriber = vi.fn();
    let unsubscribeThrowing;
    let unsubscribeLater;

    try {
      Object.defineProperty(document, 'hidden', { value: false, configurable: true });
      unsubscribeThrowing = visibilityManager.onChange(throwingSubscriber);
      unsubscribeLater = visibilityManager.onChange(laterSubscriber);

      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));

      expect(throwingSubscriber).toHaveBeenCalledWith(false);
      expect(laterSubscriber).toHaveBeenCalledWith(false);
      expect(consoleError).toHaveBeenCalledWith('visibilityManager subscriber error:', error);
    } finally {
      if (unsubscribeThrowing) unsubscribeThrowing();
      if (unsubscribeLater) unsubscribeLater();

      if (originalHiddenDescriptor) {
        Object.defineProperty(document, 'hidden', originalHiddenDescriptor);
      } else {
        delete document.hidden;
      }
      consoleError.mockRestore();
    }
  });
});

describe('icon URL validation', () => {
  it('accepts relative and root-relative image paths and rejects unsafe schemes', () => {
    expect(validateIconUrl('images/icons/ai.svg')).toBe('images/icons/ai.svg');
    expect(validateIconUrl('/images/icons/ai.svg')).toBe('/images/icons/ai.svg');
    expect(validateIconUrl('./icons/app.png')).toBe('./icons/app.png');
    expect(validateIconUrl('https://example.com/icon.png')).toBe('https://example.com/icon.png');
    expect(validateIconUrl('data:image/png;base64,AAA')).toBe('data:image/png;base64,AAA');
    expect(validateIconUrl('javascript:alert(1)')).toBeNull();
    expect(validateIconUrl('data:text/html,alert(1)')).toBeNull();
  });
});

describe('readStoredJson', () => {
  it('returns the parsed value when it passes isValid', () => {
    localStorage.setItem('json-key', '[1,2]');
    expect(readStoredJson('json-key', { fallback: () => null, isValid: Array.isArray })).toEqual([1, 2]);
  });

  it('returns a fresh fallback for missing, invalid, and unparseable values', () => {
    const fallback = () => ({ a: 1 });
    const options = { fallback, isValid: Array.isArray };

    const missingA = readStoredJson('missing-key', { fallback });
    const missingB = readStoredJson('missing-key', { fallback });
    expect(missingA).toEqual({ a: 1 });
    expect(missingA).not.toBe(missingB);

    localStorage.setItem('json-key', '"text"');
    const invalidA = readStoredJson('json-key', options);
    const invalidB = readStoredJson('json-key', options);
    expect(invalidA).toEqual({ a: 1 });
    expect(invalidA).not.toBe(invalidB);

    localStorage.setItem('json-key', '{bad');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const badA = readStoredJson('json-key', { fallback, warnLabel: 'bad json' });
    const badB = readStoredJson('json-key', { fallback, warnLabel: 'bad json' });
    expect(badA).toEqual({ a: 1 });
    expect(badA).not.toBe(badB);
    expect(warn).toHaveBeenCalledWith('bad json', expect.any(Error));
    warn.mockRestore();
  });
});

describe('readOptInFlag', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns true only when the stored value is exactly "true"', () => {
    localStorage.setItem('opt-in', 'true');
    expect(window.readOptInFlag('opt-in')).toBe(true);

    localStorage.setItem('opt-in', 'false');
    expect(window.readOptInFlag('opt-in')).toBe(false);

    localStorage.removeItem('opt-in');
    expect(window.readOptInFlag('opt-in')).toBe(false);
  });

  it('returns false and warns with the supplied label when the read fails', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(window.readOptInFlag('opt-in', 'Failed to read opt-in:')).toBe(false);
    expect(warn).toHaveBeenCalledWith('Failed to read opt-in:', expect.any(Error));
  });

  it('returns false silently when the read fails without a label', () => {
    vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(window.readOptInFlag('opt-in')).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('copyTextToClipboard', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete navigator.clipboard;
    delete document.execCommand;
  });

  it('uses navigator.clipboard.writeText when it succeeds', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    document.execCommand = vi.fn();

    await expect(window.copyTextToClipboard('hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
    expect(document.execCommand).not.toHaveBeenCalled();
  });

  it('falls back to execCommand when writeText rejects and returns its boolean', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    document.execCommand = vi.fn().mockReturnValue(false);
    const textareaCount = document.querySelectorAll('textarea').length;

    await expect(window.copyTextToClipboard('hello')).resolves.toBe(false);
    expect(document.execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelectorAll('textarea').length).toBe(textareaCount);
  });

  it('rejects when execCommand throws and removes the textarea', async () => {
    delete navigator.clipboard;
    document.execCommand = vi.fn(() => { throw new Error('boom'); });
    const textareaCount = document.querySelectorAll('textarea').length;

    await expect(window.copyTextToClipboard('hello')).rejects.toThrow('boom');
    expect(document.querySelectorAll('textarea').length).toBe(textareaCount);
  });
});

describe('findCorruptBackupSlot', () => {
  it('returns the existing slot holding the same payload', () => {
    localStorage.setItem('x_corrupt_backup', 'first');
    localStorage.setItem('x_corrupt_backup_1', 'second');
    expect(window.findCorruptBackupSlot('x_corrupt_backup', 'second', { separator: '_' }))
      .toEqual({ key: 'x_corrupt_backup_1', alreadyPreserved: true });
  });

  it('claims the first free slot using the given separator', () => {
    localStorage.setItem('todos_corrupt_backup', 'first');
    localStorage.setItem('todos_corrupt_backup.1', 'second');
    expect(window.findCorruptBackupSlot('todos_corrupt_backup', 'new'))
      .toEqual({ key: 'todos_corrupt_backup.2', alreadyPreserved: false });
  });

  it('returns null when every capped slot holds a different payload', () => {
    localStorage.setItem('y_corrupt_backup', 'a');
    localStorage.setItem('y_corrupt_backup_1', 'b');
    expect(window.findCorruptBackupSlot('y_corrupt_backup', 'c', { separator: '_', maxSlots: 2 })).toBeNull();
  });
});

describe('bindOverlayDismiss', () => {
  it('calls onDismiss when the overlay itself is clicked', () => {
    const modal = document.createElement('div');
    const onDismiss = vi.fn();
    window.bindOverlayDismiss(modal, onDismiss);
    modal.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks on child elements of the overlay', () => {
    const modal = document.createElement('div');
    const child = document.createElement('button');
    modal.appendChild(child);
    const onDismiss = vi.fn();
    window.bindOverlayDismiss(modal, onDismiss);
    child.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('does nothing when the modal is missing', () => {
    const onDismiss = vi.fn();
    expect(() => window.bindOverlayDismiss(null, onDismiss)).not.toThrow();
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
