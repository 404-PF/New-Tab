import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM } from 'jsdom';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/core/motion.js');
  injectScript('src/core/utils.js');
  injectScript('src/ui/color-picker.js');
  injectScript('src/ui/font-picker.js');
  injectScript('src/ui/settings.js');
  injectScript('src/core/dom-ready.js');
  injectScript('src/core/toast.js');
  injectScript('src/core/update-checker.js');
});

describe('Background settings', () => {
  it('loadBg returns default', () => {
    expect(loadBg()).toBe('Water Beside Forest');
  });

  it('loadBg reads localStorage', () => {
    localStorage.setItem('homepageBg', 'My Background');
    expect(loadBg()).toBe('My Background');
  });
});

describe('Clock style settings', () => {
  it('loadClockStyle returns defaults', () => {
    const style = loadClockStyle();
    expect(style.color).toBe('#ffffff');
    expect(style.font).toBe('\'Times New Roman\', Times, serif');
    expect(style.size).toBe(80);
  });

  it('loadClockStyle reads custom values', () => {
    localStorage.setItem('clockColor', '#ff0000');
    localStorage.setItem('clockFont', 'Arial');
    localStorage.setItem('clockSize', '100');
    const style = loadClockStyle();
    expect(style.color).toBe('#ff0000');
    expect(style.font).toBe('Arial');
    expect(style.size).toBe(100);
  });

  it('loadClockStyle normalizes invalid size to closest option', () => {
    localStorage.setItem('clockSize', '85');
    const style = loadClockStyle();
    expect([60, 80, 100]).toContain(style.size);
  });

  it('migrates legacy clockFont alias and persists canonical value', () => {
    localStorage.setItem('clockFont', '\'Times New Roman\', serif');
    const style = loadClockStyle();
    expect(style.font).toBe('\'Times New Roman\', Times, serif');
    expect(localStorage.getItem('clockFont')).toBe('\'Times New Roman\', Times, serif');
  });
});

describe('Date style settings', () => {
  it('loadDateStyle returns defaults', () => {
    const style = loadDateStyle();
    expect(style.color).toBe('#ffffff');
    expect(style.font).toBe('\'Times New Roman\', Times, serif');
    expect(style.size).toBe(24);
  });

  it('loadDateStyle reads custom values', () => {
    localStorage.setItem('dateColor', '#00ff00');
    localStorage.setItem('dateFont', 'Verdana');
    localStorage.setItem('dateSize', '30');
    const style = loadDateStyle();
    expect(style.color).toBe('#00ff00');
    expect(style.font).toBe('Verdana');
    expect(style.size).toBe(30);
  });

  it('migrates legacy dateFont alias and persists canonical value', () => {
    localStorage.setItem('dateFont', '\'Times New Roman\', serif');
    const style = loadDateStyle();
    expect(style.font).toBe('\'Times New Roman\', Times, serif');
    expect(localStorage.getItem('dateFont')).toBe('\'Times New Roman\', Times, serif');
  });
});

describe('Theme settings', () => {
  it('loadTheme returns dark by default', () => {
    expect(loadTheme()).toBe('dark');
  });

  it('loadTheme reads localStorage', () => {
    localStorage.setItem('theme', 'light');
    expect(loadTheme()).toBe('light');
  });
});

describe('Timezone settings', () => {
  it('gives each remove control a city-specific accessible name', () => {
    const picker = document.createElement('input');
    picker.id = 'timezone-picker';
    const optionsList = document.createElement('div');
    optionsList.id = 'timezone-options';
    const addButton = document.createElement('button');
    addButton.id = 'add-timezone-btn';
    const currentList = document.createElement('div');
    currentList.id = 'timezone-current-list';
    document.body.append(picker, optionsList, addButton, currentList);

    const originalZones = window.POPULAR_ZONES;
    const originalLoadTimeZones = window.loadTimeZones;
    const originalI18n = window.i18n;
    const originalRenderTimezoneCurrentList = window.renderTimezoneCurrentList;

    window.POPULAR_ZONES = [
      { id: 'America/New_York', city: 'New York', offset: -5 },
      { id: 'Europe/London', city: 'London', offset: 0 }
    ];
    window.loadTimeZones = () => ['America/New_York', 'Europe/London'];
    window.i18n = {
      t(key, replacements) {
        if (key === 'removeTimezone') return 'Remove';
        return 'Remove ' + replacements.city + ' time zone';
      }
    };

    try {
      injectScript('src/ui/settings.js');

      expect(Array.from(currentList.querySelectorAll('button')).map(button => button.getAttribute('aria-label'))).toEqual([
        'Remove New York time zone',
        'Remove London time zone'
      ]);
    } finally {
      window.POPULAR_ZONES = originalZones;
      window.loadTimeZones = originalLoadTimeZones;
      window.i18n = originalI18n;
      window.renderTimezoneCurrentList = originalRenderTimezoneCurrentList;
      picker.remove();
      optionsList.remove();
      addButton.remove();
      currentList.remove();
    }
  });
});

describe('Eye-care reminder settings', () => {
  it('loads defaults when storage is empty', () => {
    expect(loadEyeCareReminderState()).toEqual({
      enabled: false,
      intervalMinutes: 20,
      browserNotification: false,
      lastReminder: null,
      elapsedVisibleMs: 0,
      lastVisibleAt: null,
      activeReminderAt: null,
      activeElapsedVisibleMs: 0,
      activeLastVisibleAt: null,
      visibilityPaused: false
    });
  });

  it('applies saved eye-care settings to controls', () => {
    localStorage.setItem('eyeCareReminder', JSON.stringify({
      enabled: true,
      intervalMinutes: 45,
      browserNotification: true,
      lastReminder: 123
    }));

    applyEyeCareReminderSettings();

    expect(document.getElementById('eye-care-enabled-setting').checked).toBe(true);
    expect(document.getElementById('eye-care-interval-setting').value).toBe('45');
    expect(document.getElementById('eye-care-browser-notification-setting').checked).toBe(true);
    expect(document.getElementById('eye-care-interval-option').style.display).toBe('');
    expect(document.getElementById('eye-care-browser-notification-option').style.display).toBe('');
  });

  it('resets elapsed progress when re-enabling the reminder', () => {
    localStorage.setItem('eyeCareReminder', JSON.stringify({
      enabled: false,
      intervalMinutes: 20,
      browserNotification: false,
      lastReminder: 123,
      elapsedVisibleMs: 19 * 60 * 1000,
      lastVisibleAt: 456,
      activeReminderAt: 789
    }));

    const enabledSetting = document.getElementById('eye-care-enabled-setting');
    enabledSetting.checked = true;
    enabledSetting.dispatchEvent(new Event('change'));

    const state = JSON.parse(localStorage.getItem('eyeCareReminder'));
    expect(state.enabled).toBe(true);
    expect(state.elapsedVisibleMs).toBe(0);
    expect(state.activeReminderAt).toBeNull();
    expect(Date.now() - state.lastReminder).toBeLessThan(1000);
    expect(Date.now() - state.lastVisibleAt).toBeLessThan(1000);
  });
});

