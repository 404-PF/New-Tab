import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

const CORE_CSS = readFileSync(resolve(process.cwd(), 'css/core.css'), 'utf-8');
const FEATURES_CSS = readFileSync(resolve(process.cwd(), 'css/features.css'), 'utf-8');

beforeAll(() => {
  injectScript('src/features/accessibility.js');
  injectScript('src/features/shortcuts.js');
  injectScript('src/data/custom-backgrounds.js');
});

beforeEach(() => {
  document.body.className = '';
  document.body.style.overflow = '';
  delete document.body.dataset.modalScrollLock;
  document.querySelectorAll('#bg-confirm-dialog').forEach((el) => el.remove());
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.className = '';
  window.Accessibility.refresh();
});

afterEach(() => {
  document.querySelectorAll('#bg-confirm-dialog').forEach((el) => el.remove());
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.className = '';
  document.body.style.overflow = '';
  delete document.body.dataset.modalScrollLock;
  window.Accessibility.refresh();
});

describe('UI conventions minimal slice (#1343)', () => {
  it('centralizes shared modal chrome tokens in core.css :root', () => {
    const rootBlock = (CORE_CSS.match(/:root\s*\{[^}]*\}/) || [''])[0];
    ['--modal-backdrop', '--modal-radius', '--modal-padding', '--modal-animation-duration', '--modal-content-animation-duration'].forEach((token) => {
      expect(rootBlock).toContain(token + ':');
    });
    expect(rootBlock).toMatch(/--modal-backdrop:\s*rgba\(0,\s*0,\s*0,\s*0\.6\)/);
    expect(rootBlock).toMatch(/--modal-radius:\s*16px/);
  });

  it('uses the shared tokens for ai-confirm and bg-confirm instead of literals', () => {
    expect(FEATURES_CSS).toMatch(/\.ai-confirm-overlay\s*\{[^}]*background:\s*var\(--modal-backdrop\)/);
    expect(FEATURES_CSS).toMatch(/\.bg-confirm-overlay\s*\{[^}]*background:\s*var\(--modal-backdrop\)/);
    expect(FEATURES_CSS).toMatch(/\.ai-confirm-content\s*\{[^}]*border-radius:\s*var\(--modal-radius\)/);
    expect(FEATURES_CSS).toMatch(/\.bg-confirm-content\s*\{[^}]*border-radius:\s*var\(--modal-radius\)/);
    expect(FEATURES_CSS).toMatch(/\.bg-confirm-content\s*\{[^}]*padding:\s*var\(--modal-padding\)/);
  });

  it('keeps both modal registries in parity including data-import-dialog', () => {
    const defIds = window.ModalHelper.definitions.map((def) => def.id).sort();
    const selectorIds = window.Shortcuts.selectors
      .map((entry) => entry.selector.replace(/^#/, ''))
      .filter((id) => id !== 'app-context-menu')
      .sort();
    expect(selectorIds).toEqual(defIds);
    expect(defIds).toContain('data-import-dialog');
    expect(selectorIds).toContain('data-import-dialog');
  });

  it('exposes a shared ModalHelper close contract', () => {
    expect(typeof window.ModalHelper.isOpen).toBe('function');
    expect(typeof window.ModalHelper.closeById).toBe('function');
    expect(typeof window.ModalHelper.closeTop).toBe('function');

    const modal = document.getElementById('settings-modal');
    expect(window.ModalHelper.isOpen('settings-modal')).toBe(false);
    modal.classList.add('modal-open');
    window.Accessibility.refresh();
    expect(window.ModalHelper.isOpen('settings-modal')).toBe(true);
    expect(window.ModalHelper.closeById('settings-modal')).toBe(true);
    expect(modal.classList.contains('modal-open')).toBe(false);
  });

  it('locks page scroll while a modal is open and restores it on close', () => {
    const modal = document.getElementById('settings-modal');
    modal.classList.add('modal-open');
    window.Accessibility.refresh();
    expect(document.body.style.overflow).toBe('hidden');

    modal.classList.remove('modal-open');
    window.Accessibility.refresh();
    expect(document.body.style.overflow).toBe('');
    expect(document.body.dataset.modalScrollLock).toBeUndefined();
  });

  it('creates bg-confirm with dialog semantics and button types', async () => {
    const confirmPromise = window._customBackgrounds.showConfirmDialog('Title', 'Message');
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 4000;
      const check = () => {
        if (window.ModalHelper.isOpen('bg-confirm-dialog')) resolve();
        else if (Date.now() >= deadline) reject(new Error('Timed out waiting for bg-confirm-dialog to open'));
        else setTimeout(check, 10);
      };
      check();
    });
    window.Accessibility.refresh();
    expect(document.body.style.overflow).toBe('hidden');

    const dialog = document.getElementById('bg-confirm-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.querySelector('.bg-confirm-cancel').type).toBe('button');
    expect(dialog.querySelector('.bg-confirm-delete').type).toBe('button');

    dialog.querySelector('.bg-confirm-cancel').click();
    await expect(confirmPromise).resolves.toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(document.getElementById('bg-confirm-dialog')).toBeNull();
    window.Accessibility.refresh();
    expect(document.body.style.overflow).toBe('');
  });
});
