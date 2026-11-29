// src/features/timezone-clocks.js - Multiple time zone clocks

(function () {
  'use strict';

  const STORAGE_KEY = 'extraTimeZones';
  const MAX_TIMEZONES = 5;

  const POPULAR_ZONES = [
    { id: 'America/New_York', city: 'New York', offset: -5 },
    { id: 'America/Chicago', city: 'Chicago', offset: -6 },
    { id: 'America/Denver', city: 'Denver', offset: -7 },
    { id: 'America/Los_Angeles', city: 'Los Angeles', offset: -8 },
    { id: 'America/Anchorage', city: 'Anchorage', offset: -9 },
    { id: 'Pacific/Honolulu', city: 'Honolulu', offset: -10 },
    { id: 'America/Toronto', city: 'Toronto', offset: -5 },
    { id: 'America/Vancouver', city: 'Vancouver', offset: -8 },
    { id: 'America/Sao_Paulo', city: 'São Paulo', offset: -3 },
    { id: 'America/Argentina/Buenos_Aires', city: 'Buenos Aires', offset: -3 },
    { id: 'America/Mexico_City', city: 'Mexico City', offset: -6 },
    { id: 'Europe/London', city: 'London', offset: 0 },
    { id: 'Europe/Paris', city: 'Paris', offset: 1 },
    { id: 'Europe/Berlin', city: 'Berlin', offset: 1 },
    { id: 'Europe/Rome', city: 'Rome', offset: 1 },
    { id: 'Europe/Madrid', city: 'Madrid', offset: 1 },
    { id: 'Europe/Amsterdam', city: 'Amsterdam', offset: 1 },
    { id: 'Europe/Moscow', city: 'Moscow', offset: 3 },
    { id: 'Europe/Istanbul', city: 'Istanbul', offset: 3 },
    { id: 'Africa/Cairo', city: 'Cairo', offset: 2 },
    { id: 'Africa/Lagos', city: 'Lagos', offset: 1 },
    { id: 'Africa/Johannesburg', city: 'Johannesburg', offset: 2 },
    { id: 'Asia/Dubai', city: 'Dubai', offset: 4 },
    { id: 'Asia/Karachi', city: 'Karachi', offset: 5 },
    { id: 'Asia/Kolkata', city: 'Mumbai', offset: 5.5 },
    { id: 'Asia/Dhaka', city: 'Dhaka', offset: 6 },
    { id: 'Asia/Bangkok', city: 'Bangkok', offset: 7 },
    { id: 'Asia/Singapore', city: 'Singapore', offset: 8 },
    { id: 'Asia/Shanghai', city: 'Shanghai', offset: 8 },
    { id: 'Asia/Hong_Kong', city: 'Hong Kong', offset: 8 },
    { id: 'Asia/Taipei', city: 'Taipei', offset: 8 },
    { id: 'Asia/Seoul', city: 'Seoul', offset: 9 },
    { id: 'Asia/Tokyo', city: 'Tokyo', offset: 9 },
    { id: 'Australia/Sydney', city: 'Sydney', offset: 11 },
    { id: 'Australia/Melbourne', city: 'Melbourne', offset: 11 },
    { id: 'Pacific/Auckland', city: 'Auckland', offset: 13 }
  ];

  function loadTimeZones() {
    const parsed = window.readStoredJson(STORAGE_KEY, {
      fallback: () => [],
      isValid: Array.isArray,
      warnLabel: 'Failed to load extra time zones'
    });
    return normalizeTimeZoneList(parsed).slice(0, MAX_TIMEZONES);
  }

  // True only while saveTimeZones is inside the bridge's setItem call. A
  // synchronous rejection dispatches storageBridgeWriteError from there, and
  // saveTimeZones' return value is what the caller reports through (#1127).
  let savingZones = false;

  function saveTimeZones(zones) {
    try {
      if (!Array.isArray(zones) || zones.length > MAX_TIMEZONES) return false;
      const seen = {};
      const valid = zones.every(function (zoneId) {
        if (typeof zoneId !== 'string' || !isValidZoneId(zoneId) || seen[zoneId]) return false;
        seen[zoneId] = true;
        return true;
      });
      if (!valid) return false;
      let result;
      savingZones = true;
      try {
        result = localStorage.setItem(STORAGE_KEY, JSON.stringify(zones));
      } finally {
        savingZones = false;
      }
      return result !== false; // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
    } catch (_e) {
      console.warn('Failed to save extra time zones');
      return false;
    }
  }

  // Shared failure feedback: toast.js may fail to load, so resolve the
  // reporter through window instead of assuming the helper exists.
  function reportSaveError() {
    window.reportFeatureToggleSaveError();
  }

  function getZoneInfo(zoneId) {
    for (let i = 0; i < POPULAR_ZONES.length; i++) {
      if (POPULAR_ZONES[i].id === zoneId) {
        return POPULAR_ZONES[i];
      }
    }
    return null;
  }

  // Accepts any zone id the runtime's Intl can resolve, so users are not
  // limited to the curated POPULAR_ZONES shortlist (#1199). The canonical
  // IANA shape is checked first because Intl resolves ids case-insensitively
  // and accepts offset strings like +05:30, which would otherwise be stored
  // next to the real spelling as a duplicate clock.
  const IANA_ZONE_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(\/[A-Z][A-Za-z0-9_+-]*)*$/;
  function getResolvedZoneId(zoneId) {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zoneId }).resolvedOptions().timeZone;
    } catch {
      return null;
    }
  }

  function isValidZoneId(zoneId) {
    if (typeof zoneId !== 'string' || !IANA_ZONE_SHAPE.test(zoneId)) return false;
    const resolved = getResolvedZoneId(zoneId);
    if (!resolved) return false;
    // Reject case variants of a canonical id (e.g. AMERICA/NEW_YORK) so they
    // cannot duplicate the stored spelling; genuine aliases still pass.
    return !(resolved !== zoneId && resolved.toLowerCase() === zoneId.toLowerCase());
  }

  // Maps saved or imported ids (including legacy case variants such as
  // America/NEW_YORK, which isValidZoneId rejects for new input) to a canonical
  // spelling so existing clocks are kept rather than dropped. Valid ids keep
  // their stored spelling; only invalid legacy variants are rewritten.
  function normalizeTimeZoneList(list) {
    const seen = Object.create(null);
    const zones = [];
    list.forEach(function (zoneId) {
      if (typeof zoneId !== 'string' || zoneId.length === 0) return;
      const resolved = getResolvedZoneId(zoneId);
      if (!resolved || !IANA_ZONE_SHAPE.test(resolved) || seen[resolved]) return;
      seen[resolved] = true;
      zones.push(isValidZoneId(zoneId) ? zoneId : resolved);
    });
    return zones;
  }

  function normalizeTimeZoneId(zoneId) {
    const zones = normalizeTimeZoneList([zoneId]);
    return zones.length === 1 ? zones[0] : null;
  }

  // Curated shortlist first, then every zone Intl.supportedValuesOf reports.
  // Feature-detected: environments without the API keep the shortlist, and
  // the city label for unknown ids mirrors the chip-rendering fallback.
  function getTimeZoneOptions() {
    const options = POPULAR_ZONES.slice();
    const seen = Object.create(null);
    POPULAR_ZONES.forEach(function (zone) {
      seen[zone.id] = true;
    });
    if (typeof Intl.supportedValuesOf === 'function') {
      Intl.supportedValuesOf('timeZone').forEach(function (id) {
        if (seen[id]) return;
        seen[id] = true;
        options.push({ id: id, city: getTimeZoneCityName(id) });
      });
    }
    // UTC is a valid zone everywhere, but Intl.supportedValuesOf omits it on
    // some runtimes, so the picker would otherwise never offer it (#1199).
    if (!seen.UTC) options.push({ id: 'UTC', city: 'UTC' });
    return options;
  }

  function formatZoneTime(date, zoneId, locale, clockFormat) {
    try {
      const options = {
        timeZone: zoneId,
        hour: 'numeric',
        minute: '2-digit'
      };
      if (clockFormat === '12h') {
        options.hour12 = true;
      }
      if (clockFormat === '24h') {
        options.hour12 = false;
        options.hour = '2-digit';
      }
      return date.toLocaleTimeString(locale || 'en-US', options);
    } catch (_e) {
      return '--:--';
    }
  }

  function getTimeZoneCityName(zoneId) {
    return zoneId.split('/').pop().replace(/_/g, ' ');
  }

  // Returns an unclassed button; callers add their own class and chip markup.
  function createTimeZoneRemoveButton(zoneId, city, iconSize) {
    const i18n = window.i18n;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.dataset.zone = zoneId;
    removeBtn.title = i18n && typeof i18n.t === 'function' ? i18n.t('removeTimezone') : 'Remove';
    removeBtn.setAttribute('aria-label', i18n && typeof i18n.t === 'function' ? i18n.t('removeTimezoneLabel', { city: city }) : 'Remove ' + city);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', String(iconSize));
    svg.setAttribute('height', String(iconSize));
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M4 4l8 8M12 4l-8 8');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    removeBtn.appendChild(svg);
    return removeBtn;
  }

  function renderExtraClocks() {
    const container = document.getElementById('extra-timezones');
    if (!container) return;

    const zones = loadTimeZones();
    container.innerHTML = '';

    if (zones.length === 0) {
      container.style.display = 'none';
      return;
    }

    container.style.display = 'flex';

    const now = new Date();
    const locale = window.getDisplayLocale ? window.getDisplayLocale() : 'en-US';
    const clockFormat = window.getClockFormat ? window.getClockFormat() : 'auto';

    zones.forEach(function (zoneId) {
      const info = getZoneInfo(zoneId);
      const city = info ? info.city : getTimeZoneCityName(zoneId);
      const time = formatZoneTime(now, zoneId, locale, clockFormat);

      const chip = document.createElement('div');
      chip.className = 'timezone-chip';
      chip.dataset.zone = zoneId;
      chip.setAttribute('data-liquid-glass', 'panel');

      const cityEl = document.createElement('span');
      cityEl.className = 'timezone-city';
      cityEl.textContent = city;

      const timeEl = document.createElement('span');
      timeEl.className = 'timezone-time';
      timeEl.textContent = time;

      const removeBtn = createTimeZoneRemoveButton(zoneId, city, 12);
      removeBtn.className = 'timezone-remove';

      chip.appendChild(cityEl);
      chip.appendChild(timeEl);
      chip.appendChild(removeBtn);
      container.appendChild(chip);
    });
  }

  function updateExtraClocks() {
    const container = document.getElementById('extra-timezones');
    if (!container || container.style.display === 'none') return;

    const chips = container.querySelectorAll('.timezone-chip');
    if (chips.length === 0) return;

    const now = new Date();
    const locale = window.getDisplayLocale ? window.getDisplayLocale() : 'en-US';
    const clockFormat = window.getClockFormat ? window.getClockFormat() : 'auto';

    chips.forEach(function (chip) {
      const zoneId = chip.dataset.zone;
      const timeEl = chip.querySelector('.timezone-time');
      if (timeEl) {
        timeEl.textContent = formatZoneTime(now, zoneId, locale, clockFormat);
      }
    });
  }

  // Dedupes by the resolved zone so case variants and aliases of a saved
  // zone (e.g. AMERICA/ARGENTINA/BUENOS_AIRES) count as the same clock.
  function isZoneSaved(zoneId, zones) {
    const resolved = getResolvedZoneId(zoneId);
    if (!resolved) return false;
    return zones.some(function (saved) {
      return saved === zoneId || getResolvedZoneId(saved) === resolved;
    });
  }

  function addTimeZone(zoneId) {
    const zones = loadTimeZones();
    if (!isValidZoneId(zoneId)) return false;
    if (zones.length >= MAX_TIMEZONES) return false;
    if (isZoneSaved(zoneId, zones)) return false;
    zones.push(zoneId);
    if (saveTimeZones(zones)) {
      renderExtraClocks();
      return true;
    }
    return false;
  }

  function removeTimeZone(zoneId) {
    const zones = loadTimeZones();
    const index = zones.indexOf(zoneId);
    if (index === -1) return false;
    zones.splice(index, 1);
    if (saveTimeZones(zones)) {
      renderExtraClocks();
      if (typeof window.renderTimezoneCurrentList === 'function') {
        window.renderTimezoneCurrentList();
      }
      return true;
    }
    return false;
  }

  function initTimezoneClocks() {
    let container = document.getElementById('extra-timezones');
    if (!container) {
      container = document.createElement('div');
      container.id = 'extra-timezones';
      container.className = 'extra-timezones';
      const clock = document.getElementById('clock');
      if (clock) {
        clock.appendChild(container);
      }
    }

    container.addEventListener('click', function (e) {
      const removeBtn = e.target.closest('.timezone-remove');
      if (removeBtn) {
        const chip = removeBtn.closest('.timezone-chip');
        if (chip) {
          const zoneId = chip.dataset.zone;
          if (loadTimeZones().indexOf(zoneId) === -1) {
            renderExtraClocks();
            if (typeof window.renderTimezoneCurrentList === 'function') {
              window.renderTimezoneCurrentList();
            }
            return;
          }
          if (removeTimeZone(zoneId) === false) {
            reportSaveError();
          }
        }
      }
    });

    renderExtraClocks();
  }

  const originalUpdateTime = window.updateTime;
  if (typeof originalUpdateTime === 'function') {
    window.updateTime = function () {
      originalUpdateTime();
      updateExtraClocks();
    };
  }

  window.initTimezoneClocks = initTimezoneClocks;
  window.renderExtraClocks = renderExtraClocks;
  window.addTimeZone = addTimeZone;
  window.removeTimeZone = removeTimeZone;
  window.loadTimeZones = loadTimeZones;
  window.saveTimeZones = saveTimeZones;
  window.POPULAR_ZONES = POPULAR_ZONES;
  window.MAX_TIMEZONES = MAX_TIMEZONES;
  window.isValidZoneId = isValidZoneId;
  window.isTimeZoneSaved = function (zoneId) {
    return isZoneSaved(zoneId, loadTimeZones());
  };
  window.normalizeTimeZoneId = normalizeTimeZoneId;
  window.normalizeTimeZoneList = normalizeTimeZoneList;
  window.getTimeZoneOptions = getTimeZoneOptions;
  window.getTimeZoneCityName = getTimeZoneCityName;
  window.createTimeZoneRemoveButton = createTimeZoneRemoveButton;

  window.addEventListener('languageChanged', renderExtraClocks);

  // Async half of #1127: chrome.storage reports a failed write through
  // runtime.lastError after setItem already returned true, so the optimistic
  // chip lingers until the bridge rolls its cache back and dispatches
  // storageBridgeWriteError. Wait one macrotask for that rollback to land,
  // then re-render both lists. The synchronous failure path dispatches from
  // inside saveTimeZones and is already reported through its return value, so
  // only that one is suppressed here; every late async failure is surfaced,
  // even when a later timezone action has restored the chips to the persisted
  // list in the meantime.
  window.addEventListener('storageBridgeWriteError', function (event) {
    if (!event || !event.detail || event.detail.key !== STORAGE_KEY) return;
    const reportedByCaller = savingZones;
    setTimeout(function () {
      renderExtraClocks();
      if (typeof window.renderTimezoneCurrentList === 'function') {
        window.renderTimezoneCurrentList({ preservePicker: true });
      }
      if (!reportedByCaller) {
        reportSaveError();
      }
    });
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTimezoneClocks);
  } else {
    initTimezoneClocks();
  }
})();