describe('Video playback settings', () => {
  beforeEach(() => {
    localStorage.removeItem('videoAutoplay');
    localStorage.removeItem('videoMuted');
    localStorage.removeItem('videoPauseHidden');
    const existingAuto = document.getElementById('video-autoplay-setting');
    const existingMuted = document.getElementById('video-muted-setting');
    const existingPause = document.getElementById('video-pause-hidden-setting');
    if (existingAuto) existingAuto.remove();
    if (existingMuted) existingMuted.remove();
    if (existingPause) existingPause.remove();
  });

  it('loadVideoAutoplay returns true by default', () => {
    expect(loadVideoAutoplay()).toBe(true);
  });

  it('loadVideoAutoplay reads localStorage', () => {
    localStorage.setItem('videoAutoplay', 'false');
    expect(loadVideoAutoplay()).toBe(false);
  });

  it('loadVideoMuted returns true by default', () => {
    expect(window.loadVideoMuted()).toBe(true);
  });

  it('loadVideoMuted reads localStorage', () => {
    localStorage.setItem('videoMuted', 'false');
    expect(window.loadVideoMuted()).toBe(false);
  });

  it('loadVideoPauseHidden returns true by default', () => {
    expect(loadVideoPauseHidden()).toBe(true);
  });

  it('loadVideoPauseHidden reads localStorage', () => {
    localStorage.setItem('videoPauseHidden', 'false');
    expect(loadVideoPauseHidden()).toBe(false);
  });

  it('applyVideoPlaybackSettings sets checkboxes from localStorage', () => {
    const autoCheckbox = document.createElement('input');
    autoCheckbox.type = 'checkbox';
    autoCheckbox.id = 'video-autoplay-setting';
    document.body.appendChild(autoCheckbox);

    const mutedCheckbox = document.createElement('input');
    mutedCheckbox.type = 'checkbox';
    mutedCheckbox.id = 'video-muted-setting';
    document.body.appendChild(mutedCheckbox);

    const pauseCheckbox = document.createElement('input');
    pauseCheckbox.type = 'checkbox';
    pauseCheckbox.id = 'video-pause-hidden-setting';
    document.body.appendChild(pauseCheckbox);

    localStorage.setItem('videoAutoplay', 'false');
    localStorage.setItem('videoMuted', 'false');
    localStorage.setItem('videoPauseHidden', 'false');

    applyVideoPlaybackSettings();

    expect(autoCheckbox.checked).toBe(false);
    expect(mutedCheckbox.checked).toBe(false);
    expect(pauseCheckbox.checked).toBe(false);

    localStorage.setItem('videoAutoplay', 'true');
    localStorage.setItem('videoMuted', 'true');
    localStorage.setItem('videoPauseHidden', 'true');

    applyVideoPlaybackSettings();

    expect(autoCheckbox.checked).toBe(true);
    expect(mutedCheckbox.checked).toBe(true);
    expect(pauseCheckbox.checked).toBe(true);
  });

  it('muted change event updates video.muted and localStorage', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'currentSrc', { value: 'test.mp4', configurable: true });

    const mutedCheckbox = document.createElement('input');
    mutedCheckbox.type = 'checkbox';
    mutedCheckbox.id = 'video-muted-setting';
    document.body.appendChild(mutedCheckbox);

    mutedCheckbox.checked = false;
    mutedCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(videoEl.muted).toBe(false);
    expect(localStorage.getItem('videoMuted')).toBe('false');

    mutedCheckbox.checked = true;
    mutedCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(videoEl.muted).toBe(true);
    expect(localStorage.getItem('videoMuted')).toBe('true');

    delete videoEl.currentSrc;
    document.body.removeChild(mutedCheckbox);
  });

  it('autoplay change event adds active/ready classes on loaded video', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'readyState', { value: 2, configurable: true });
    Object.defineProperty(videoEl, 'currentSrc', { value: 'test.mp4', configurable: true });
    videoEl.play = vi.fn().mockReturnValue(Promise.resolve());

    const autoCheckbox = document.createElement('input');
    autoCheckbox.type = 'checkbox';
    autoCheckbox.id = 'video-autoplay-setting';
    autoCheckbox.checked = true;
    document.body.appendChild(autoCheckbox);

    autoCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(videoEl.dataset.crossfadeTriggered).toBe('true');
    expect(videoEl.classList.contains('active')).toBe(true);
    expect(videoEl.classList.contains('ready')).toBe(true);
    expect(localStorage.getItem('videoAutoplay')).toBe('true');

    autoCheckbox.checked = false;
    autoCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('videoAutoplay')).toBe('false');

    delete videoEl.readyState;
    delete videoEl.currentSrc;
    delete videoEl.dataset.crossfadeTriggered;
    videoEl.classList.remove('active', 'ready');
    document.body.removeChild(autoCheckbox);
  });

  it('autoplay change event adds loading class on unloaded video', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'readyState', { value: 0, configurable: true });
    Object.defineProperty(videoEl, 'currentSrc', { value: 'test.mp4', configurable: true });
    videoEl.classList.add('hidden');

    const autoCheckbox = document.createElement('input');
    autoCheckbox.type = 'checkbox';
    autoCheckbox.id = 'video-autoplay-setting';
    autoCheckbox.checked = true;
    document.body.appendChild(autoCheckbox);

    autoCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(videoEl.dataset.crossfadeTriggered).toBeUndefined();
    expect(videoEl.classList.contains('hidden')).toBe(false);
    expect(videoEl.classList.contains('loading')).toBe(true);
    expect(localStorage.getItem('videoAutoplay')).toBe('true');

    delete videoEl.readyState;
    delete videoEl.currentSrc;
    videoEl.classList.remove('loading');
    document.body.removeChild(autoCheckbox);
  });

  it('pauseHidden change event updates localStorage', () => {
    const pauseCheckbox = document.createElement('input');
    pauseCheckbox.type = 'checkbox';
    pauseCheckbox.id = 'video-pause-hidden-setting';
    document.body.appendChild(pauseCheckbox);

    pauseCheckbox.checked = false;
    pauseCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('videoPauseHidden')).toBe('false');

    pauseCheckbox.checked = true;
    pauseCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('videoPauseHidden')).toBe('true');

    document.body.removeChild(pauseCheckbox);
  });

  it('autoplay change event respects simple mode', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'readyState', { value: 2, configurable: true });
    Object.defineProperty(videoEl, 'currentSrc', { value: 'test.mp4', configurable: true });
    videoEl.play = vi.fn().mockReturnValue(Promise.resolve());

    delete videoEl.dataset.simpleModePaused;

    const autoCheckbox = document.createElement('input');
    autoCheckbox.type = 'checkbox';
    autoCheckbox.id = 'video-autoplay-setting';
    autoCheckbox.checked = true;
    document.body.appendChild(autoCheckbox);

    autoCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(videoEl.classList.contains('active')).toBe(true);

    autoCheckbox.checked = false;
    autoCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('videoAutoplay')).toBe('false');

    delete videoEl.readyState;
    delete videoEl.currentSrc;
    delete videoEl.dataset.crossfadeTriggered;
    videoEl.classList.remove('active', 'ready');
    document.body.removeChild(autoCheckbox);
  });
});

describe('Clock format settings', () => {
  it('loadClockFormatSetting returns auto by default', () => {
    expect(loadClockFormatSetting()).toBe('auto');
  });

  it('loadClockFormatSetting sanitizes invalid values', () => {
    localStorage.setItem('clockFormat', 'invalid');
    expect(loadClockFormatSetting()).toBe('auto');
  });

  it('loadClockFormatSetting preserves valid values', () => {
    localStorage.setItem('clockFormat', '24h');
    expect(loadClockFormatSetting()).toBe('24h');
  });
});

describe('Date format settings', () => {
  it('loadDateFormatSetting returns auto by default', () => {
    expect(loadDateFormatSetting()).toBe('auto');
  });

  it('loadDateFormatSetting sanitizes invalid values', () => {
    localStorage.setItem('dateFormat', 'bogus');
    expect(loadDateFormatSetting()).toBe('auto');
  });

  it('loadDateFormatSetting preserves valid values', () => {
    localStorage.setItem('dateFormat', 'compact');
    expect(loadDateFormatSetting()).toBe('compact');
  });
});

describe('Utility functions', () => {
  it('getClosestSettingSize picks nearest option', () => {
    expect(getClosestSettingSize(85, [60, 80, 100])).toBe(80);
    expect(getClosestSettingSize(95, [60, 80, 100])).toBe(100);
    expect(getClosestSettingSize(50, [60, 80, 100])).toBe(60);
  });
});

