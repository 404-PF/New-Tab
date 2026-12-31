import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';
import { createFlush } from './helpers/flush.js';
import { setupPomodoroEnv } from './helpers/pomodoro-env.js';

// Regression for the SonarCloud S9383 findings in pomodoro.js. The click handlers
// fired async timer actions without observing the returned promise, so a failed
// Web Locks request or storage write became an unhandled promise rejection.

const lockOptions = { rejectLocks: false };
let restoreEnv;

beforeAll(() => {
  restoreEnv = setupPomodoroEnv(lockOptions);
  injectScript('src/features/pomodoro.js');
});

afterAll(() => {
  restoreEnv?.();
});

afterEach(() => {
  lockOptions.rejectLocks = false;
  vi.restoreAllMocks();
  window.stopPomodoro?.();
  document.getElementById('pomodoro-widget')?.remove();
});

const flush = createFlush({ microtasks: 10, macrotasks: 1 });

function createFocusButton(todoId) {
  const btn = document.createElement('button');
  btn.className = 'todo-focus-btn';
  btn.dataset.todoId = todoId;
  document.body.appendChild(btn);
  return btn;
}

async function expectClickLogsFailure(action, { startTodoId, getTarget }) {
  window.savePomodoroDurations({ enabled: true, workDuration: 25 });
  if (startTodoId) {
    window.startPomodoro(startTodoId);
    await flush();
  }

  const target = getTarget();
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  try {
    lockOptions.rejectLocks = true;
    target.click();
    await flush();
  } finally {
    process.off('unhandledRejection', unhandled);
    if (target.classList.contains('todo-focus-btn')) target.remove();
  }

  expect(unhandled).not.toHaveBeenCalled();
  expect(errorSpy).toHaveBeenCalledWith(`Pomodoro ${action} action failed:`, expect.any(Error));
}

describe('Pomodoro click handlers surface async failures', () => {
  it.each([
    ['pause', '.pomodoro-pause-btn'],
    ['skip', '.pomodoro-skip-btn'],
    ['reset', '.pomodoro-reset-btn']
  ])('logs a failed %s widget action', (action, selector) =>
    expectClickLogsFailure(action, {
      startTodoId: 'todo-1',
      getTarget: () => document.querySelector(selector)
    }));

  it('logs a failed start action from a todo focus button', () =>
    expectClickLogsFailure('start', { getTarget: () => createFocusButton('todo-2') }));

  it('logs a failed stop action from the active todo focus button', () =>
    expectClickLogsFailure('stop', {
      startTodoId: 'todo-3',
      getTarget: () => createFocusButton('todo-3')
    }));
});
