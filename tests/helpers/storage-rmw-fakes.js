import vm from 'vm';
import { injectScript } from './inject-script.js';

// asyncWrites: 'pending' keeps setItemAsync unresolved until control.resolveAsyncWrite() settles the oldest one (FIFO);
// 'reject' makes setItemAsync reject. Omit to leave setItemAsync undefined.
export function createFakeStorage({
  persisted = new Map(),
  rejectNextWrite = false,
  asyncWrites
} = {}) {
  const control = {
    persisted,
    rejectNextWrite,
    rejectWrites: false,
    resolveAsyncWrite: null
  };

  const storage = {
    getItem(key) {
      return persisted.has(key) ? persisted.get(key) : null;
    },
    setItem(key, value) {
      if (control.rejectWrites) return false;
      if (control.rejectNextWrite) {
        control.rejectNextWrite = false;
        return false;
      }
      persisted.set(key, String(value));
      return true;
    },
    removeItemAsync(key) {
      persisted.delete(key);
      return Promise.resolve(true);
    }
  };

  if (asyncWrites === 'pending') {
    const pendingResolvers = [];
    control.resolveAsyncWrite = () => {
      const resolve = pendingResolvers.shift();
      if (resolve) resolve(true);
    };
    storage.setItemAsync = (key, value) => {
      persisted.set(key, String(value));
      return new Promise(resolve => {
        pendingResolvers.push(resolve);
      });
    };
  } else if (asyncWrites === 'reject') {
    storage.setItemAsync = () => Promise.reject(new Error('bridge write failed'));
  }

  return { storage, control };
}

export function loadStorageRmw(storage) {
  const context = vm.createContext({ localStorage: storage, console });
  injectScript('src/core/storage-rmw.js', context);
  return context;
}
