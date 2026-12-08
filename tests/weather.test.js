import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

// Helper to mock geolocation
let originalGeolocation;
let originalFetch;
let unitGroup;

function mockGeolocation({ latitude, longitude }) {
  navigator.geolocation = {
    getCurrentPosition: (success) => {
      success({
        coords: {
          latitude,
          longitude
        }
      });
    }
  };
}

function mockGeolocationError(error = new Error('Geolocation failed')) {
  navigator.geolocation = {
    getCurrentPosition: (_success, failure) => {
      failure(error);
    }
  };
}

beforeAll(() => {
  // Create weather widget element if not already present (setup.js may have created it)
  if (!document.getElementById('weather-widget')) {
    const widget = document.createElement('div');
    widget.id = 'weather-widget';
    widget.className = 'weather-widget';
    widget.style.display = 'none';
    document.body.appendChild(widget);
  }

  // Inject utils.js first to provide escapeHtml
  injectScript('src/core/utils.js');
  // weather.js depends on the shared WeatherUtils module
  injectScript('src/features/weather-utils.js');

  unitGroup = document.createElement('div');
  unitGroup.className = 'weather-choice-group';
  unitGroup.dataset.weatherChoice = 'unit';
  unitGroup.innerHTML = `
    <button type="button" class="weather-choice-button active" data-value="celsius" aria-pressed="true"></button>
    <button type="button" class="weather-choice-button" data-value="fahrenheit" aria-pressed="false"></button>
  `;
  document.body.appendChild(unitGroup);

  injectScript('src/features/weather.js');
  // The Weather app modal listens for weatherRefreshSettled; loading it here
  // lets specs exercise the real widget -> modal settle path (issue #892).
  injectScript('src/features/weather-app.js');
});

beforeEach(() => {
  originalGeolocation = navigator.geolocation;
  originalFetch = global.fetch;
  localStorage.clear();
  const widget = document.getElementById('weather-widget');
  if (widget) {
    widget.innerHTML = '';
    widget.style.display = 'none';
    widget.className = 'weather-widget';
  }
  document.querySelectorAll('[data-weather-choice="unit"] .weather-choice-button').forEach((btn) => {
    const isCelsius = btn.dataset.value === 'celsius';
    btn.classList.toggle('active', isCelsius);
    btn.setAttribute('aria-pressed', isCelsius ? 'true' : 'false');
  });
});

afterEach(() => {
  global.fetch = originalFetch;
  originalFetch = undefined;
  if (originalGeolocation !== undefined) {
    navigator.geolocation = originalGeolocation;
  } else {
    delete navigator.geolocation;
  }
  originalGeolocation = undefined;
});

afterAll(() => {
  unitGroup?.remove();
  unitGroup = undefined;
});

