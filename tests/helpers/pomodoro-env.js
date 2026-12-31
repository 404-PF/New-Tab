import { injectScript } from './inject-script.js';

// Pass the same options object to tests and mutate `rejectLocks` per test to
// toggle lock-request failures without re-running setup.
export function setupPomodoroEnv(options = {}) {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks');
  const originalVisibilityInterval = window.VisibilityInterval;

  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request(name, callback) {
        if (options.rejectLocks) return Promise.reject(new Error('lock request failed'));
        return Promise.resolve().then(() => callback({ name }));
      }
    }
  });

  const header = document.createElement('div');
  header.className = 'todo-header';
  document.body.appendChild(header);

  injectScript('src/core/utils.js');

  window.VisibilityInterval = class {
    constructor() {}
    destroy() {}
  };

  return function restore() {
    header.remove();
    if (originalLocks) {
      Object.defineProperty(navigator, 'locks', originalLocks);
    } else {
      delete navigator.locks;
    }
    window.VisibilityInterval = originalVisibilityInterval;
  };
}