describe('Modern picker events', () => {
  it('emits one change event for font selection', () => {
    const events = [];
    const fontSelect = document.getElementById('clock-font-picker');

    fontSelect.addEventListener('change', () => {
      events.push('change');
    });

    initModernFontPickers();
    document.querySelector('.font-swatch').click();
    document.querySelector('.font-option').click();

    expect(events).toHaveLength(1);
  });

  it('emits one input event for color selection', () => {
    const events = [];
    const colorInput = document.getElementById('clock-color-picker');
    colorInput.type = 'color';
    colorInput.value = '#000000';

    colorInput.addEventListener('input', () => {
      events.push('input');
    });

    initModernColorPickers();
    document.querySelector('.color-swatch').click();
    document.querySelector('.color-chip').click();

    expect(events).toHaveLength(1);
  });

  it.each([
    ['font', 'initModernFontPickers', '.font-swatch'],
    ['color', 'initModernColorPickers', '.color-swatch']
  ])('removes document listeners when a %s picker is destroyed', (_, initMethod, swatchSelector) => {
    const addListener = vi.spyOn(document, 'addEventListener');
    const removeListener = vi.spyOn(document, 'removeEventListener');

    window[initMethod]();
    // The shared document listeners are attached on first show(), so open a
    // popup before capturing them.
    document.querySelector(swatchSelector).click();
    const clickHandler = addListener.mock.calls.find(([type]) => type === 'click')[1];
    const keydownHandler = addListener.mock.calls.find(([type]) => type === 'keydown')[1];
    window[initMethod]();

    expect(removeListener).toHaveBeenCalledWith('click', clickHandler);
    expect(removeListener).toHaveBeenCalledWith('keydown', keydownHandler);
    addListener.mockRestore();
    removeListener.mockRestore();
  });
});

describe('applyBg stale background regression', () => {
  beforeEach(() => {
    localStorage.setItem('homepageBg', 'stale-bg-id');
    window._backgrounds = [
      { id: 'Mountain View', type: 'image', thumb: 'thumb.jpg', url: 'full.jpg' }
    ];
    window._interactiveBackground = { stop: vi.fn() };
  });

  it('calls stopBackground when bgData lookup returns null', () => {
    applyBg();
    expect(window._interactiveBackground.stop).toHaveBeenCalled();
  });

  it('calls stopBackground when _backgrounds is undefined', () => {
    delete window._backgrounds;
    applyBg();
    expect(window._interactiveBackground.stop).toHaveBeenCalled();
  });
});

describe('captureBackgroundSnapshot interactive canvas capture', () => {
  let canvasEl;

  beforeEach(() => {
    canvasEl = document.getElementById('bg-interactive');
    if (!canvasEl) {
      canvasEl = document.createElement('canvas');
      canvasEl.id = 'bg-interactive';
      canvasEl.className = 'background-interactive';
      canvasEl.hidden = false;
      document.body.appendChild(canvasEl);
    } else {
      canvasEl.hidden = false;
    }

    // Ensure overlay is fresh (use setAttribute to avoid jsdom URL resolution)
    const overlayEl = document.getElementById('bg-transition-overlay');
    overlayEl.removeAttribute('src');
    overlayEl.classList.remove('active');

    // Ensure fullEl won't match (no loaded class, naturalWidth 0 in jsdom)
    const fullEl = document.getElementById('bg-full');
    fullEl.classList.remove('loaded');

    // Ensure videoEl won't match (no active class)
    const videoEl = document.getElementById('bg-video');
    videoEl.classList.remove('active');

    // Setup interactive background mock with an active background
    window._interactiveBackground = {
      stop: vi.fn(),
      currentBackgroundId: () => 'particles',
    };
  });

  afterEach(() => {
    delete window._interactiveBackground;
  });

  it('captures from canvas when interactive background is active', () => {
    // jsdom does not implement toDataURL without the canvas package, so mock it
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,mocked';

    try {
      captureBackgroundSnapshot();
      const overlayEl = document.getElementById('bg-transition-overlay');
      expect(overlayEl.getAttribute('src')).toContain('data:image/jpeg');
      expect(overlayEl.classList.contains('active')).toBe(true);
    } finally {
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
    }
  });

  it('skips canvas capture when interactive background has no active ID', () => {
    window._interactiveBackground.currentBackgroundId = () => '';

    captureBackgroundSnapshot();
    const overlayEl = document.getElementById('bg-transition-overlay');
    expect(overlayEl.getAttribute('src')).toBeNull();
    expect(overlayEl.classList.contains('active')).toBe(false);
  });

  it('skips canvas capture when currentBackgroundId is missing', () => {
    delete window._interactiveBackground.currentBackgroundId;

    captureBackgroundSnapshot();
    const overlayEl = document.getElementById('bg-transition-overlay');
    expect(overlayEl.getAttribute('src')).toBeNull();
    expect(overlayEl.classList.contains('active')).toBe(false);
  });

  it('skips canvas capture when canvas is hidden', () => {
    canvasEl.hidden = true;

    captureBackgroundSnapshot();
    const overlayEl = document.getElementById('bg-transition-overlay');
    expect(overlayEl.getAttribute('src')).toBeNull();
    expect(overlayEl.classList.contains('active')).toBe(false);
  });

  it('skips canvas capture when _interactiveBackground is undefined', () => {
    delete window._interactiveBackground;

    captureBackgroundSnapshot();
    const overlayEl = document.getElementById('bg-transition-overlay');
    expect(overlayEl.getAttribute('src')).toBeNull();
    expect(overlayEl.classList.contains('active')).toBe(false);
  });

  it('prioritizes canvas capture over full image when both are available', () => {
    const fullEl = document.getElementById('bg-full');
    fullEl.classList.add('loaded');
    Object.defineProperty(fullEl, 'naturalWidth', { value: 100, configurable: true });
    fullEl.setAttribute('src', 'https://example.com/full.jpg');

    const overlayEl = document.getElementById('bg-transition-overlay');
    overlayEl.removeAttribute('src');
    overlayEl.classList.remove('active');

    // Ensure videoEl won't match (no active class)
    const videoEl = document.getElementById('bg-video');
    videoEl.classList.remove('active');

    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,mocked-canvas';

    try {
      captureBackgroundSnapshot();
      expect(overlayEl.getAttribute('src')).toBe('data:image/jpeg;base64,mocked-canvas');
      expect(overlayEl.classList.contains('active')).toBe(true);
    } finally {
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
      fullEl.classList.remove('loaded');
      fullEl.removeAttribute('src');
    }
  });
});

