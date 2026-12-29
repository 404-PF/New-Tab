// Drains pending promise jobs and timers so async effects settle before assertions.
// Each spec binds its own counts via createFlush so timing matches the original helper.
export async function flush({ microtasks = 0, macrotasks = 0, delayMs } = {}) {
  for (let i = 0; i < microtasks; i += 1) await Promise.resolve();
  for (let i = 0; i < macrotasks; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  if (delayMs !== undefined) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

export function createFlush(defaults) {
  return (overrides = {}) => flush({ ...defaults, ...overrides });
}

export function flushMacrotasks(n) {
  return flush({ microtasks: 1, macrotasks: n });
}
