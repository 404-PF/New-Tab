// tests/simple-mode.test.js
// Verifies that simple mode toggles correctly and emits a shared event.

/* global applySimpleMode, loadSimpleMode */

import { injectScript } from './helpers/inject-script.js';

let origCanPlayType;

beforeAll(() => {
  injectScript('src/core/utils.js');
  injectScript('src/features/simple-mode.js');
});

beforeEach(() => {
  localStorage.removeItem('simpleMode');

  // Ensure simple-mode checkbox and search-bar stubs exist in the DOM
  let checkbox = document.getElementById('simple-mode-checkbox');
  if (!checkbox) {
    checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'simple-mode-checkbox';
    document.body.appendChild(checkbox);
  }
  let searchBar = document.querySelector('.search-bar');
  if (!searchBar) {
    searchBar = document.createElement('div');
    searchBar.classList.add('search-bar');
    document.body.appendChild(searchBar);
  }

  // Set up video stub like prefers-reduced-motion.test.js
  const videoEl = document.getElementById('bg-video');
  if (videoEl) {
    if (!videoEl.querySelector('source')) {
      const source = document.createElement('source');
      source.setAttribute('src', '');
      source.setAttribute('type', 'video/mp4');
      videoEl.appendChild(source);
    }
    origCanPlayType = HTMLVideoElement.prototype.canPlayType;
    HTMLVideoElement.prototype.canPlayType = () => 'maybe';
  }
});

afterEach(() => {
  if (origCanPlayType) {
    HTMLVideoElement.prototype.canPlayType = origCanPlayType;
    origCanPlayType = null;
  }
  const videoEl = document.getElementById('bg-video');
  if (videoEl) {
    delete videoEl.currentSrc;
    delete videoEl.readyState;
    delete videoEl.dataset.simpleModePaused;
    videoEl.classList.remove('active', 'ready');
  }
});

describe('simple-mode', () => {
  it('loadSimpleMode reads localStorage', () => {
    expect(loadSimpleMode()).toBe(false);
    localStorage.setItem('simpleMode', 'true');
    expect(loadSimpleMode()).toBe(true);
    localStorage.setItem('simpleMode', 'false');
    expect(loadSimpleMode()).toBe(false);
  });

  it('applySimpleMode toggles body class', () => {
    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();
    expect(document.body.classList.contains('simple-mode')).toBe(true);

    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    expect(document.body.classList.contains('simple-mode')).toBe(false);
  });

  it('applySimpleMode checks the checkbox', () => {
    const checkbox = document.getElementById('simple-mode-checkbox');

    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();
    expect(checkbox.checked).toBe(true);

    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    expect(checkbox.checked).toBe(false);
  });

  it('applySimpleMode leaves the normal search bar layout unchanged', () => {
    const searchBar = document.querySelector('.search-bar');
    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    const normalLayout = {
      className: searchBar.className,
      style: searchBar.getAttribute('style')
    };

    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();
    expect({ className: searchBar.className, style: searchBar.getAttribute('style') }).toEqual(normalLayout);

    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    expect({ className: searchBar.className, style: searchBar.getAttribute('style') }).toEqual(normalLayout);
  });

  it('applySimpleMode emits simpleModeChanged event', () => {
    const spy = vi.fn();
    window.addEventListener('simpleModeChanged', spy);

    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].detail).toEqual({ enabled: true });

    spy.mockClear();
    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].detail).toEqual({ enabled: false });

    window.removeEventListener('simpleModeChanged', spy);
  });

  it('simpleModeChanged reports the effective rendered state when focus mode is active', () => {
    const spy = vi.fn();
    window.loadFocusMode = () => true;
    window.addEventListener('simpleModeChanged', spy);

    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();

    expect(document.body.classList.contains('simple-mode')).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].detail).toEqual({ enabled: false });

    window.removeEventListener('simpleModeChanged', spy);
    delete window.loadFocusMode;
  });

  it('simpleModeChanged event is a CustomEvent', () => {
    let receivedEvent = null;
    const handler = (e) => { receivedEvent = e; };
    window.addEventListener('simpleModeChanged', handler);

    localStorage.setItem('simpleMode', 'true');
    applySimpleMode();
    expect(receivedEvent).toBeInstanceOf(CustomEvent);
    expect(receivedEvent.type).toBe('simpleModeChanged');

    window.removeEventListener('simpleModeChanged', handler);
  });

  it('does not pause video when simple mode is enabled', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'currentSrc', { value: 'https://example.com/video.mp4', configurable: true });
    Object.defineProperty(videoEl, 'readyState', { value: 4, configurable: true });
    const origPaused = Object.getOwnPropertyDescriptor(HTMLVideoElement.prototype, 'paused');
    Object.defineProperty(videoEl, 'paused', { value: false, configurable: true });

    const safePauseSpy = vi.fn();
    window.safePause = safePauseSpy;

    localStorage.setItem('simpleMode', 'true');
    const pausedBefore = videoEl.paused;
    applySimpleMode();
    expect(videoEl.dataset.simpleModePaused).toBeUndefined();
    expect(safePauseSpy).not.toHaveBeenCalled();
    expect(videoEl.paused).toBe(pausedBefore);

    if (origPaused) Object.defineProperty(videoEl, 'paused', origPaused);
  });

  it('does not restart an already paused video when simple mode is disabled', () => {
    const videoEl = document.getElementById('bg-video');
    Object.defineProperty(videoEl, 'currentSrc', { value: 'https://example.com/video.mp4', configurable: true });
    Object.defineProperty(videoEl, 'readyState', { value: 4, configurable: true });
    Object.defineProperty(videoEl, 'paused', { value: true, configurable: true });
    videoEl.dataset.simpleModePaused = 'true';
    const playSpy = vi.fn().mockResolvedValue(undefined);
    videoEl.play = playSpy;
    window.loadVideoAutoplay = () => true;

    localStorage.setItem('simpleMode', 'false');
    applySimpleMode();
    expect(videoEl.dataset.simpleModePaused).toBe('true');
    expect(playSpy).not.toHaveBeenCalled();
  });

  it('setSimpleMode persists, applies, and reports only failed writes', () => {
    const persistSpy = vi.fn((key, value) => {
      localStorage.setItem(key, String(value));
      return true;
    });
    const reportSpy = vi.fn(() => true);
    window.persistSetting = persistSpy;
    window.reportFeatureToggleSaveError = reportSpy;

    window.setSimpleMode(true);
    expect(persistSpy).toHaveBeenCalledWith('simpleMode', true);
    expect(document.body.classList.contains('simple-mode')).toBe(true);
    expect(reportSpy).not.toHaveBeenCalled();

    persistSpy.mockImplementationOnce(() => false);
    window.setSimpleMode(false);
    expect(reportSpy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('simple-mode-checkbox').checked).toBe(true);
  });
});
