// src/core/utils.js - Common utility functions

(function () {
  'use strict';

  function createUrlValidationResult(status, url, message, originalInput) {
    return {
      status,
      url,
      message,
      originalInput
    };
  }

  function detectUrlInput(input) {
    const hasDot = input.includes('.');
    const isIP = /^(\d{1,3}\.){3}\d{1,3}(:\d+)?$/.test(input);
    const isLocalhost = /^localhost(:\d+)?$/.test(input.toLowerCase());
    const hasProtocol = /^https?:\/\//i.test(input);

    return {
      hasDot,
      isIP,
      isLocalhost,
      hasProtocol,
      looksLikeUrl: hasDot || isIP || isLocalhost || hasProtocol
    };
  }

  function normalizeUrlForParsing(input, hasProtocol) {
    if (hasProtocol) {
      return input;
    }

    return 'https://' + input;
  }

  function validateHostname(hostname, detection, url, originalInput) {
    if (!hostname) {
      return createUrlValidationResult('malformed', null, 'Invalid URL: missing hostname', originalInput);
    }

    const isLocalhostHostname = hostname.toLowerCase() === 'localhost';
    const validHostnameChars = /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;
    if (!validHostnameChars.test(hostname) && !detection.isIP && !isLocalhostHostname) {
      return createUrlValidationResult('malformed', null, 'Invalid URL: hostname contains invalid characters', originalInput);
    }

    const isIpHostname = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
    const hostnameParts = hostname.split('.');
    if (hostnameParts.length > 1 && !detection.isIP && !isIpHostname) {
      const tld = hostnameParts[hostnameParts.length - 1];
      if (tld.length < 2) {
        return createUrlValidationResult('malformed', null, 'Invalid URL: top-level domain too short', originalInput);
      }
      return null;
    }

    if (!detection.isIP && !isIpHostname && !isLocalhostHostname && (url.port || url.pathname.length > 1)) {
      return createUrlValidationResult('malformed', null, 'Invalid URL: incomplete domain name', originalInput);
    }

    return null;
  }

  function validateIpv4Hostname(hostname, originalInput) {
    const ip = hostname.split('.');
    for (const part of ip) {
      const num = parseInt(part, 10);
      if (num > 255) {
        return createUrlValidationResult('malformed', null, 'Invalid URL: IP address out of range', originalInput);
      }
    }

    return null;
  }

  // URL Validation Utility
  // Returns an object with status, url, message, and originalInput
  function validateUrl(input) {
    const originalInput = input.trim();
    
    if (!originalInput) {
      return createUrlValidationResult('undetectable', null, 'Please enter a URL or search query', input);
    }

    const detection = detectUrlInput(originalInput);
    
    if (!detection.looksLikeUrl) {
      return createUrlValidationResult('undetectable', null, 'This URL appears to be invalid. Press Enter to Create', originalInput);
    }

    // Whitespace before the first path/query/fragment delimiter cannot be part of a protocol-less URL, so treat it as a search query.
    const authorityEnd = originalInput.search(/[/?#]/);
    const authority = authorityEnd === -1 ? originalInput : originalInput.slice(0, authorityEnd);
    if (!detection.hasProtocol && /\s/.test(authority)) {
      return createUrlValidationResult('undetectable', null, 'This URL appears to be invalid. Press Enter to Create', originalInput);
    }

    const urlToParse = normalizeUrlForParsing(originalInput, detection.hasProtocol);

    try {
      const url = new URL(urlToParse);
      const hostname = url.hostname;

      const hostnameValidation = validateHostname(hostname, detection, url, originalInput);
      if (hostnameValidation) {
        return hostnameValidation;
      }

      const isIpHostname = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostname);
      if (isIpHostname) {
        const ipValidation = validateIpv4Hostname(hostname, originalInput);
        if (ipValidation) {
          return ipValidation;
        }
      }

      return createUrlValidationResult('valid', url, 'Valid URL', originalInput);

    } catch (e) {
      return createUrlValidationResult('malformed', null, 'Malformed URL: ' + (e.message || 'could not parse'), originalInput);
    }
  }

  function translateValidationMessage(message) {
    if (!message) return '';

    const translateFn = (window.i18n && window.i18n.t) ? window.i18n.t : (key => key);

    const messageMap = {
      'Please enter a URL or search query': 'validationPleaseEnter',
      'This URL appears to be invalid. Press Enter to Create': 'validationInvalidAppears',
      'Invalid URL: missing hostname': 'validationMissingHostname',
      'Invalid URL: hostname contains invalid characters': 'validationInvalidChars',
      'Invalid URL: top-level domain too short': 'validationTldTooShort',
      'Invalid URL: incomplete domain name': 'validationIncompleteDomain',
      'Invalid URL: IP address out of range': 'validationIpOutOfRange',
      'Valid URL': 'validationValid',
      'Search is unavailable in this browser.': 'validationSearchUnavailable'
    };

    if (message.startsWith('Malformed URL:')) {
      return translateFn('validationMalformed');
    }

    const key = messageMap[message];
    return key ? translateFn(key) : message;
  }

  // Icon cache bounds. Entries older than the TTL or beyond the count cap are
  // pruned so abandoned icons do not accumulate in localStorage (and, via the
  // storage bridge, chrome.storage.local) indefinitely.
  const ICON_CACHE_PREFIX = 'iconCache_';
  const ICON_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
  const ICON_CACHE_MAX_ENTRIES = 100;
  // Bump when the stored icon format changes. Entries without the current
  // version (e.g. raw favicons cached before resampling) are treated as invalid.
  const ICON_CACHE_VERSION = 2;

  function getIconCacheKey(iconUrl) {
    return `${ICON_CACHE_PREFIX}${btoa(encodeURIComponent(iconUrl))}`;
  }

  // A cache entry is usable only when it carries a string url/dataUrl and a
  // finite timestamp. Shared by the read path and the sweep so both agree on
  // what constitutes a valid entry: a JSON-parseable but malformed entry must
  // never be served, and a NaN timestamp must not bypass the TTL.
  function isIconCacheEntry(entry) {
    return !!(
      entry &&
      typeof entry.url === 'string' &&
      typeof entry.dataUrl === 'string' &&
      entry.version === ICON_CACHE_VERSION &&
      Number.isFinite(entry.timestamp)
    );
  }

  // Icon caching utilities
  const ICON_FETCH_TIMEOUT_MS = 6000;
  const ICON_RENDER_SIZE = 128;

  const ANIMATION_SCAN_BYTES = 65536;

  function readAscii(bytes, offset, length) {
    if (offset + length > bytes.length) return '';
    return String.fromCharCode(...bytes.subarray(offset, offset + length));
  }

  function readU32(bytes, offset, littleEndian) {
    if (offset + 4 > bytes.length) return 0;
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 4);
    return view.getUint32(0, littleEndian);
  }

  function isGifHead(bytes) {
    return readAscii(bytes, 0, 3) === 'GIF';
  }

  function isWebpHead(bytes) {
    return readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WEBP';
  }

  function isPngHead(bytes) {
    return readAscii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n';
  }

  // Returns the raw box size (0 means "to end of file", 1 means 64-bit size)
  // and the offset of the major brand, or null when there is no ftyp box.
  function readFtypBox(bytes) {
    if (readAscii(bytes, 4, 4) !== 'ftyp') return null;
    const size = readU32(bytes, 0, false);
    if (size === 1) {
      return {
        boxSize: readU32(bytes, 8, false) * 0x100000000 + readU32(bytes, 12, false),
        brandOffset: 16,
      };
    }
    return { boxSize: size === 0 ? bytes.length : size, brandOffset: 8 };
  }

  // createImageBitmap keeps only the first frame, so animated images must keep
  // their original bytes. Detection sniffs the container signature rather than
  // trusting the Content-Type header, since the decoder does the same.
  function isAnimatedImageHead(bytes) {
    if (isGifHead(bytes)) return true;

    if (isWebpHead(bytes)) {
      let offset = 12;
      while (offset + 8 <= bytes.length) {
        const type = readAscii(bytes, offset, 4);
        const size = readU32(bytes, offset + 4, true);
        if (type === 'ANIM') return true;
        // VP8X flags byte at chunk data offset 0; bit 0x02 marks animation.
        if (type === 'VP8X' && (bytes[offset + 8] & 0x02)) return true;
        offset += 8 + size + (size % 2);
      }
      return false;
    }

    if (isPngHead(bytes)) {
      let offset = 8;
      while (offset + 8 <= bytes.length) {
        const type = readAscii(bytes, offset + 4, 4);
        if (type === 'acTL') return true;
        if (type === 'IDAT') return false;
        offset += 12 + readU32(bytes, offset, false);
      }
      return false;
    }

    const ftyp = readFtypBox(bytes);
    if (ftyp) {
      const boxSize = Math.min(ftyp.boxSize, bytes.length);
      for (let offset = ftyp.brandOffset; offset + 4 <= boxSize; offset += 4) {
        if (readAscii(bytes, offset, 4) === 'avis') return true;
      }
    }

    return false;
  }

  // Servers often send rasters as application/octet-stream or with no type,
  // so classification sniffs the leading bytes instead of trusting Content-Type.
  async function readIconHead(blob) {
    const headBuffer = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsArrayBuffer(blob.slice(0, ANIMATION_SCAN_BYTES));
    });
    return new Uint8Array(headBuffer);
  }

  // ISO-BMFF major brands for still HEIF/AVIF images; MP4/QuickTime brands are excluded.
  const STILL_IMAGE_FTYP_BRANDS = ['avif', 'heic', 'heix', 'mif1'];

  function isRasterImageHead(bytes) {
    if (isPngHead(bytes)) return true;
    if (readAscii(bytes, 0, 3) === '\xFF\xD8\xFF') return true;
    if (isGifHead(bytes)) return true;
    if (isWebpHead(bytes)) return true;
    if (readAscii(bytes, 0, 2) === 'BM') return true;
    if (readAscii(bytes, 0, 4) === '\x00\x00\x01\x00') return true;
    const ftyp = readFtypBox(bytes);
    if (ftyp) return STILL_IMAGE_FTYP_BRANDS.includes(readAscii(bytes, ftyp.brandOffset, 4));
    return false;
  }

  // True for static raster icons (not SVG, not animated) that should have been
  // resampled. Used to avoid caching their raw bytes when resampling fails.
  async function isStaticRasterIconBlob(blob) {
    const head = await readIconHead(blob);
    return isRasterImageHead(head) && !isAnimatedImageHead(head);
  }

  // Redraw raster icons at a fixed size with high-quality smoothing so tiles
  // don't show raw, jagged favicon edges. Returns null when processing is
  // unsupported or fails, letting the caller keep the original bytes.
  async function resampleIconBlob(blob) {
    if (typeof createImageBitmap !== 'function') return null;
    let bitmap = null;
    try {
      const head = await readIconHead(blob);
      if (!isRasterImageHead(head) || isAnimatedImageHead(head)) return null;
      bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = ICON_RENDER_SIZE;
      canvas.height = ICON_RENDER_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      const scale = Math.min(ICON_RENDER_SIZE / bitmap.width, ICON_RENDER_SIZE / bitmap.height);
      const width = bitmap.width * scale;
      const height = bitmap.height * scale;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, (ICON_RENDER_SIZE - width) / 2, (ICON_RENDER_SIZE - height) / 2, width, height);
      const dataUrl = canvas.toDataURL('image/png');
      return dataUrl.startsWith('data:image/png') ? dataUrl : null;
    } catch {
      return null;
    } finally {
      bitmap?.close?.();
    }
  }

  // Runs task(signal) with an abort timer that stays active until task settles.
  const runWithAbortTimeout = async (timeoutMs, task) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await task(controller.signal);
    } finally {
      clearTimeout(timeoutId);
    }
  };

  // Shared quota-exceeded recovery: warn, then free space so later caches succeed.
  const recoverFromIconCacheQuota = (cache) => {
    console.warn('localStorage quota exceeded, cannot cache icon');
    try {
      cache.pruneIconCache();
    } catch (pruneError) {
      console.warn('Failed to prune icon cache after quota error:', pruneError);
    }
  };

  const iconCache = {
    // Fetch an icon and convert to data URL
    async fetchIconAsDataUrl(iconUrl) {
      if (!iconUrl || typeof iconUrl !== 'string' || (!iconUrl.startsWith('http') && !iconUrl.startsWith('data:'))) {
        return null;
      }
      try {
        return await runWithAbortTimeout(ICON_FETCH_TIMEOUT_MS, async (signal) => {
          const response = await fetch(iconUrl, { signal });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          const resampled = await resampleIconBlob(blob);
          if (resampled) return resampled;
          // A static raster that failed to resample would otherwise be cached as
          // unsmoothed raw bytes under the current version; skip caching so the
          // next load retries the resample.
          if (await isStaticRasterIconBlob(blob)) return null;
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        });
      } catch (error) {
        console.warn('Failed to fetch icon:', iconUrl, error);
        return null;
      }
    },

    // Save icon to localStorage cache
    saveIconToCache(iconUrl, dataUrl) {
      if (!dataUrl) return false;
      try {
        const cacheKey = getIconCacheKey(iconUrl);
        const cacheEntry = {
          url: iconUrl,
          dataUrl: dataUrl,
          version: ICON_CACHE_VERSION,
          timestamp: Date.now()
        };
        const persisted = localStorage.setItem(cacheKey, JSON.stringify(cacheEntry));
        if (persisted === false) { // NOSONAR
          recoverFromIconCacheQuota(this);
          return false;
        }
        return true;
      } catch (error) {
        const isQuotaError = error && (
          error.name === 'QuotaExceededError' ||
          error.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
          error.code === 22
        );
        if (isQuotaError) {
          recoverFromIconCacheQuota(this);
        } else {
          console.warn('Failed to cache icon:', error);
        }
        return false;
      }
    },

    // Load icon from cache
    loadIconFromCache(iconUrl) {
      try {
        const cacheKey = getIconCacheKey(iconUrl);
        const cached = localStorage.getItem(cacheKey);
        if (!cached) return null;

        const entry = JSON.parse(cached);
        // Mirror the sweep's structural checks so a JSON-parseable but malformed
        // entry is never served (and a NaN timestamp cannot bypass the TTL).
        // Drop it now rather than waiting for the next prune, which only runs
        // once per page load or on quota-exceeded.
        if (!isIconCacheEntry(entry) || entry.url !== iconUrl) {
          localStorage.removeItem(cacheKey);
          return null;
        }
        // Check if cache is stale (older than 7 days or dated in the future)
        const age = Date.now() - entry.timestamp;
        if (age < 0 || age > ICON_CACHE_TTL_MS) {
          localStorage.removeItem(cacheKey);
          return null;
        }
        return entry.dataUrl;
      } catch (error) {
        console.warn('Failed to load cached icon:', error);
        return null;
      }
    },

    // Remove stale, corrupt, or overflowing icon cache entries. Entries are
    // otherwise only evicted when the same URL is re-read, so abandoned icons
    // would accumulate forever. Runs on quota-exceeded failure and once per
    // page load via cacheExistingAppIcons; sweeping on every write would turn
    // the startup cache of many icons into an O(N²) scan.
    pruneIconCache() {
      const now = Date.now();
      const freshEntries = [];

      for (let index = localStorage.length - 1; index >= 0; index -= 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith(ICON_CACHE_PREFIX)) continue;

        let entry = null;
        try {
          const raw = localStorage.getItem(key);
          const parsed = raw ? JSON.parse(raw) : null;
          if (isIconCacheEntry(parsed)) {
            entry = parsed;
          }
        } catch {
          // Corrupt entry — drop it so the sweep can continue
        }

        if (!entry || now - entry.timestamp < 0 || now - entry.timestamp > ICON_CACHE_TTL_MS) {
          localStorage.removeItem(key);
          continue;
        }

        freshEntries.push({ key, timestamp: entry.timestamp });
      }

      // Keep the newest entries when the count cap is exceeded
      if (freshEntries.length > ICON_CACHE_MAX_ENTRIES) {
        freshEntries.sort((a, b) => a.timestamp - b.timestamp);
        const overflow = freshEntries.length - ICON_CACHE_MAX_ENTRIES;
        for (let index = 0; index < overflow; index += 1) {
          localStorage.removeItem(freshEntries[index].key);
        }
      }
    },

    // Get icon URL with caching
    async getIconWithCache(iconUrl) {
      // data: URLs already carry their payload, so caching one would persist a
      // second copy of it (plus a key proportional to its size) in localStorage,
      // defeating upload size caps like MAX_THUMBNAIL_ICON_FILE_BYTES (#1139).
      if (typeof iconUrl === 'string' && iconUrl.startsWith('data:')) {
        return iconUrl;
      }

      // Check cache first
      const cached = this.loadIconFromCache(iconUrl);
      if (cached) return cached;

      // Fetch and cache
      const dataUrl = await this.fetchIconAsDataUrl(iconUrl);
      if (dataUrl) {
        this.saveIconToCache(iconUrl, dataUrl);
      }
      return dataUrl || iconUrl; // Return original URL if caching fails
    },

    // Check if we're offline
    isOffline() {
      return !navigator.onLine;
    },

    // Get icon URL with offline support
    async getIconUrl(iconUrl) {
      // If offline, try cache
      if (this.isOffline()) {
        const cached = this.loadIconFromCache(iconUrl);
        return cached || iconUrl; // Return cached or original
      }

      // Online: use cache with network fallback
      return this.getIconWithCache(iconUrl);
    },

    // Cache icons for existing apps
    async cacheExistingAppIcons() {
      try {
        this.pruneIconCache();
        const apps = window.AppGridState.getCustomApps();
        const appSnapshotsById = new Map(
          apps.map((app) => [app.id, {
            url: app.url,
            icon: app.icon,
            cachedIcon: app.cachedIcon
          }])
        );
        // Re-resolve every icon, not only those missing a cachedIcon: records
        // saved before resampling keep raw favicons that would otherwise never
        // be refreshed. The versioned icon cache makes this a cheap read for
        // icons that are already current.
        const promises = apps.map(async (app) => {
          if (app.icon) {
            try {
              const cachedIcon = await this.getIconWithCache(app.icon);
              if (cachedIcon && cachedIcon !== app.icon && cachedIcon !== app.cachedIcon) {
                app.cachedIcon = cachedIcon;
              }
            } catch (error) {
              console.warn(`Failed to cache icon for ${app.name}:`, error);
            }
          }
          return app;
        });

        const updatedApps = await Promise.all(promises);
        const cachedIconsById = new Map(
          updatedApps
            .filter((app) => app.cachedIcon)
            .map((app) => [app.id, app.cachedIcon])
        );

        window.AppGridState.updateCustomApps((latestApps) => {
          return latestApps.map((app) => {
            const cachedIcon = cachedIconsById.get(app.id);
            const snapshot = appSnapshotsById.get(app.id);
            if (
              !cachedIcon ||
              !snapshot ||
              cachedIcon === app.cachedIcon ||
              app.cachedIcon !== snapshot.cachedIcon ||
              app.url !== snapshot.url ||
              app.icon !== snapshot.icon
            ) {
              return app;
            }

            return {
              ...app,
              cachedIcon
            };
          });
        });
        return updatedApps;
      } catch (error) {
        console.warn('Failed to cache existing app icons:', error);
        return [];
      }
    }
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storageBridgeWriteError', (event) => {
      const detail = event?.detail ?? {};
      const key = detail.key;
      if (typeof key !== 'string' || !key.startsWith(ICON_CACHE_PREFIX)) {
        return;
      }
      const failedValue = detail.value;
      try {
        const current = localStorage.getItem(key);
        if (current !== null) {
          if (typeof failedValue === 'string') {
            if (current === failedValue) {
              localStorage.removeItem(key);
            }
          } else {
            localStorage.removeItem(key);
          }
        }
      } catch {
        // best-effort cleanup
      }
      try {
        iconCache.pruneIconCache();
      } catch (error) {
        console.warn('Failed to prune icon cache after async quota error:', error);
      }
    });
  }

  // Page Visibility Manager - handles background tab optimizations
  const visibilityManager = {
    isVisible: !document.hidden,
    callbacks: [],

    syncVisibility() {
      const wasVisible = this.isVisible;
      this.isVisible = !document.hidden;

      if (wasVisible !== this.isVisible) {
        // Snapshot the callback list so unsubscribe/remove logic during one
        // handler does not skip the next subscriber. Guard each callback so
        // one throwing subscriber cannot starve the rest.
        this.callbacks.slice().forEach(cb => {
          try {
            cb(this.isVisible);
          } catch (error) {
            console.error('visibilityManager subscriber error:', error);
          }
        });
      }
    },

    init() {
      const handleVisibilityChange = () => this.syncVisibility();

      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('focus', handleVisibilityChange);
      window.addEventListener('pageshow', handleVisibilityChange);
    },

    onChange(callback) {
      this.callbacks.push(callback);
      return () => {
        const index = this.callbacks.indexOf(callback);
        if (index > -1) this.callbacks.splice(index, 1);
      };
    },

    whenVisible(callback) {
      if (this.isVisible) callback();
      else {
        const unsubscribe = this.onChange((visible) => {
          if (visible) {
            callback();
            unsubscribe();
          }
        });
      }
    }
  };

  // Visibility-aware interval manager.
  // runImmediately (default false) runs the callback once at construction
  // time. runOnResume (default true) runs the callback when the tab becomes
  // visible; pass false to wait out the full interval so cadence-sensitive
  // consumers (e.g. background rotation) do not advance the moment the tab
  // returns.
  class VisibilityInterval {
    constructor(callback, interval, runImmediately = false, runOnResume = true) {
      this.callback = callback;
      this.interval = interval;
      this.intervalId = null;
      this.isRunning = false;

      if (runImmediately) this.runCallback();

      this.start();

      // Subscribe to visibility changes
      this.unsubscribe = visibilityManager.onChange((visible) => {
        if (visible) {
          this.start();
          // Sync immediately when becoming visible
          if (runOnResume) this.runCallback();
        } else {
          this.stop();
        }
      });
    }

    runCallback() {
      try {
        this.callback();
      } catch (error) {
        console.error('VisibilityInterval callback error:', error);
      }
    }

    start() {
      if (this.isRunning || !visibilityManager.isVisible) return;
      this.isRunning = true;
      this.intervalId = setInterval(() => {
        this.runCallback();
      }, this.interval);
    }

    stop() {
      this.isRunning = false;
      if (this.intervalId) {
        clearInterval(this.intervalId);
        this.intervalId = null;
      }
    }

    destroy() {
      this.stop();
      if (this.unsubscribe) this.unsubscribe();
    }
  }

  // Falls back to a plain setInterval when VisibilityInterval is unavailable.
  // Always returns a handle with destroy(), so callers need no type check.
  function createVisibilityTimer(callback, ms, ...flags) {
    if (window.VisibilityInterval) {
      return new window.VisibilityInterval(callback, ms, ...flags);
    }
    const [runImmediately] = flags;
    if (runImmediately) callback();
    const intervalId = window.setInterval(callback, ms);
    return {
      destroy: function () {
        window.clearInterval(intervalId);
      }
    };
  }

  // Initialize visibility manager
  visibilityManager.init();

  // Validate icon URLs to reject javascript: and other unsafe schemes
  function validateIconUrl(url) {
    if (!url || typeof url !== 'string') return null;
    const trimmed = url.trim();

    // If the value contains a scheme (eg. "http:", "javascript:") only
    // allow the safe schemes we explicitly permit. This rejects dangerous
    // pseudo-schemes like "javascript:" while allowing http(s) and data images.
    const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
    if (hasScheme) {
      if (/^https?:\/\//i.test(trimmed) || /^data:image\//i.test(trimmed)) {
        return trimmed;
      }
      return null;
    }

    // No scheme -> treat as a relative or root-relative path. Allow it if it
    // doesn't contain suspicious characters (whitespace or markup characters).
    // This permits values like "images/icon.svg", "./icons/app.png" and
    // "/images/icons/foo.svg" which are common for bundled extension assets.
    if (/^[^\s<>"']+$/.test(trimmed)) {
      return trimmed;
    }

    return null;
  }

  // Escape HTML entities to prevent XSS
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  // Parses a non-null stored integer string and clamps it; returns fallback when invalid.
  function parseClampedIntSetting(raw, fallback, min, max) {
    const parsed = /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback;
  }

  function getClosestSizeOption(size, options) {
    return options.reduce((closest, option) => {
      return Math.abs(option - size) < Math.abs(closest - size) ? option : closest;
    }, options[0]);
  }

  function syncSizeChoiceButtons(groupName, size, options) {
    const activeSize = getClosestSizeOption(size, options);
    const buttons = document.querySelectorAll(`[data-size-group="${groupName}"] .size-choice-button`);
    buttons.forEach((button) => {
      const buttonSize = parseInt(button.dataset.size, 10);
      const isActive = buttonSize === activeSize;
      button.classList.toggle('active', isActive);
      button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  // Reads a boolean setting that is on unless explicitly stored as 'false'.
  function readDefaultOnFlag(key) {
    return localStorage.getItem(key) !== 'false';
  }

  // Reads an opt-in boolean setting that is off unless stored as 'true'.
  // Read errors return false and log warnLabel when one is given.
  function readOptInFlag(key, warnLabel) {
    try {
      return localStorage.getItem(key) === 'true';
    } catch (err) {
      if (warnLabel) console.warn(warnLabel, err);
      return false;
    }
  }

  // fallback is a factory so each call gets a fresh value. Missing, failing,
  // and isValid-rejected values all return fallback() without warning; only a
  // read or parse error logs warnLabel.
  function readStoredJson(key, options) {
    const { fallback, isValid, warnLabel } = options;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback();
      const parsed = JSON.parse(raw);
      return !isValid || isValid(parsed) ? parsed : fallback();
    } catch (err) {
      console.warn(warnLabel, err);
      return fallback();
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[c] || c));
  }

  function useAppIconFallback(image) {
    if (!image) return;
    image.src = 'images/icons/globe.svg';
  }

  document.addEventListener('error', function (event) {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.hasAttribute('data-app-icon')) {
      image.removeAttribute('data-app-icon');
      useAppIconFallback(image);
    }
  }, true);

  function hasHttpScheme(url) {
    return /^https?:\/\//i.test(String(url || '').trim());
  }

  const SAFE_CUSTOM_APP_SCHEMES = new Set([
    'tel',
    'sms',
    'mailto',
    'sip',
    'callto',
    'facetime',
    'geo',
    'magnet',
    'urn',
    'bitcoin'
  ]);
  const IPV4_HOST_RE = /^(\d{1,3}\.){3}\d{1,3}$/;
  const LOCALHOST_RE = /^localhost$/i;

  function isCustomScheme(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed || trimmed === '#' || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return true;
    if (hasHttpScheme(trimmed)) return false;
    if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
    return !looksLikeLegacyHostPort(trimmed);
  }

  function isSafeCustomAppScheme(url) {
    const trimmed = String(url || '').trim();
    const colonIdx = trimmed.indexOf(':');
    return colonIdx > 0 && SAFE_CUSTOM_APP_SCHEMES.has(trimmed.slice(0, colonIdx).toLowerCase());
  }

  function looksLikeLegacyHostPort(url) {
    const trimmed = String(url || '').trim();
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) return false;

    const hostPart = trimmed.slice(0, colonIdx);
    const rest = trimmed.slice(colonIdx + 1);
    const lowerHost = hostPart.toLowerCase();
    return /^\d+(\/|$|\?|#)/.test(rest) && (
      hostPart.includes('.') ||
      LOCALHOST_RE.test(hostPart) ||
      IPV4_HOST_RE.test(hostPart) ||
      (/^[a-zA-Z0-9-]+$/.test(hostPart) && !SAFE_CUSTOM_APP_SCHEMES.has(lowerHost) && lowerHost !== 'javascript' && lowerHost !== 'vbscript')
    );
  }

  function needsSchemeMigration(url) {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed || trimmed === '#' || trimmed.startsWith('/') || trimmed.startsWith('\\')) return false;
    if (hasHttpScheme(trimmed)) return false;
    if (looksLikeLegacyHostPort(trimmed)) return true;
    if (isCustomScheme(trimmed)) return false;

    try {
      const parsed = new URL('https://' + trimmed);
      if (!parsed.hostname) return false;
      if (parsed.hostname.includes(' ') || parsed.hostname.includes('/')) return false;
      if (
        !parsed.hostname.includes('.') &&
        !IPV4_HOST_RE.test(parsed.hostname) &&
        !LOCALHOST_RE.test(parsed.hostname) &&
        !/^[a-zA-Z0-9-]+:\d+/.test(trimmed)
      ) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function normalizeCustomAppUrl(url) {
    if (typeof url !== 'string') return null;

    const trimmed = url.trim();
    if (!trimmed) return null;
    if (trimmed === '#' || trimmed.startsWith('#')) return trimmed;
    if (trimmed.startsWith('//') || trimmed.startsWith('\\')) return null;
    if (trimmed.startsWith('/\\')) return null;
    if (trimmed.startsWith('/')) {
      // The URL parser drops tab/CR/LF anywhere, so "/\t/host" would resolve as "//host".
      const pathOnly = trimmed.replace(/[\t\r\n]/g, '');
      if (pathOnly.startsWith('//') || pathOnly.startsWith('/\\')) return null;
      return pathOnly;
    }

    if (hasHttpScheme(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : null;
      } catch {
        return null;
      }
    }

    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
    if (schemeMatch && !looksLikeLegacyHostPort(trimmed)) {
      return isSafeCustomAppScheme(trimmed) ? trimmed : null;
    }

    return needsSchemeMigration(trimmed) ? 'https://' + trimmed : null;
  }

  function getSafeCustomAppUrl(url) {
    return normalizeCustomAppUrl(url) || '#';
  }

  // Sets an app link's href plus the target/rel pair. Unsafe or unresolvable
  // URLs fall back to '#', which never gets target/rel.
  function applyAppLinkAttributes(element, url, openInNewTab) {
    const safeAppUrl = getSafeCustomAppUrl(url);
    element.setAttribute('href', safeAppUrl);
    applyAppLinkTarget(element, openInNewTab && safeAppUrl !== '#');
    return safeAppUrl;
  }

  function applyAppLinkTarget(element, openInNewTab) {
    if (openInNewTab) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    } else {
      element.removeAttribute('target');
      element.removeAttribute('rel');
    }
  }

  // Validated icon src for an app record, preferring the cached icon.
  function getAppIconSrc(app) {
    const iconUrl = app.cachedIcon || app.icon || '';
    return (window.validateIconUrl ? window.validateIconUrl(iconUrl) : iconUrl) || '';
  }

  // Shared guarded write for feature toggles (#969, #1081, #1142): toast.js
  // may fail to load, so resolve persistFeatureToggle at call time. The storage
  // bridge returns false instead of throwing on a rejected write, so the result
  // must be inspected. Returns whether the write was accepted.
  function persistSetting(key, value) {
    try {
      return typeof window.persistFeatureToggle === 'function'
        ? window.persistFeatureToggle(key, value)
        : localStorage.setItem(key, value) !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (e) {
      console.warn('Failed to save ' + key + ':', e);
      return false;
    }
  }

  // Shared, lazy document-listener manager for picker popups (color/font).
  // The click/keydown pair is attached only while a popup is open, and it
  // always targets the currently active picker. Each picker type creates its
  // own manager so their active slots and refcounts stay independent.
  function createPickerListenerManager() {
    let activePicker = null;
    let listenerRefs = 0;

    function handleDocumentClick(event) {
      const picker = activePicker;
      if (!picker || !picker.isOpen || !picker.pickerElement) return;
      if (!picker.pickerElement.contains(event.target) && !picker.swatch.contains(event.target)) {
        picker.hide();
      }
    }

    function handleDocumentKeydown(event) {
      if (event.key !== 'Escape') return;
      const picker = activePicker;
      if (picker && picker.isOpen) picker.hide();
    }

    return {
      getActive() {
        return activePicker;
      },

      setActive(picker) {
        activePicker = picker;
      },

      retain() {
        listenerRefs += 1;
        if (listenerRefs === 1) {
          document.addEventListener('click', handleDocumentClick);
          document.addEventListener('keydown', handleDocumentKeydown);
        }
      },

      release() {
        if (listenerRefs === 0) return;
        listenerRefs -= 1;
        if (listenerRefs === 0) {
          document.removeEventListener('click', handleDocumentClick);
          document.removeEventListener('keydown', handleDocumentKeydown);
          activePicker = null;
        }
      }
    };
  }

  // Shared open/close lifecycle for picker popups. `position` computes the
  // popup's placement. The previously active picker must hide before this
  // one is marked active, and listeners must be retained before setActive.
  function openPickerPopup(picker, manager, position) {
    if (!picker.isOpen) manager.retain();

    const activePicker = manager.getActive();
    if (activePicker && activePicker !== picker) activePicker.hide();

    position();

    picker.pickerElement.classList.add('visible');
    picker.isOpen = true;
    manager.setActive(picker);
  }

  function closePickerPopup(picker, manager) {
    if (manager.getActive() === picker) manager.setActive(null);
    if (picker.isOpen) {
      picker.isOpen = false;
      manager.release();
    }
    if (picker.pickerElement) {
      picker.pickerElement.classList.remove('visible');
    }
  }

  // Detaches a picker's popup and swatch from the DOM and restores the
  // original input that the swatch replaced.
  function removePickerDom(picker) {
    if (picker.pickerElement && picker.pickerElement.parentNode) {
      picker.pickerElement.parentNode.removeChild(picker.pickerElement);
      picker.pickerElement = null;
    }
    if (picker.swatch && picker.swatch.parentNode) {
      picker.swatch.parentNode.removeChild(picker.swatch);
      if (picker.swatch._originalInput) {
        picker.swatch._originalInput.style.display = '';
      }
    }
  }

  // Local calendar date as YYYY-MM-DD (not UTC, so it matches the user's day).
  function formatLocalDateISO(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  }

  // RFC 4122 v4 UUID, preferring crypto.randomUUID when available.
  function generateUuidV4() {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }

    const randomBytes = new Uint8Array(16);
    crypto.getRandomValues(randomBytes);
    randomBytes[6] = (randomBytes[6] & 0x0f) | 0x40;
    randomBytes[8] = (randomBytes[8] & 0x3f) | 0x80;
    const hex = Array.from(randomBytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Fisher-Yates over crypto.getRandomValues with rejection sampling; returns a shuffled copy.
  function secureShuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const randomValue = new Uint32Array(1);
      const range = i + 1;
      const maxUnbiasedValue = Math.floor(0x100000000 / range) * range;
      do {
        crypto.getRandomValues(randomValue);
      } while (randomValue[0] >= maxUnbiasedValue);
      const j = randomValue[0] % range;
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  // Parse "HH:MM" string into minutes since midnight
  function parseTimeMinutes(timeStr) {
    const parts = String(timeStr).split(':');
    if (parts.length !== 2) return 0;
    const h = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    if (isNaN(h) || isNaN(m)) return 0;
    return h * 60 + m;
  }

  // Pick the active side of a two-boundary daily schedule. The first label
  // applies from firstStart up to secondStart; otherwise the second label applies.
  // Inverted windows (firstStart > secondStart) and equal times resolve to the
  // second label's window accordingly.
  function pickScheduledSide(currentMinutes, firstStartMinutes, secondStartMinutes, firstLabel, secondLabel) {
    if (firstStartMinutes < secondStartMinutes) {
      return (currentMinutes >= firstStartMinutes && currentMinutes < secondStartMinutes) ? firstLabel : secondLabel;
    }
    if (firstStartMinutes > secondStartMinutes) {
      return (currentMinutes >= secondStartMinutes && currentMinutes < firstStartMinutes) ? secondLabel : firstLabel;
    }
    return secondLabel;
  }

  // Enter during IME composition must not submit. keyCode 229 is the fallback for
  // browsers that do not set isComposing on keydown.
  function isImeComposingKeyEvent(event) {
    return Boolean(event.isComposing) || event.keyCode === 229; // NOSONAR deprecated keyCode is the intended fallback
  }

  // Make utilities available globally
  window.isImeComposingKeyEvent = isImeComposingKeyEvent;
  window.generateUuidV4 = generateUuidV4;
  window.secureShuffle = secureShuffle;
  window.formatLocalDateISO = formatLocalDateISO;
  window.parseTimeMinutes = parseTimeMinutes;
  window.pickScheduledSide = pickScheduledSide;

  // Opens a feature now if isReady() holds, otherwise loads its script first
  // and calls open() once it resolves.
  window.openFeatureWhenReady = function openFeatureWhenReady(source, isReady, open, label) {
    if (isReady()) {
      open();
    } else if (window.loadFeatureScript) {
      window.loadFeatureScript(source).then(open, function (error) {
        console.error('Failed to load ' + label + ':', error);
      });
    }
  };

  // Shared video-background reset; callers pass their own transition-timeout clearer and pause/load wrappers
  function resetBackgroundVideoEl(videoEl, unloadSource, { clearTransitionTimeout, pause, load }) {
    if (!videoEl) return;

    clearTransitionTimeout();

    videoEl.oncanplaythrough = null;
    videoEl.onloadeddata = null;
    videoEl.onplaying = null;
    videoEl.onloadedmetadata = null;
    videoEl.onerror = null;
    videoEl.onpause = null;

    videoEl.classList.remove('active', 'ready', 'loading');
    videoEl.classList.add('hidden');
    pause(videoEl);

    delete videoEl.dataset.currentBg;
    delete videoEl.dataset.wasPlaying;
    delete videoEl.dataset.reducedMotionPaused;
    delete videoEl.dataset.crossfadeTriggered;
    delete videoEl.dataset.lastPauseTime;
    delete videoEl.dataset.resumeAttempts;

    videoEl.autoplay = false;
    videoEl.muted = true;

    if (!unloadSource) return;

    const sourceEl = videoEl.querySelector('source');
    if (!sourceEl) return;

    sourceEl.removeAttribute('src');
    sourceEl.type = 'video/mp4';
    load(videoEl);
  }

  // Assigns the on* lifecycle handlers for a background video element
  function bindVideoHandlers(videoEl, handlers) {
    videoEl.oncanplaythrough = handlers.canPlayThrough;
    videoEl.onloadeddata = handlers.loadedData;
    videoEl.onplaying = handlers.playing;
    videoEl.onloadedmetadata = handlers.loadedMetadata;
    videoEl.onerror = handlers.error;
    videoEl.onpause = handlers.pause;
  }

  // Returns a once-per-load crossfade trigger. `isStale` gates stale requests;
  // `onReady` runs after the guard passes and owns autoplay, reduced-motion and reveal behavior.
  function createVideoCrossfadeTrigger(videoEl, { isStale, onReady }) {
    return function triggerCrossfade() {
      if (videoEl.dataset.crossfadeTriggered === 'true' || isStale()) return;

      videoEl.dataset.crossfadeTriggered = 'true';
      videoEl.classList.remove('loading');
      onReady();
    };
  }

  // Shared auto-resume handler for background videos; `isCurrent` gates stale requests
  function handleBackgroundVideoPause(videoEl, { isCurrent, autoplayEnabled }) {
    if (!isCurrent()) return;

    // Debounce: prevent tight pause/resume loops from buffering or rapid system pauses
    const now = Date.now();
    const lastPause = parseInt(videoEl.dataset.lastPauseTime || '0', 10);
    if (now - lastPause < 2000) return;
    videoEl.dataset.lastPauseTime = now;

    // Cap consecutive auto-resume attempts to avoid high-CPU play/pause cycles
    const resumeAttempts = parseInt(videoEl.dataset.resumeAttempts || '0', 10);

    if (!document.hidden && videoEl.classList.contains('active') && autoplayEnabled && videoEl.dataset.reducedMotionPaused !== 'true' && videoEl.readyState >= 3) {
      if (resumeAttempts >= 3) return;
      videoEl.dataset.resumeAttempts = String(resumeAttempts + 1);
      videoEl.play().catch(() => {});
    }
  }

  function bindOverlayDismiss(modal, onDismiss) {
    if (!modal) return;
    modal.addEventListener('click', function (e) {
      if (e.target === modal) {
        onDismiss();
      }
    });
  }

  // Make utilities available globally
  window.bindOverlayDismiss = bindOverlayDismiss;
  window.resetBackgroundVideoEl = resetBackgroundVideoEl;
  window.handleBackgroundVideoPause = handleBackgroundVideoPause;
  window.bindVideoHandlers = bindVideoHandlers;
  window.createVideoCrossfadeTrigger = createVideoCrossfadeTrigger;
  window.createPickerListenerManager = createPickerListenerManager;
  window.openPickerPopup = openPickerPopup;
  window.closePickerPopup = closePickerPopup;
  window.removePickerDom = removePickerDom;
  window.visibilityManager = visibilityManager;
  window.VisibilityInterval = VisibilityInterval;
  window.createVisibilityTimer = createVisibilityTimer;
  window.validateUrl = validateUrl;
  window.hasHttpScheme = hasHttpScheme;
  window.isCustomScheme = isCustomScheme;
  window.normalizeCustomAppUrl = normalizeCustomAppUrl;
  window.getSafeCustomAppUrl = getSafeCustomAppUrl;
  window.applyAppLinkAttributes = applyAppLinkAttributes;
  window.applyAppLinkTarget = applyAppLinkTarget;
  window.getAppIconSrc = getAppIconSrc;
  window.iconCache = iconCache;
  window.validateIconUrl = validateIconUrl;
  window.escapeHtml = escapeHtml;
  window.runWithAbortTimeout = runWithAbortTimeout;
  window.clamp = clamp;
  window.parseClampedIntSetting = parseClampedIntSetting;
  window.getClosestSizeOption = getClosestSizeOption;
  window.syncSizeChoiceButtons = syncSizeChoiceButtons;
  window.readDefaultOnFlag = readDefaultOnFlag;
  window.readOptInFlag = readOptInFlag;
  window.readStoredJson = readStoredJson;
  function translate(key, fallback, args) {
    return window.i18n ? window.i18n.t(key, args) : fallback;
  }

  // Returns the translation only when it exists and differs from the key.
  function translateOrFallback(key, fallback, replacements) {
    if (window.i18n && typeof window.i18n.t === 'function') {
      const translated = window.i18n.t(key, replacements);
      if (translated && translated !== key) return translated;
    }
    return fallback || key;
  }

  // Replaces each {name} token in text with the matching replacements value.
  function fillPlaceholders(text, replacements) {
    let message = text;
    if (replacements && typeof replacements === 'object') {
      Object.entries(replacements).forEach(([placeholder, value]) => {
        message = message.replaceAll('{' + placeholder + '}', () => value);
      });
    }
    return message;
  }

  // toast.js may fail to load, so the reporter is resolved through window.
  // Returns false when it is unavailable so callers can fall back to a log.
  function reportFeatureToggleSaveError() {
    if (typeof window.showFeatureToggleSaveError !== 'function') return false;
    window.showFeatureToggleSaveError();
    return true;
  }

  // Shared by toast.js and auto-theme.js (#1242): the optimistic radio/body
  // class still shows a rejected theme after the bridge rolled storage back.
  function themeDesynced(key) {
    if (typeof window.applyTheme !== 'function') return false;
    const stored = typeof window.loadTheme === 'function'
      ? window.loadTheme()
      : (localStorage.getItem(key) || 'dark');
    const checked = document.querySelector('input[name="theme"]:checked');
    if (checked && checked.value !== stored) return true;
    const effective = typeof window.resolveTheme === 'function' ? window.resolveTheme(stored) : stored;
    return document.body.classList.contains('light-theme') !== (effective === 'light');
  }

  // entries: [elementId, expectedValue] pairs. Missing elements are skipped.
  function panelTextDesynced(entries) {
    return entries.some(function (entry) {
      const el = document.getElementById(entry[0]);
      return Boolean(el) && el.textContent !== String(entry[1]);
    });
  }

  // Shared post-failure resync for stats panels. The desync check must run
  // before repaint, both deferred by setTimeout(0), so the panel still shows
  // the optimistic value when it is compared.
  function observeStatsResync({ key, isEnabled, isDesynced, repaint, showError }) {
    window.addEventListener('storageBridgeWriteError', (event) => {
      if (event?.detail?.key !== key) return;
      setTimeout(() => {
        if (isEnabled && !isEnabled()) return;
        const desynced = isDesynced();
        repaint();
        if (desynced) showError();
      }, 0);
    });
  }

  // Shared async-rollback resync for toggles. The desync check runs inside the
  // deferred callback, before repair, so the control still shows the optimistic
  // value when it is compared.
  function observeToggleResync({ keys, isDesynced, repair, report }) {
    window.addEventListener('storageBridgeWriteError', (event) => {
      const key = event?.detail?.key;
      if (!keys.includes(key)) return;
      setTimeout(() => {
        if (!isDesynced(key)) return;
        repair(key);
        report();
      });
    });
  }

  window.reportFeatureToggleSaveError = reportFeatureToggleSaveError;
  window.translateValidationMessage = translateValidationMessage;
  window.translate = translate;
  window.translateOrFallback = translateOrFallback;
  window.fillPlaceholders = fillPlaceholders;
  window.persistSetting = persistSetting;
  window.panelTextDesynced = panelTextDesynced;
  window.themeDesynced = themeDesynced;
  window.observeStatsResync = observeStatsResync;
  window.observeToggleResync = observeToggleResync;

  function downloadTextFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function execCommandCopyText(text) {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      return document.execCommand('copy');
    } finally {
      document.body.removeChild(textArea);
    }
  }

  // Resolves to true/false for the execCommand fallback; rejects only on exceptions.
  async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (error) {
        console.warn('[utils] clipboard.writeText failed; falling back to execCommand:', error);
      }
    }
    return execCommandCopyText(text);
  }

  // Probe backup slots (baseKey, baseKey<separator>1, ...) for a corrupt payload.
  // Returns { key, alreadyPreserved } for the first slot holding raw or the first
  // free slot, or null when maxSlots are all taken by other payloads.
  function findCorruptBackupSlot(baseKey, raw, { separator = '.', maxSlots = Infinity } = {}) {
    for (let i = 0; i < maxSlots; i++) {
      const key = i === 0 ? baseKey : `${baseKey}${separator}${i}`;
      const existing = localStorage.getItem(key);
      if (existing === raw) return { key, alreadyPreserved: true };
      if (existing === null) return { key, alreadyPreserved: false };
    }
    return null;
  }

  window.copyTextToClipboard = copyTextToClipboard;
  window.downloadTextFile = downloadTextFile;
  window.findCorruptBackupSlot = findCorruptBackupSlot;

})();
