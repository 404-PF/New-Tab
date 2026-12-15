import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/core/toast.js');
});

describe('notifyToast without window.showToast', () => {
  let showToastBackup;
  let warnSpy;

  beforeEach(() => {
    showToastBackup = window.showToast;
    delete window.showToast;
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    window.showToast = showToastBackup;
    warnSpy.mockRestore();
  });

  it('warns with the log tag when a tag is given', () => {
    window.notifyToast('Save failed', 'error', 'test-tag');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain('[test-tag]');
    expect(warnSpy.mock.calls[0][1]).toBe('Save failed');
  });

  it('stays silent when no log tag is given', () => {
    window.notifyToast('Save failed', 'error');

    expect(warnSpy).not.toHaveBeenCalled();
  });
});