describe('initSettings background startup', () => {
  it('requests the background immediately even if idle never runs', () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div class="background-container" id="background-container">
        <video class="background-video" id="bg-video"><source src="" type="video/mp4"></video>
        <img class="background-thumbnail" id="bg-thumbnail" src="" alt="">
        <img class="background-full" id="bg-full" src="" alt="">
        <img class="background-transition-overlay" id="bg-transition-overlay" src="" alt="">
        <canvas class="background-interactive" id="bg-interactive"></canvas>
      </div>
      <div class="settings-menu"></div>
      <section class="settings-section" data-section="about"></section>
    </body></html>`, {
      url: 'https://example.com',
      runScripts: 'dangerously'
    });

    try {
      const { window: isolatedWindow } = dom;
      const requestedSources = [];

      isolatedWindow.localStorage.setItem('homepageBg', 'Mountain View');
      isolatedWindow._backgrounds = [
        { id: 'Mountain View', type: 'image', thumb: 'thumb.jpg', url: 'full.jpg' }
      ];
      isolatedWindow._interactiveBackground = { stop() {} };
      isolatedWindow._customBackgrounds = undefined;
      isolatedWindow.i18n = {
        currentLanguage() { return 'en'; },
        getSupportedLanguages() { return []; },
        t(key) { return key; }
      };
      isolatedWindow.updateChecker = {
        getUpdateStatus() { return ''; },
        isEnabled() { return true; }
      };
      isolatedWindow.requestIdleCallback = vi.fn();
      isolatedWindow.requestAnimationFrame = (callback) => callback();
      isolatedWindow.cancelAnimationFrame = () => {};

      class MockImage {
        set src(value) {
          requestedSources.push(value);
          if (typeof this.onload === 'function') {
            this.onload();
          }
        }

        get src() {
          return requestedSources[requestedSources.length - 1] || '';
        }
      }

      isolatedWindow.Image = MockImage;

      injectScript('src/core/motion.js', dom.getInternalVMContext());
      injectScript('src/core/utils.js', dom.getInternalVMContext());
      injectScript('src/core/dom-ready.js', dom.getInternalVMContext());
      injectScript('src/ui/settings.js', dom.getInternalVMContext());

      isolatedWindow.document.dispatchEvent(new isolatedWindow.Event('DOMContentLoaded'));

      expect(isolatedWindow.requestIdleCallback).not.toHaveBeenCalled();
      expect(requestedSources).toContain('full.jpg');
      expect(isolatedWindow.document.body.getAttribute('data-bg')).toBe('Mountain View');
    } finally {
      dom.window.close();
    }
  });

  it('replaces the reduced-motion subscriber when settings.js is re-evaluated', () => {
    const dom = new JSDOM(`<!doctype html><html><body>
      <div class="background-container" id="background-container">
        <video class="background-video" id="bg-video"><source src="" type="video/mp4"></video>
        <img class="background-thumbnail" id="bg-thumbnail" src="" alt="">
        <img class="background-full" id="bg-full" src="" alt="">
        <img class="background-transition-overlay" id="bg-transition-overlay" src="" alt="">
      </div>
      <div class="settings-menu"></div>
      <section class="settings-section" data-section="about"></section>
    </body></html>`, {
      url: 'https://example.com',
      runScripts: 'dangerously'
    });

    try {
      const { window: isolatedWindow } = dom;
      const videoEl = isolatedWindow.document.getElementById('bg-video');
      const pauseSpy = vi.fn();

      isolatedWindow.localStorage.setItem('homepageBg', 'test-video');
      isolatedWindow._backgrounds = [
        { id: 'test-video', type: 'video', thumb: 'thumb.jpg', url: 'video.mp4' }
      ];
      isolatedWindow._interactiveBackground = { stop() {} };
      isolatedWindow._customBackgrounds = {
        isCustom: () => false,
        revokeAll() {}
      };
      isolatedWindow.loadSimpleMode = () => false;
      isolatedWindow.i18n = {
        currentLanguage() { return 'en'; },
        getSupportedLanguages() { return []; },
        t(key) { return key; }
      };
      isolatedWindow.updateChecker = {
        getUpdateStatus() { return ''; },
        isEnabled() { return true; }
      };
      isolatedWindow.WeatherWidget = { applySettings() {} };
      isolatedWindow.initModernColorPickers = () => {};
      isolatedWindow.initModernFontPickers = () => {};
      isolatedWindow.requestAnimationFrame = (callback) => callback();
      isolatedWindow.cancelAnimationFrame = () => {};
      videoEl.pause = () => {};
      videoEl.load = () => {};
      videoEl.play = () => Promise.resolve();

      injectScript('src/core/motion.js', dom.getInternalVMContext());
      injectScript('src/core/utils.js', dom.getInternalVMContext());
      injectScript('src/core/dom-ready.js', dom.getInternalVMContext());
      injectScript('src/ui/settings.js', dom.getInternalVMContext());
      if (!isolatedWindow.__unsubscribeVideoMotion) {
        isolatedWindow.initSettings();
      }

      Object.defineProperty(videoEl, 'currentSrc', { value: 'video.mp4', configurable: true });
      Object.defineProperty(videoEl, 'readyState', { value: 3, configurable: true });
      Object.defineProperty(videoEl, 'paused', { value: false, configurable: true });
      videoEl.classList.add('active');
      videoEl.pause = pauseSpy;

      isolatedWindow._setReducedForTests(true);
      expect(pauseSpy).toHaveBeenCalledTimes(1);

      videoEl.pause = () => {};
      injectScript('src/core/dom-ready.js', dom.getInternalVMContext());
      injectScript('src/ui/settings.js', dom.getInternalVMContext());
      if (!isolatedWindow.__unsubscribeVideoMotion) {
        isolatedWindow.initSettings();
      }
      videoEl.pause = pauseSpy;

      isolatedWindow._setReducedForTests(true);
      expect(pauseSpy).toHaveBeenCalledTimes(2);
    } finally {
      dom.window.close();
    }
  });
});

describe('Language settings', () => {
  it('loadLanguageSetting returns en by default', () => {
    expect(loadLanguageSetting()).toBe('en');
  });

  it('loadLanguageSetting reads localStorage', () => {
    localStorage.setItem('language', 'zh');
    expect(loadLanguageSetting()).toBe('zh');
  });

  it('getSupportedLanguages returns all 9 languages', () => {
    const languages = window.i18n.getSupportedLanguages();
    expect(languages).toHaveLength(9);
    const codes = languages.map(l => l.code);
    expect(codes).toContain('en');
    expect(codes).toContain('zh');
    expect(codes).toContain('ja');
    expect(codes).toContain('ko');
    expect(codes).toContain('es');
    expect(codes).toContain('fr');
    expect(codes).toContain('de');
    expect(codes).toContain('pt');
    expect(codes).toContain('ru');
  });

  it('renderLanguageOptions creates radio buttons in container', () => {
    const container = document.createElement('div');
    container.id = 'language-options-container';
    container.className = 'language-options';
    document.body.appendChild(container);
    renderLanguageOptions();
    const radios = container.querySelectorAll('input[type="radio"][name="language"]');
    expect(radios).toHaveLength(9);
    expect(radios[0].value).toBe('en');
    expect(radios[0].checked).toBe(true);
    document.body.removeChild(container);
  });

  it('returns key as fallback for missing translation', () => {
    localStorage.setItem('language', 'ja');
    const result = window.i18n.t('nonexistentKey');
    expect(result).toBe('nonexistentKey');
  });
});

describe('hideBackgroundOverlay', () => {
  beforeEach(() => {
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.removeAttribute('src');
    overlay.classList.remove('active');
    clearBackgroundTransitionTimeout();
  });

  it('returns early when overlay is not active', () => {
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.setAttribute('src', 'some-src');
    hideBackgroundOverlay();
    expect(overlay.getAttribute('src')).toBe('some-src');
    expect(overlay.classList.contains('active')).toBe(false);
  });

  it('removes active class immediately', () => {
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    hideBackgroundOverlay();
    expect(overlay.classList.contains('active')).toBe(false);
  });

  it('clears overlay src after transition duration', () => {
    vi.useFakeTimers();
    const overlay = document.getElementById('bg-transition-overlay');
    const originalSrc = 'some-src';
    overlay.setAttribute('src', originalSrc);
    overlay.classList.add('active');

    hideBackgroundOverlay();
    vi.advanceTimersByTime(400);

    expect(overlay.getAttribute('src')).toBe('');
    vi.useRealTimers();
  });

  it('preserves src if overlay becomes active again during fade', () => {
    vi.useFakeTimers();
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.setAttribute('src', 'some-src');
    overlay.classList.add('active');

    hideBackgroundOverlay();
    overlay.classList.add('active');
    vi.advanceTimersByTime(400);

    expect(overlay.getAttribute('src')).toBe('some-src');
    vi.useRealTimers();
  });
});

describe('captureBackgroundSnapshot non-interactive sources', () => {
  beforeEach(() => {
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.removeAttribute('src');
    overlay.classList.remove('active');

    const fullEl = document.getElementById('bg-full');
    fullEl.classList.remove('loaded');
    fullEl.removeAttribute('src');

    const videoEl = document.getElementById('bg-video');
    videoEl.classList.remove('active');

    const thumbnailEl = document.getElementById('bg-thumbnail');
    thumbnailEl.classList.add('hidden');
    thumbnailEl.removeAttribute('src');

    delete window._interactiveBackground;
  });

  it('captures from full image when loaded with naturalWidth > 0', () => {
    const fullEl = document.getElementById('bg-full');
    fullEl.classList.add('loaded');
    Object.defineProperty(fullEl, 'naturalWidth', { value: 100, configurable: true });
    fullEl.setAttribute('src', 'https://example.com/full.jpg');

    captureBackgroundSnapshot();
    const overlay = document.getElementById('bg-transition-overlay');
    expect(overlay.getAttribute('src')).toBe('https://example.com/full.jpg');
    expect(overlay.classList.contains('active')).toBe(true);
  });

  it('captures from video frame when active and ready', () => {
    const videoEl = document.getElementById('bg-video');
    videoEl.classList.add('active');
    Object.defineProperty(videoEl, 'currentSrc', { value: 'video.mp4', configurable: true });
    Object.defineProperty(videoEl, 'readyState', { value: 2, configurable: true });
    Object.defineProperty(videoEl, 'videoWidth', { value: 1920, configurable: true });
    Object.defineProperty(videoEl, 'videoHeight', { value: 1080, configurable: true });

    const origGetContext = HTMLCanvasElement.prototype.getContext;
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.getContext = () => ({ drawImage: () => {} });
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,video-mock';

    try {
      captureBackgroundSnapshot();
      const overlay = document.getElementById('bg-transition-overlay');
      expect(overlay.getAttribute('src')).toContain('data:image/jpeg');
      expect(overlay.classList.contains('active')).toBe(true);
    } finally {
      HTMLCanvasElement.prototype.getContext = origGetContext;
      HTMLCanvasElement.prototype.toDataURL = origToDataURL;
    }
  });

  it('captures from thumbnail when full and video sources unavailable', () => {
    const thumbnailEl = document.getElementById('bg-thumbnail');
    thumbnailEl.classList.remove('hidden');
    Object.defineProperty(thumbnailEl, 'naturalWidth', { value: 100, configurable: true });
    thumbnailEl.setAttribute('src', 'https://example.com/thumb.jpg');

    captureBackgroundSnapshot();
    const overlay = document.getElementById('bg-transition-overlay');
    expect(overlay.getAttribute('src')).toBe('https://example.com/thumb.jpg');
    expect(overlay.classList.contains('active')).toBe(true);
  });

  it('does nothing when no source is available', () => {
    captureBackgroundSnapshot();
    const overlay = document.getElementById('bg-transition-overlay');
    expect(overlay.getAttribute('src')).toBeNull();
    expect(overlay.classList.contains('active')).toBe(false);
  });
});

describe('clearBackgroundTransitionTimeout', () => {
  beforeEach(() => {
    clearBackgroundTransitionTimeout();
  });

  it('cancels overlay src clear timeout set by hideBackgroundOverlay', () => {
    vi.useFakeTimers();
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.setAttribute('src', 'some-src');
    overlay.classList.add('active');

    hideBackgroundOverlay();
    clearBackgroundTransitionTimeout();
    vi.advanceTimersByTime(400);

    expect(overlay.getAttribute('src')).toBe('some-src');
    vi.useRealTimers();
  });
});

describe('background image load failure recovery', () => {
  beforeEach(() => {
    const overlay = document.getElementById('bg-transition-overlay');
    overlay.removeAttribute('src');
    overlay.classList.remove('active');
    clearBackgroundTransitionTimeout();
  });

  it('calls hideBackgroundOverlay when applyBg static image onerror fires', () => {
    localStorage.setItem('homepageBg', 'Mountain View');
    window._backgrounds = [
      { id: 'Mountain View', type: 'image', thumb: 'thumb.jpg', url: 'bad-url.jpg' }
    ];
    window._interactiveBackground = { stop: vi.fn() };

    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    overlay.setAttribute('src', 'old-snapshot');

    // Intercept Image constructor to trigger onerror on the full-resolution load
    const origImage = window.Image;
    window.Image = function() {
      const img = new origImage(0, 0);
      const origSrcDescriptor = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(img), 'src'
      );
      Object.defineProperty(img, 'src', {
        set(value) {
          // Only trigger onerror for the full-resolution URL (not the thumbnail preload)
          if (value === 'bad-url.jpg' && typeof img.onerror === 'function') {
            img.onerror();
          }
          if (origSrcDescriptor && origSrcDescriptor.set) {
            origSrcDescriptor.set.call(img, value);
          }
        },
        configurable: true
      });
      img.onload = null;
      img.onerror = null;
      return img;
    };
    window.Image.prototype = origImage.prototype;

    try {
      applyBg();

      expect(overlay.classList.contains('active')).toBe(false);
    } finally {
      window.Image = origImage;
    }
  });

  it('calls hideBackgroundOverlay when custom background fullImg onerror fires', async () => {
    const bgData = {
      id: 'custom_test_1',
      type: 'image',
      data: new Blob(['fake'], { type: 'image/jpeg' }),
      thumb: 'data:image/jpeg;base64,thumb'
    };

    const mockDB = {
      transaction: () => {
        const tx = {
          oncomplete: null,
          objectStore: () => ({
            get: () => {
              const req = { result: null };
              setTimeout(() => {
                req.result = bgData;
                if (req.onsuccess) req.onsuccess();
                if (tx.oncomplete) tx.oncomplete();
              }, 0);
              return req;
            }
          })
        };
        return tx;
      },
      objectStoreNames: { contains: () => false }
    };

    const mockRequest = {
      onupgradeneeded: null,
      onerror: null,
      set onsuccess(fn) {
        fn({ target: { result: mockDB } });
      }
    };

    const origIndexedDB = globalThis.indexedDB;
    globalThis.indexedDB = { open: () => mockRequest };

    localStorage.setItem('homepageBg', 'custom_test_1');

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = () => 'blob:mock-url';
    URL.revokeObjectURL = () => {};

    injectScript('src/data/custom-backgrounds.js');

    expect(window._customBackgrounds).toBeDefined();

    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    overlay.setAttribute('src', 'old-snapshot');

    let hideOverlayCalled = false;
    const origHideOverlay = window.hideBackgroundOverlay;
    window.hideBackgroundOverlay = () => { hideOverlayCalled = true; };

    const origImage = window.Image;
    window.Image = function() {
      const img = new origImage();
      const origSrcDescriptor = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(img), 'src'
      );
      Object.defineProperty(img, 'src', {
        set(value) {
          if (typeof img.onerror === 'function') {
            img.onerror();
          }
          if (origSrcDescriptor && origSrcDescriptor.set) {
            origSrcDescriptor.set.call(img, value);
          }
        },
        configurable: true
      });
      img.onload = null;
      img.onerror = null;
      return img;
    };
    window.Image.prototype = origImage.prototype;

    try {
      const promise = window._customBackgrounds.apply('custom_test_1');
      await promise;
      expect(hideOverlayCalled).toBe(true);
    } finally {
      window.Image = origImage;
      window.hideBackgroundOverlay = origHideOverlay;
      globalThis.indexedDB = origIndexedDB;
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});

describe('video background transition overlay', () => {
  let origCanPlayType;

  function setupVideoBg() {
    localStorage.setItem('homepageBg', 'Mountain View');
    window._backgrounds = [
      { id: 'Mountain View', type: 'video', thumb: 'thumb.jpg', url: 'video.mp4' }
    ];
    window._interactiveBackground = { stop: vi.fn() };

    // Prevent stopBackground from calling URL.revokeObjectURL (not in jsdom)
    delete window._customBackgrounds;

    // Ensure video element has a <source> child for applyBg video path
    const videoEl = document.getElementById('bg-video');
    if (!videoEl.querySelector('source')) {
      const source = document.createElement('source');
      source.setAttribute('src', '');
      source.setAttribute('type', 'video/mp4');
      videoEl.appendChild(source);
    }

    // jsdom canPlayType returns empty string; mock it so supportsVideo() === true
    origCanPlayType = HTMLVideoElement.prototype.canPlayType;
    HTMLVideoElement.prototype.canPlayType = () => 'probably';
  }

  function tearDownBg() {
    if (origCanPlayType) {
      HTMLVideoElement.prototype.canPlayType = origCanPlayType;
      origCanPlayType = null;
    }
  }

  it('calls hideBackgroundOverlay when video autoplay is disabled', () => {
    setupVideoBg();

    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    overlay.setAttribute('src', 'old-snapshot');

    const origLoadVideoAutoplay = window.loadVideoAutoplay;
    window.loadVideoAutoplay = () => false;

    try {
      applyBg();
      const videoEl = document.getElementById('bg-video');
      // triggerCrossfade is set as the oncanplaythrough handler;
      // calling it directly invokes the closure
      if (typeof videoEl.oncanplaythrough === 'function') {
        videoEl.oncanplaythrough();
      }
      // If triggerCrossfade ran, it would set crossfadeTriggered
      expect(videoEl.dataset.crossfadeTriggered).toBe('true');
      expect(overlay.classList.contains('active')).toBe(false);
    } finally {
      window.loadVideoAutoplay = origLoadVideoAutoplay;
      tearDownBg();
    }
  });

  it('calls hideBackgroundOverlay when simple mode is active', () => {
    setupVideoBg();

    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    overlay.setAttribute('src', 'old-snapshot');

    const origLoadSimpleMode = window.loadSimpleMode;
    window.loadSimpleMode = () => true;

    try {
      applyBg();
      const videoEl = document.getElementById('bg-video');
      if (typeof videoEl.oncanplaythrough === 'function') {
        videoEl.oncanplaythrough();
      }
      expect(videoEl.dataset.crossfadeTriggered).toBe('true');
      expect(overlay.classList.contains('active')).toBe(false);
    } finally {
      window.loadSimpleMode = origLoadSimpleMode;
      tearDownBg();
    }
  });

  it('keeps the video active when reduced motion skips autoplay so resume can work later', () => {
    setupVideoBg();
    window._setReducedForTests(true);

    const overlay = document.getElementById('bg-transition-overlay');
    overlay.classList.add('active');
    overlay.setAttribute('src', 'old-snapshot');

    try {
      applyBg();
      const videoEl = document.getElementById('bg-video');
      if (typeof videoEl.oncanplaythrough === 'function') {
        videoEl.oncanplaythrough();
      }

      expect(videoEl.dataset.crossfadeTriggered).toBe('true');
      expect(videoEl.dataset.reducedMotionPaused).toBe('true');
      expect(videoEl.classList.contains('active')).toBe(true);
      expect(videoEl.classList.contains('ready')).toBe(true);
      expect(overlay.classList.contains('active')).toBe(false);
    } finally {
      window._setReducedForTests(false);
      tearDownBg();
    }
  });
});

describe('Manual update check button', () => {
  it('restores button state even when manualCheck rejects', async () => {
    if (!document.querySelector('.settings-section[data-section="about"]')) {
      const el = document.createElement('section');
      el.className = 'settings-section';
      el.setAttribute('data-section', 'about');
      document.body.appendChild(el);
    }

    const originalUpdateChecker = window.updateChecker;
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const manualCheck = vi.fn().mockRejectedValue(new Error('network'));

    vi.useFakeTimers();
    try {
      window.updateChecker = {
        getUpdateStatus: () => ({ status: 'idle' }),
        isEnabled: () => true,
        manualCheck,
      };

      window.initAboutSection();

      const button = document.getElementById('manual-update-check');
      expect(button).not.toBeNull();

      button.click();

      // Allow the async handler (including the rejected promise) to settle.
      await vi.advanceTimersByTimeAsync(0);

      expect(button.disabled).toBe(false);
      expect(button.textContent).toBe('Check Now');
      expect(manualCheck).toHaveBeenCalled();

      // Flush the 100 ms post-check initAboutSection refresh so it cannot
      // fire after the test environment is torn down. Fake timers are active,
      // so advance them rather than awaiting a real timeout.
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      vi.useRealTimers();
      window.updateChecker = originalUpdateChecker;
      consoleErrorSpy.mockRestore();
    }
  });

  it('keeps the inline manual-check result visible after the post-check refresh', async () => {
    if (!document.querySelector('.settings-section[data-section="about"]')) {
      const el = document.createElement('section');
      el.className = 'settings-section';
      el.setAttribute('data-section', 'about');
      document.body.appendChild(el);
    }
    const aboutSection = document.querySelector('.settings-section[data-section="about"]');
    document.querySelectorAll('.manual-check-result, .toast-notification')
      .forEach(el => el.remove());

    const originalFetch = window.fetch;
    window.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        tag_name: 'v1.0.0',
        html_url: 'https://example.com/release',
        published_at: '2026-01-01T00:00:00Z',
        body: ''
      })
    });

    vi.useFakeTimers();
    const originalCurrentVersion = window.updateChecker.currentVersion;

    try {
      window.updateChecker.currentVersion = '1.0.0';
      window.updateChecker._manualCheckResultState = null;

      window.initAboutSection();

      const button = document.getElementById('manual-update-check');
      expect(button).not.toBeNull();

      button.click();
      await vi.advanceTimersByTimeAsync(0);

      const shown = document.querySelector('.manual-check-result');
      expect(shown).not.toBeNull();
      expect(shown.parentElement).toBe(aboutSection);

      // settings.js schedules initAboutSection() 100 ms after the check
      await vi.advanceTimersByTimeAsync(100);

      const restored = document.querySelector('.manual-check-result');
      expect(restored).not.toBeNull();
      expect(restored.parentElement).toBe(aboutSection);

      await vi.advanceTimersByTimeAsync(5000);
      expect(document.querySelector('.manual-check-result')).toBeNull();
    } finally {
      window.fetch = originalFetch;
      vi.useRealTimers();
      window.updateChecker.currentVersion = originalCurrentVersion;
      window.updateChecker.hideManualCheckResult();
      window.updateChecker.hideManualCheckNotification();
    }
  });
});

describe('Background overlay settings', () => {
  beforeAll(() => {
    const container = document.getElementById('background-container');
    if (!document.getElementById('bg-overlay')) {
      const overlay = document.createElement('div');
      overlay.id = 'bg-overlay';
      overlay.className = 'background-overlay';
      container.appendChild(overlay);
    }

    function ensureRange(id, min, max) {
      if (document.getElementById(id)) return;
      const input = document.createElement('input');
      input.type = 'range';
      input.id = id;
      input.min = String(min);
      input.max = String(max);
      input.step = '1';
      document.body.appendChild(input);
    }

    function ensureOutput(id) {
      if (document.getElementById(id)) return;
      const output = document.createElement('output');
      output.id = id;
      document.body.appendChild(output);
    }

    ensureRange('bg-overlay-dim', 0, 80);
    ensureRange('bg-overlay-blur', 0, 12);
    ensureRange('bg-tint-strength', 0, 50);
    ensureOutput('bg-overlay-dim-value');
    ensureOutput('bg-overlay-blur-value');
    ensureOutput('bg-tint-strength-value');

    if (!document.getElementById('bg-tint-color')) {
      const color = document.createElement('input');
      color.type = 'color';
      color.id = 'bg-tint-color';
      document.body.appendChild(color);
    }

    if (!document.getElementById('bg-overlay-reset')) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'bg-overlay-reset';
      document.body.appendChild(button);
    }

    initBgOverlaySettings();
  });

  it('loadBgOverlaySettings returns defaults and does not write missing keys', () => {
    expect(loadBgOverlaySettings()).toEqual({
      opacity: 0,
      blur: 0,
      tint: '#000000',
      tintStrength: 0,
    });
    expect(localStorage.getItem('bgOverlayOpacity')).toBeNull();
    expect(localStorage.getItem('bgOverlayBlur')).toBeNull();
    expect(localStorage.getItem('bgTint')).toBeNull();
    expect(localStorage.getItem('bgTintStrength')).toBeNull();
  });

  it('clamps dim below 0 to 0 and above 80 to 80', () => {
    localStorage.setItem('bgOverlayOpacity', '-5');
    expect(loadBgOverlaySettings().opacity).toBe(0);
    expect(localStorage.getItem('bgOverlayOpacity')).toBe('0');

    localStorage.setItem('bgOverlayOpacity', '200');
    expect(loadBgOverlaySettings().opacity).toBe(80);
    expect(localStorage.getItem('bgOverlayOpacity')).toBe('80');
  });

  it('replaces partial slider strings with the default instead of truncating them', () => {
    localStorage.setItem('bgOverlayBlur', '12px');
    localStorage.setItem('bgOverlayOpacity', '40.8');
    const settings = loadBgOverlaySettings();
    expect(settings.blur).toBe(0);
    expect(settings.opacity).toBe(0);
    expect(localStorage.getItem('bgOverlayBlur')).toBe('0');
    expect(localStorage.getItem('bgOverlayOpacity')).toBe('0');
  });

  it('caps blur at 12px and tint strength at 50', () => {
    localStorage.setItem('bgOverlayBlur', '99');
    localStorage.setItem('bgTintStrength', '80');
    const settings = loadBgOverlaySettings();
    expect(settings.blur).toBe(12);
    expect(settings.tintStrength).toBe(50);
    expect(localStorage.getItem('bgOverlayBlur')).toBe('12');
    expect(localStorage.getItem('bgTintStrength')).toBe('50');

    localStorage.setItem('bgOverlayBlur', '-3');
    expect(loadBgOverlaySettings().blur).toBe(0);
    expect(localStorage.getItem('bgOverlayBlur')).toBe('0');
  });

  it('replaces a bad tint hex with #000000', () => {
    localStorage.setItem('bgTint', 'red');
    expect(loadBgOverlaySettings().tint).toBe('#000000');
    expect(localStorage.getItem('bgTint')).toBe('#000000');

    localStorage.setItem('bgTint', '#abc');
    expect(loadBgOverlaySettings().tint).toBe('#000000');

    localStorage.setItem('bgTint', '#AABBCC');
    expect(loadBgOverlaySettings().tint).toBe('#aabbcc');
    expect(localStorage.getItem('bgTint')).toBe('#aabbcc');
  });

  it('sets css vars and the inactive class', () => {
    const container = document.getElementById('background-container');
    const overlay = document.getElementById('bg-overlay');

    applyBgOverlaySettings();
    expect(container.style.getPropertyValue('--bg-overlay-opacity')).toBe('0');
    expect(container.style.getPropertyValue('--bg-overlay-blur')).toBe('0px');
    expect(container.style.getPropertyValue('--bg-tint')).toBe('rgba(0, 0, 0, 0)');
    expect(overlay.classList.contains('inactive')).toBe(true);
    expect(container.classList.contains('bg-overlay-blur-media')).toBe(false);
    expect(document.getElementById('bg-overlay-dim-value').textContent).toBe('0%');

    localStorage.setItem('bgOverlayOpacity', '40');
    localStorage.setItem('bgOverlayBlur', '6');
    localStorage.setItem('bgTint', '#112233');
    localStorage.setItem('bgTintStrength', '25');
    applyBgOverlaySettings();

    expect(container.style.getPropertyValue('--bg-overlay-opacity')).toBe('0.4');
    expect(container.style.getPropertyValue('--bg-overlay-blur')).toBe('6px');
    expect(container.style.getPropertyValue('--bg-tint')).toBe('rgba(17, 34, 51, 0.25)');
    expect(overlay.classList.contains('inactive')).toBe(false);
    expect(container.classList.contains('bg-overlay-blur-media')).toBe(true);
    expect(document.getElementById('bg-overlay-dim').value).toBe('40');
    expect(document.getElementById('bg-overlay-blur-value').textContent).toBe('6px');
    expect(document.getElementById('bg-tint-strength-value').textContent).toBe('25%');
    expect(document.getElementById('bg-tint-color').value).toBe('#112233');
  });

  it('persists slider input', () => {
    const dim = document.getElementById('bg-overlay-dim');
    dim.value = '55';
    dim.dispatchEvent(new Event('input'));
    expect(localStorage.getItem('bgOverlayOpacity')).toBe('55');
    expect(document.getElementById('bg-overlay-dim-value').textContent).toBe('55%');
    expect(document.getElementById('bg-overlay').classList.contains('inactive')).toBe(false);
  });

  it('reset removes the keys and restores defaults', () => {
    localStorage.setItem('bgOverlayOpacity', '40');
    localStorage.setItem('bgOverlayBlur', '4');
    localStorage.setItem('bgTint', '#ff00aa');
    localStorage.setItem('bgTintStrength', '20');
    applyBgOverlaySettings();

    document.getElementById('bg-overlay-reset').click();

    expect(localStorage.getItem('bgOverlayOpacity')).toBeNull();
    expect(localStorage.getItem('bgOverlayBlur')).toBeNull();
    expect(localStorage.getItem('bgTint')).toBeNull();
    expect(localStorage.getItem('bgTintStrength')).toBeNull();
    expect(loadBgOverlaySettings()).toEqual({
      opacity: 0,
      blur: 0,
      tint: '#000000',
      tintStrength: 0,
    });
    expect(document.getElementById('bg-overlay').classList.contains('inactive')).toBe(true);
    expect(document.getElementById('background-container').classList.contains('bg-overlay-blur-media')).toBe(false);
  });

  it('stopBackground does not clear overlay inactive or blur-media classes', () => {
    const container = document.getElementById('background-container');
    const overlay = document.getElementById('bg-overlay');
    overlay.classList.add('inactive');
    container.classList.add('bg-overlay-blur-media', 'video-fallback', 'video-error');

    stopBackground();

    expect(overlay.classList.contains('inactive')).toBe(true);
    expect(container.classList.contains('bg-overlay-blur-media')).toBe(true);
    expect(container.classList.contains('video-fallback')).toBe(false);
    expect(container.classList.contains('video-error')).toBe(false);
  });

  it('applyBgOverlaySettings is safe when the settings controls are missing', () => {
    const ids = [
      'bg-overlay-dim',
      'bg-overlay-blur',
      'bg-tint-strength',
      'bg-tint-color',
      'bg-overlay-reset',
      'bg-overlay-dim-value',
      'bg-overlay-blur-value',
      'bg-tint-strength-value',
    ];
    const removed = ids.map((id) => {
      const el = document.getElementById(id);
      const parent = el.parentNode;
      parent.removeChild(el);
      return { el, parent };
    });

    expect(() => applyBgOverlaySettings()).not.toThrow();

    removed.forEach(({ el, parent }) => parent.appendChild(el));
  });

  it('applyBgOverlaySettings is safe when the background nodes are missing', () => {
    const container = document.getElementById('background-container');
    const overlay = document.getElementById('bg-overlay');
    const containerParent = container.parentNode;
    containerParent.removeChild(container);

    expect(() => applyBgOverlaySettings()).not.toThrow();

    containerParent.appendChild(container);
    if (!container.contains(overlay)) container.appendChild(overlay);
  });
});

describe('Restart onboarding button closes Settings mid-rebind (#905)', () => {
  beforeAll(() => {
    injectScript('src/features/shortcuts.js');
  });

  let container;
  let aboutSection;
  let originalOnboardingTour;

  beforeEach(() => {
    container = document.getElementById('shortcuts-options');
    if (!container) {
      container = document.createElement('div');
      container.id = 'shortcuts-options';
      document.body.appendChild(container);
    }
    localStorage.removeItem('customShortcuts');
    Shortcuts.renderShortcutsSection();

    document.getElementById('settings-modal').classList.remove('modal-open');

    aboutSection = document.createElement('section');
    aboutSection.className = 'settings-section';
    aboutSection.setAttribute('data-section', 'about');
    document.body.appendChild(aboutSection);

    originalOnboardingTour = window.onboardingTour;
    window.onboardingTour = { reset: vi.fn(), start: vi.fn() };
    window.initAboutSection();
  });

  afterEach(() => {
    Shortcuts.reset();
    window.onboardingTour = originalOnboardingTour;
    aboutSection.remove();
  });

  it('cancels a pending rebind when the restart-tour button closes Settings', () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');

    const btn = container.querySelector('[data-action="focusSearch"]');
    btn.click();
    expect(btn.textContent).toBe('Press a key...');

    document.getElementById('restart-onboarding-btn').click();

    expect(modal.classList.contains('modal-open')).toBe(false);
    expect(window.onboardingTour.reset).toHaveBeenCalled();
    expect(window.onboardingTour.start).toHaveBeenCalled();

    expect(container.querySelector('[data-action="focusSearch"]').textContent).toBe('/');

    const event = new KeyboardEvent('keydown', {
      key: 'G',
      bubbles: true,
      cancelable: true
    });
    document.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(false);
    expect(Shortcuts.load().focusSearch).toBe('/');
  });
});

describe('Games steering keymap setting (#1023)', () => {
  beforeAll(() => {
    injectScript('src/features/games/shared.js');
  });

  const select = () => document.getElementById('games-keymap-setting');

  it('loadGamesKeymap defaults to wasd and falls back for unknown stored values', () => {
    localStorage.removeItem('games_keymap');
    expect(loadGamesKeymap()).toBe('wasd');

    localStorage.setItem('games_keymap', 'ijkl');
    expect(loadGamesKeymap()).toBe('ijkl');

    localStorage.setItem('games_keymap', 'bogus');
    expect(loadGamesKeymap()).toBe('wasd');
  });

  it('changing the select persists the choice and applies it to the games helpers', () => {
    const keymapSelect = select();
    keymapSelect.value = 'ijkl';
    keymapSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(localStorage.getItem('games_keymap')).toBe('ijkl');
    expect(window.gamesHelpers.getKeymap()).toBe('ijkl');
    expect(window.gamesHelpers.parseDirection({ code: 'KeyI' })).toBe('up');
    expect(window.gamesHelpers.parseDirection({ code: 'ArrowUp' })).toBe('up');
  });

  it('applyGamesKeymap re-syncs the select and helpers from storage', () => {
    localStorage.setItem('games_keymap', 'numpad');
    window.applyGamesKeymap();

    expect(select().value).toBe('numpad');
    expect(window.gamesHelpers.getKeymap()).toBe('numpad');
    expect(window.gamesHelpers.parseDirection({ code: 'Numpad8', key: '8' })).toBe('up');
  });

  it('persists the choice via the direct-write fallback when gamesHelpers is absent', () => {
    const helpers = window.gamesHelpers;
    delete window.gamesHelpers;
    try {
      const keymapSelect = select();
      keymapSelect.value = 'numpad';
      keymapSelect.dispatchEvent(new Event('change', { bubbles: true }));

      expect(localStorage.getItem('games_keymap')).toBe('numpad');
      expect(select().value).toBe('numpad');
    } finally {
      window.gamesHelpers = helpers;
    }
  });

  it('delegates to gamesHelpers.setKeymap once the helpers are restored', () => {
    const keymapSelect = select();
    keymapSelect.value = 'ijkl';
    keymapSelect.dispatchEvent(new Event('change', { bubbles: true }));

    expect(localStorage.getItem('games_keymap')).toBe('ijkl');
    expect(window.gamesHelpers.getKeymap()).toBe('ijkl');
    expect(window.gamesHelpers.parseDirection({ code: 'KeyI' })).toBe('up');
  });
});

describe('Games FPS readout setting (#1036)', () => {
  const checkbox = () => document.getElementById('games-fps-setting');

  it('loadGamesFps defaults to off and reads the persisted preference', () => {
    localStorage.removeItem('games_fps_enabled');
    expect(loadGamesFps()).toBe(false);

    localStorage.setItem('games_fps_enabled', 'true');
    expect(loadGamesFps()).toBe(true);

    localStorage.setItem('games_fps_enabled', 'false');
    expect(loadGamesFps()).toBe(false);
  });

  it('toggling the checkbox persists the preference and syncs the control', () => {
    const box = checkbox();

    box.checked = true;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('games_fps_enabled')).toBe('true');
    expect(loadGamesFps()).toBe(true);
    expect(box.checked).toBe(true);

    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    expect(localStorage.getItem('games_fps_enabled')).toBe('false');
    expect(loadGamesFps()).toBe(false);
    expect(box.checked).toBe(false);
  });

  it('applyGamesFps re-syncs the checkbox from storage', () => {
    localStorage.setItem('games_fps_enabled', 'true');
    window.applyGamesFps();
    expect(checkbox().checked).toBe(true);

    localStorage.setItem('games_fps_enabled', 'false');
    window.applyGamesFps();
    expect(checkbox().checked).toBe(false);
  });
});

describe('Games toggle refreshes Alt+N app shortcut badges (#1061)', () => {
  it('applyGamesEnabled re-syncs badges after Games visibility changes', () => {
    const refresh = vi.fn();
    const originalShortcuts = window.Shortcuts;
    window.Shortcuts = { refreshAppShortcutBadges: refresh };
    try {
      applyGamesEnabled(false);
      expect(refresh).toHaveBeenCalledTimes(1);
      applyGamesEnabled(true);
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      if (originalShortcuts === undefined) {
        delete window.Shortcuts;
      } else {
        window.Shortcuts = originalShortcuts;
      }
    }
  });
});

describe('What\'s New button in About (#1046)', () => {
  let aboutSection;
  let originalCurrentVersion;

  beforeAll(() => {
    injectScript('src/features/release-notes.js');
  });

  beforeEach(() => {
    document.querySelectorAll('.settings-section[data-section="about"]').forEach((el) => el.remove());
    aboutSection = document.createElement('section');
    aboutSection.className = 'settings-section';
    aboutSection.setAttribute('data-section', 'about');
    document.body.appendChild(aboutSection);

    originalCurrentVersion = window.CURRENT_VERSION;
    window.CURRENT_VERSION = '0.5.4';
    localStorage.removeItem(window.releaseNotes.LAST_SEEN_VERSION_KEY);
    localStorage.removeItem(window.releaseNotes.INSTALL_REASON_KEY);
    window.initAboutSection();
  });

  afterEach(() => {
    document.querySelectorAll('.release-notes-modal').forEach((el) => el.remove());
    aboutSection.remove();
    window.CURRENT_VERSION = originalCurrentVersion;
    localStorage.removeItem(window.releaseNotes.LAST_SEEN_VERSION_KEY);
    localStorage.removeItem(window.releaseNotes.INSTALL_REASON_KEY);
  });

  it('renders a What\'s New control labeled with the whatsNew i18n key', () => {
    const button = document.getElementById('whats-new-btn');
    expect(button).not.toBeNull();
    expect(button.getAttribute('data-i18n')).toBe('whatsNew');
    expect(button.textContent).toContain('What\'s New');
  });

  it('opens the current version release-notes modal without recording lastSeenVersion', () => {
    document.getElementById('whats-new-btn').click();

    const modal = document.querySelector('.release-notes-modal');
    expect(modal).not.toBeNull();
    expect(modal.textContent).toContain('v0.5.4');
    expect(modal.querySelector('.release-notes-list li').textContent).toContain(
      'Added multi-select to the Todo list'
    );
    expect(localStorage.getItem(window.releaseNotes.LAST_SEEN_VERSION_KEY)).toBeNull();
  });

  it('leaves an already-seen version untouched so no duplicate upgrade modal follows', () => {
    localStorage.setItem(window.releaseNotes.LAST_SEEN_VERSION_KEY, '0.5.4');

    document.getElementById('whats-new-btn').click();
    expect(document.querySelector('.release-notes-modal')).not.toBeNull();
    expect(localStorage.getItem(window.releaseNotes.LAST_SEEN_VERSION_KEY)).toBe('0.5.4');

    document.querySelector('.release-notes-modal').remove();
    expect(window.releaseNotes.detectAndShow()).toBe('up-to-date');
    expect(document.querySelector('.release-notes-modal')).toBeNull();
  });

  it('does not throw when the release-notes module is unavailable at click time', () => {
    const originalReleaseNotes = window.releaseNotes;
    window.releaseNotes = undefined;
    try {
      const button = document.getElementById('whats-new-btn');
      expect(() => button.click()).not.toThrow();
      expect(document.querySelector('.release-notes-modal')).toBeNull();
    } finally {
      window.releaseNotes = originalReleaseNotes;
    }
  });
});