describe('Weather widget', () => {
  const mockWeatherData = {
    current: {
      temperature_2m: 22,
      weather_code: 0,
      wind_speed_10m: 10,
      relative_humidity_2m: 50,
      apparent_temperature: 24
    },
    daily: {
      time: ['2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19', '2025-01-20', '2025-01-21'],
      temperature_2m_max: [22, 24, 20, 18, 21, 23, 25],
      temperature_2m_min: [12, 14, 10, 8, 11, 13, 15],
      weather_code: [0, 1, 2, 3, 61, 80, 0]
    }
  };

  it('WeatherWidget exists', () => {
    expect(window.WeatherWidget).toBeDefined();
    expect(typeof window.WeatherWidget.init).toBe('function');
    expect(typeof window.WeatherWidget.refresh).toBe('function');
  });

  it('WeatherStorage has required methods', () => {
    expect(window.WeatherWidget.loadEnabled).toBeDefined();
    expect(window.WeatherWidget.loadUnit).toBeDefined();
    expect(window.WeatherWidget.loadLocationMode).toBeDefined();
    expect(window.WeatherWidget.loadManualCity).toBeDefined();
  });

  it('fetches daily data for the weather app cache', async () => {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');

    mockGeolocation({ latitude: 37.7749, longitude: -122.4194 });

    const originalFetch = global.fetch;
    let capturedUrl;
    global.fetch = async (url) => {
      capturedUrl = url;
      return { ok: true, json: async () => mockWeatherData };
    };

    try {
      await window.WeatherWidget.refresh(true);
      await new Promise(resolve => setTimeout(resolve, 0));

      const urlObj = new URL(capturedUrl);
      const params = new URLSearchParams(urlObj.search);
      expect(params.get('current')).toBe('temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code');
      expect(params.get('daily')).toBe('temperature_2m_max,temperature_2m_min,weather_code');
      expect(params.get('forecast_days')).toBe('7');
      expect(params.get('timezone')).toBe('auto');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('requests forecast in location timezone to avoid GMT day shift (regression #629)', async () => {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');

    mockGeolocation({ latitude: -36.8485, longitude: 174.7633 }); // Auckland (UTC+13)

    const originalFetch = global.fetch;
    let capturedUrl;
    global.fetch = async (url) => {
      capturedUrl = url;
      return { ok: true, json: async () => mockWeatherData };
    };

    try {
      await window.WeatherWidget.refresh(true);
      await new Promise(resolve => setTimeout(resolve, 0));

      const urlObj = new URL(capturedUrl);
      expect(urlObj.search).toContain('timezone=auto');
      expect(new URL(capturedUrl).searchParams.get('timezone')).toBe('auto');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('widget renders current conditions without forecast', async () => {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');

    const widget = document.getElementById('weather-widget');
    expect(widget).not.toBeNull();

    mockGeolocation({ latitude: 37.7749, longitude: -122.4194 });

    const originalFetch = global.fetch;
    global.fetch = async (url) => {
      const urlObj = new URL(url);
      if (urlObj.hostname !== 'api.open-meteo.com' || urlObj.pathname !== '/v1/forecast') {
        return { ok: false, status: 400, json: async () => ({ error: 'Invalid URL' }) };
      }
      return { ok: true, json: async () => mockWeatherData };
    };

    try {
      await window.WeatherWidget.refresh(true);
      await new Promise(resolve => setTimeout(resolve, 0));

      const cards = widget.querySelectorAll('.weather-forecast-card');
      expect(cards.length).toBe(0);
      const forecast = widget.querySelector('.weather-forecast');
      expect(forecast).toBeNull();
      const temp = widget.querySelector('.weather-temp');
      expect(temp).not.toBeNull();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('renders today high/low under the temperature from cached daily data (#1226)', async () => {
    await configureAutoWeather();

    await window.WeatherWidget.refresh();

    const widget = document.getElementById('weather-widget');
    const highLow = widget.querySelector('.weather-hl');
    expect(highLow).not.toBeNull();
    expect(highLow.parentElement.classList.contains('weather-temp-wrap')).toBe(true);
    expect(widget.querySelector('.weather-hl-high').textContent).toBe('High: 22\u00B0');
    expect(widget.querySelector('.weather-hl-low').textContent).toBe('Low: 12\u00B0');
    expect(widget.querySelector('.weather-temp').textContent).toContain('22');
    // Still no forecast markup on the widget (issue #1226 keeps scope to today).
    expect(widget.querySelectorAll('.weather-forecast-card').length).toBe(0);
    expect(widget.querySelector('.weather-forecast')).toBeNull();
  });

  it('converts today high/low when switching to Fahrenheit (#1226)', async () => {
    await configureAutoWeather();
    installWeatherFetch();

    const fahrenheitButton = document.querySelector(
      '[data-weather-choice="unit"] [data-value="fahrenheit"]'
    );
    expect(fahrenheitButton).not.toBeNull();
    fahrenheitButton.click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(localStorage.getItem('weatherUnit')).toBe('fahrenheit');
    const widget = document.getElementById('weather-widget');
    expect(widget.querySelector('.weather-hl-high').textContent).toBe('High: 72\u00B0');
    expect(widget.querySelector('.weather-hl-low').textContent).toBe('Low: 54\u00B0');
    expect(widget.querySelector('.weather-temp').textContent).toContain('72');
  });

  it('omits high/low when the payload has no daily data (#1226)', async () => {
    await configureAutoWeather({ cacheData: { current: mockWeatherData.current } });

    await window.WeatherWidget.refresh();

    const widget = document.getElementById('weather-widget');
    expect(widget.querySelector('.weather-temp')).not.toBeNull();
    expect(widget.querySelector('.weather-hl')).toBeNull();
  });

  it('omits high/low when the daily arrays are incomplete (#1226)', async () => {
    await configureAutoWeather({
      cacheData: {
        ...mockWeatherData,
        daily: { ...mockWeatherData.daily, temperature_2m_min: [] }
      }
    });

    await window.WeatherWidget.refresh();

    const widget = document.getElementById('weather-widget');
    expect(widget.querySelector('.weather-temp')).not.toBeNull();
    expect(widget.querySelector('.weather-hl')).toBeNull();
  });

  const DEFAULT_AUTO_COORDINATES = {
    latitude: 37.7749,
    longitude: -122.4194
  };

  // Coordinates are never persisted, so a cache only matches auto-location
  // once it was written by a refresh in this page session. Prime it with a
  // real refresh, then swap in the requested payload under the same timestamp.
  async function configureAutoWeather({
    cacheData = mockWeatherData,
    cacheCoordinates = DEFAULT_AUTO_COORDINATES,
    currentCoordinates = DEFAULT_AUTO_COORDINATES,
    locationName = 'Location A'
  } = {}) {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');
    mockGeolocation(cacheCoordinates);
    installWeatherFetch({ data: mockWeatherData });
    await window.WeatherWidget.refresh(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stored = JSON.parse(localStorage.getItem('weatherCache'));
    localStorage.setItem('weatherCache', JSON.stringify({
      ...stored,
      data: cacheData,
      locationName
    }));
    mockGeolocation(currentCoordinates);
  }

  function installWeatherFetch({ data = mockWeatherData, onCall = () => {} } = {}) {
    global.fetch = async (url) => {
      onCall(url);
      return { ok: true, json: async () => data };
    };
  }

  function createWeatherDataWithTemperature(temperature) {
    return {
      ...mockWeatherData,
      current: {
        ...mockWeatherData.current,
        temperature_2m: temperature
      }
    };
  }



  it('does not use a fresh auto-location cache after the user moves', async () => {
    await configureAutoWeather({
      currentCoordinates: { latitude: 34.0522, longitude: -118.2437 }
    });

    let capturedUrl;
    installWeatherFetch({
      onCall: (url) => {
        capturedUrl = url;
      }
    });

    await window.WeatherWidget.refresh();

    const urlObj = new URL(capturedUrl);
    expect(urlObj.searchParams.get('latitude')).toBe('34.0522');
    expect(urlObj.searchParams.get('longitude')).toBe('-118.2437');
  });

  it('uses a fresh auto-location cache within the coordinate tolerance', async () => {
    await configureAutoWeather({
      cacheData: createWeatherDataWithTemperature(19),
      currentCoordinates: { latitude: 37.8044, longitude: -122.4194 }
    });

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    await window.WeatherWidget.refresh();

    expect(fetchCalled).toBe(false);
    expect(document.querySelector('.weather-temp').textContent).toContain('19');
  });

  it('rejects a fresh auto-location cache just beyond the coordinate tolerance', async () => {
    // ~10.50 km north of the cached latitude, just beyond the 10 km limit.
    await configureAutoWeather({
      currentCoordinates: { latitude: 37.8693, longitude: -122.4194 }
    });

    let capturedUrl;
    installWeatherFetch({
      onCall: (url) => {
        capturedUrl = url;
      }
    });

    await window.WeatherWidget.refresh();

    expect(capturedUrl).toBeDefined();
    expect(new URL(capturedUrl).searchParams.get('latitude')).toBe('37.8693');
    expect(new URL(capturedUrl).searchParams.get('longitude')).toBe('-122.4194');
  });

  it('force-refreshes weather when changing units in auto-location mode', async () => {
    await configureAutoWeather({
      cacheData: createWeatherDataWithTemperature(19),
      currentCoordinates: { latitude: 34.0522, longitude: -118.2437 }
    });

    let capturedUrl;
    installWeatherFetch({
      onCall: (url) => {
        capturedUrl = url;
      }
    });

    const fahrenheitButton = document.querySelector(
      '[data-weather-choice="unit"] [data-value="fahrenheit"]'
    );
    expect(fahrenheitButton).not.toBeNull();

    fahrenheitButton.click();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(capturedUrl).toBeDefined();
    const urlObj = new URL(capturedUrl);
    expect(urlObj.searchParams.get('latitude')).toBe('34.0522');
    expect(urlObj.searchParams.get('longitude')).toBe('-118.2437');
    expect(localStorage.getItem('weatherUnit')).toBe('fahrenheit');
  });

  it('does not use a fresh auto-location cache when geolocation fails', async () => {
    await configureAutoWeather({ cacheData: createWeatherDataWithTemperature(19) });
    mockGeolocationError();

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    await window.WeatherWidget.refresh();

    expect(fetchCalled).toBe(false);
    expect(document.querySelector('.weather-temp')).toBeNull();
    expect(document.querySelector('.weather-error')).not.toBeNull();
  });

  it('does not trust an auto-location cache with invalid coordinates', async () => {
    await configureAutoWeather({
      cacheCoordinates: { latitude: null, longitude: -122.4194 }
    });

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    await window.WeatherWidget.refresh();

    expect(fetchCalled).toBe(true);
  });

  it('falls back to matching auto-location cache when the weather fetch fails', async () => {
    await configureAutoWeather({ cacheData: createWeatherDataWithTemperature(19) });

    global.fetch = async () => {
      throw new Error('Network unavailable');
    };

    await window.WeatherWidget.refresh(true);

    expect(document.querySelector('.weather-temp').textContent).toContain('19');
  });

  it('does not fall back to a stale auto-location cache when the weather fetch fails (#1264)', async () => {
    await configureAutoWeather({ cacheData: createWeatherDataWithTemperature(19) });
    const cache = JSON.parse(localStorage.getItem('weatherCache'));
    cache.timestamp = Date.now() - 2 * 24 * 60 * 60 * 1000;
    localStorage.setItem('weatherCache', JSON.stringify(cache));

    global.fetch = async () => {
      throw new Error('Network unavailable');
    };

    const result = await window.WeatherWidget.refresh(true);

    expect(result.ok).toBe(false);
    expect(document.querySelector('.weather-temp')).toBeNull();
    expect(document.querySelector('.weather-error')).not.toBeNull();
  });

  it('refetches instead of trusting a cache whose timestamp is ahead of a rolled-back clock', async () => {
    await configureAutoWeather({ cacheData: createWeatherDataWithTemperature(19) });
    const cachedAt = JSON.parse(localStorage.getItem('weatherCache')).timestamp;

    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(cachedAt - 60 * 60 * 1000);
    let fetchCalled = false;
    try {
      installWeatherFetch({
        onCall: () => {
          fetchCalled = true;
        }
      });

      await window.WeatherWidget.refresh();
    } finally {
      nowSpy.mockRestore();
    }

    expect(fetchCalled).toBe(true);
  });

  describe('manual city geocoding response handling', () => {
    async function refreshManualCityWith(geocodingResponse) {
      const manualInput = document.getElementById('weather-manual-city');
      const originalInputValue = manualInput.value;
      localStorage.setItem('weatherEnabled', 'true');
      localStorage.setItem('weatherUnit', 'celsius');
      localStorage.setItem('weatherLocationMode', 'manual');
      localStorage.setItem('weatherManualCity', 'Paris');
      manualInput.value = 'Paris';
      const hosts = [];
      global.fetch = async (url) => {
        hosts.push(new URL(url).hostname);
        return geocodingResponse();
      };
      try {
        const result = await window.WeatherWidget.refresh(true);
        return { result, hosts };
      } finally {
        manualInput.value = originalInputValue;
      }
    }

    it('reports a timeout when reading the geocoding body is aborted', async () => {
      const { result, hosts } = await refreshManualCityWith(() => ({
        ok: true,
        json: async () => {
          const abortError = new Error('aborted');
          abortError.name = 'AbortError';
          throw abortError;
        }
      }));

      expect(result.ok).toBe(false);
      expect(result.message).toBe('Unable to load weather');
      expect(hosts).toEqual(['geocoding-api.open-meteo.com']);
    });

    it('reports an invalid geocoding response when the body fails to parse', async () => {
      const { result, hosts } = await refreshManualCityWith(() => ({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token < in JSON');
        }
      }));

      expect(result.ok).toBe(false);
      expect(result.message).toBe('Unable to load weather');
      expect(hosts).toEqual(['geocoding-api.open-meteo.com']);
    });

    it('reports city not found when geocoding returns no results', async () => {
      const { result } = await refreshManualCityWith(() => ({
        ok: true,
        json: async () => ({ results: [] })
      }));

      expect(result.ok).toBe(false);
      expect(result.message).toBe('City not found');
    });
  });

  it('does not fall back to a stale manual-city cache when geocoding fails (#1264)', async () => {
    const manualInput = document.getElementById('weather-manual-city');
    const originalInputValue = manualInput.value;
    try {
      localStorage.setItem('weatherEnabled', 'true');
      localStorage.setItem('weatherUnit', 'celsius');
      localStorage.setItem('weatherLocationMode', 'manual');
      localStorage.setItem('weatherManualCity', 'Paris');
      manualInput.value = 'Paris';
      localStorage.setItem('weatherCache', JSON.stringify({
        data: createWeatherDataWithTemperature(19),
        timestamp: Date.now() - 2 * 24 * 60 * 60 * 1000,
        locationMode: 'manual',
        manualCity: 'Paris',
        locationName: 'Paris'
      }));

      global.fetch = async () => {
        throw new Error('Network unavailable');
      };

      const result = await window.WeatherWidget.refresh();

      expect(result.ok).toBe(false);
      expect(document.querySelector('.weather-temp')).toBeNull();
      expect(document.querySelector('.weather-error')).not.toBeNull();
    } finally {
      manualInput.value = originalInputValue;
    }
  });

  it('runs the refresh pipeline when the widget toggle is off but ignoreWidgetToggle is set', async () => {
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');

    mockGeolocation({ latitude: 37.7749, longitude: -122.4194 });

    let capturedUrl;
    installWeatherFetch({
      onCall: (url) => {
        capturedUrl = url;
      }
    });

    const result = await window.WeatherWidget.refresh(true, true);
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(result.ok).toBe(true);
    expect(result.data.current.temperature_2m).toBe(22);
    expect(capturedUrl).toBeDefined();
    const stored = JSON.parse(localStorage.getItem('weatherCache'));
    expect(stored).not.toBeNull();
    expect(stored.data.current.temperature_2m).toBe(22);

    // The widget DOM must stay hidden while the widget toggle is off.
    const widget = document.getElementById('weather-widget');
    expect(widget.querySelector('.weather-temp')).toBeNull();
    expect(widget.style.display).toBe('none');
  });

  it('returns a failure result when geolocation fails while ignoring the widget toggle', async () => {
    localStorage.setItem('weatherLocationMode', 'auto');
    mockGeolocationError();

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    const result = await window.WeatherWidget.refresh(true, true);

    expect(fetchCalled).toBe(false);
    expect(result.ok).toBe(false);
    expect(typeof result.message).toBe('string');

    // The widget DOM stays hidden while the widget toggle is off.
    const widget = document.getElementById('weather-widget');
    expect(widget.style.display).toBe('none');
  });

  it('still skips the refresh when the widget toggle is off without ignoreWidgetToggle', async () => {
    localStorage.setItem('weatherLocationMode', 'auto');

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    await window.WeatherWidget.refresh(true);

    expect(fetchCalled).toBe(false);
    expect(localStorage.getItem('weatherCache')).toBeNull();
  });

  it('re-reads weather cache after storage changes', async () => {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'auto');

    mockGeolocation({ latitude: 37.7749, longitude: -122.4194 });

    const originalFetch = global.fetch;
    global.fetch = async () => ({ ok: true, json: async () => mockWeatherData });

    try {
      await window.WeatherWidget.refresh(true);

      const updatedData = {
        ...mockWeatherData,
        current: {
          ...mockWeatherData.current,
          temperature_2m: 30
        }
      };
      await new Promise((resolve) => setTimeout(resolve, 0));
      const stored = JSON.parse(localStorage.getItem('weatherCache'));
      localStorage.setItem('weatherCache', JSON.stringify({
        ...stored,
        data: updatedData,
        locationName: '<img src=x onerror=alert(1)>'
      }));

      await window.WeatherWidget.refresh();

      const widget = document.getElementById('weather-widget');
      expect(widget.querySelector('.weather-temp').textContent).toContain('30');
      expect(widget.querySelector('.weather-location span').textContent).toBe(
        '<img src=x onerror=alert(1)>'
      );
      expect(widget.querySelector('.weather-location img')).toBeNull();
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('escapes HTML in error messages', async () => {
    localStorage.setItem('weatherEnabled', 'true');
    localStorage.setItem('weatherUnit', 'celsius');
    localStorage.setItem('weatherLocationMode', 'manual');
    localStorage.setItem('weatherManualCity', '');

    const originalT = window.i18n.t;
    window.i18n.t = (key) => (key === 'weatherEnterCity' ? '<img src=x onerror=alert(1)>' : originalT(key));

    try {
      await window.WeatherWidget.refresh(true);

      const widget = document.getElementById('weather-widget');
      const errorText = widget.querySelector('.weather-error-text');
      expect(errorText).not.toBeNull();
      expect(errorText.textContent).toBe('<img src=x onerror=alert(1)>');
      expect(widget.querySelector('.weather-error-text img')).toBeNull();
    } finally {
      window.i18n.t = originalT;
    }
  });

  async function expectPersistedCacheEvent({ installFailure, eventCount, storedTemperature }) {
    await configureAutoWeather({
      cacheData: createWeatherDataWithTemperature(19)
    });
    installWeatherFetch({ data: createWeatherDataWithTemperature(22) });
    const restore = typeof installFailure === 'function' ? installFailure() : null;
    const onCacheUpdated = vi.fn();
    window.addEventListener('weatherCacheUpdated', onCacheUpdated);
    try {
      await window.WeatherWidget.refresh(true);
      // The widget must leave its loading state before persistence settles.
      expect(document.querySelector('.weather-loading')).toBeNull();
      expect(document.querySelector('.weather-temp').textContent).toContain('22');
      if (typeof restore === 'function') restore();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(onCacheUpdated).toHaveBeenCalledTimes(eventCount);
      const stored = JSON.parse(localStorage.getItem('weatherCache'));
      expect(stored.data.current.temperature_2m).toBe(storedTemperature);
    } finally {
      window.removeEventListener('weatherCacheUpdated', onCacheUpdated);
      if (typeof restore === 'function') restore();
    }
  }

  it('dispatches weatherCacheUpdated when the cache write succeeds', async () => {
    await expectPersistedCacheEvent({ eventCount: 1, storedTemperature: 22 });
  });

  it('does not dispatch weatherCacheUpdated when the bridged cache write fails', async () => {
    await expectPersistedCacheEvent({
      eventCount: 0,
      storedTemperature: 19,
      installFailure() {
        const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
        let pendingCallback = null;
        chrome.storage.local.set = (items, callback) => {
          if (!Object.prototype.hasOwnProperty.call(items, 'weatherCache')) {
            return originalSet(items, callback);
          }
          pendingCallback = callback;
          return Promise.resolve();
        };
        return () => {
          if (typeof pendingCallback === 'function') {
            const callback = pendingCallback;
            pendingCallback = null;
            chrome.runtime.lastError = { message: 'QUOTA_BYTES quota exceeded' };
            try {
              callback();
            } finally {
              chrome.runtime.lastError = null;
            }
          }
          chrome.storage.local.set = originalSet;
        };
      }
    });
  });

  it('does not dispatch weatherCacheUpdated when the native cache write throws', async () => {
    await expectPersistedCacheEvent({
      eventCount: 0,
      storedTemperature: 19,
      installFailure() {
        const originalSetItemAsync = localStorage.setItemAsync;
        const originalSetItem = localStorage.setItem.bind(localStorage);
        delete localStorage.setItemAsync;
        const setItem = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
          if (key === 'weatherCache') {
            throw new DOMException('quota exceeded', 'QuotaExceededError');
          }
          return originalSetItem(key, value);
        });
        return () => {
          setItem.mockRestore();
          localStorage.setItemAsync = originalSetItemAsync;
        };
      }
    });
  });

  async function captureSettledEvents(refreshCall) {
    const onSettled = vi.fn();
    window.addEventListener('weatherRefreshSettled', onSettled);
    try {
      const result = await refreshCall();
      await new Promise((resolve) => setTimeout(resolve, 0));
      return { result, details: onSettled.mock.calls.map((call) => call[0].detail) };
    } finally {
      window.removeEventListener('weatherRefreshSettled', onSettled);
    }
  }

  it('dispatches weatherRefreshSettled with the successful result', async () => {
    await configureAutoWeather({ cacheData: createWeatherDataWithTemperature(19) });
    installWeatherFetch({ data: createWeatherDataWithTemperature(22) });

    const { result, details } = await captureSettledEvents(
      () => window.WeatherWidget.refresh(true)
    );

    expect(result.ok).toBe(true);
    expect(details).toHaveLength(1);
    expect(details[0].ok).toBe(true);
    expect(details[0].data.current.temperature_2m).toBe(22);
    // The fresh geolocation has no place name, so the payload carries the
    // formatted coordinates just like the widget renders them.
    expect(details[0].locationName).toBe('37.77\u00B0N, 122.42\u00B0W');
  });

  it('dispatches weatherRefreshSettled with ok:false when the refresh fails', async () => {
    localStorage.setItem('weatherLocationMode', 'auto');
    mockGeolocationError();

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    const { result, details } = await captureSettledEvents(
      () => window.WeatherWidget.refresh(true, true)
    );

    expect(result.ok).toBe(false);
    expect(fetchCalled).toBe(false);
    expect(details).toHaveLength(1);
    expect(details[0].ok).toBe(false);
    expect(typeof details[0].message).toBe('string');
  });

  it('does not dispatch weatherRefreshSettled when the refresh is skipped', async () => {
    localStorage.setItem('weatherLocationMode', 'auto');

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    const { result, details } = await captureSettledEvents(
      () => window.WeatherWidget.refresh(true)
    );

    expect(result).toBeUndefined();
    expect(fetchCalled).toBe(false);
    expect(details).toHaveLength(0);
  });

  it('ends the modal in the error state instead of an endless spinner when the refresh fails with no cache (#892)', async () => {
    // Repro: no weatherCache and geolocation denied — the modal used to sit
    // on renderAppLoading() forever because only weatherCacheUpdated could
    // ever change it.
    mockGeolocationError();

    let fetchCalled = false;
    installWeatherFetch({
      onCall: () => {
        fetchCalled = true;
      }
    });

    try {
      window.WeatherApp.open();

      const modal = document.getElementById('weather-app-modal');
      expect(modal.classList.contains('modal-open')).toBe(true);

      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(fetchCalled).toBe(false);
      const body = document.getElementById('weather-app-body');
      expect(body.querySelector('.weather-app-loading')).toBeNull();
      expect(body.querySelector('.weather-app-error')).not.toBeNull();
    } finally {
      window.WeatherApp.close();
    }
  });
});
