// src/core/storage-rmw.js - Conflict-aware localStorage read-modify-write support

(function () {
  'use strict';

  const TARGET_KEYS = new Set([
    'todos',
    'notes',
    'ai_conversations'
  ]);
  const missing = Symbol('missing');
  const removed = Symbol('removed');
  const storage = globalThis.localStorage;

  if (!storage || typeof storage.getItem !== 'function' || typeof storage.setItem !== 'function') {
    return;
  }

  const nativeGetItem = storage.getItem.bind(storage);
  const nativeSetItem = storage.setItem.bind(storage);
  const nativeSetItemAsync = typeof storage.setItemAsync === 'function'
    ? storage.setItemAsync.bind(storage)
    : null;
  const nativeRemoveItemAsync = typeof storage.removeItemAsync === 'function'
    ? storage.removeItemAsync.bind(storage)
    : null;
  const lastLocalValues = new Map();
  const localWriteGenerations = new Map();

  /** Clone a JSON-compatible merge value without sharing mutable references. */
  function clone(value) {
    if (value === missing || value === undefined || value === null || typeof value !== 'object') {
      return value;
    }
    if (typeof structuredClone === 'function') return structuredClone(value);
    if (Array.isArray(value)) return value.map(clone);

    const copy = {};
    Object.keys(value).forEach(key => {
      copy[key] = clone(value[key]);
    });
    return copy;
  }

  /** Return whether a value is a plain object suitable for recursive merging. */
  function isPlainObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  }

  /** Compare two JSON-compatible values for structural equality. */
  function deepEqual(left, right) {
    if (left === right) return true;
    if (left === missing || right === missing) return false;
    if (typeof left !== typeof right || left === null || right === null) return false;

    if (Array.isArray(left) && Array.isArray(right)) {
      if (left.length !== right.length) return false;
      return left.every((value, index) => deepEqual(value, right[index]));
    }

    if (isPlainObject(left) && isPlainObject(right)) {
      const leftKeys = Object.keys(left);
      const rightKeys = Object.keys(right);
      if (leftKeys.length !== rightKeys.length) return false;
      return leftKeys.every(key => Object.hasOwn(right, key) && deepEqual(left[key], right[key]));
    }

    return false;
  }

  /** Parse persisted JSON, returning the missing sentinel for invalid input. */
  function parseJson(raw) {
    if (typeof raw !== 'string') return missing;
    try {
      return JSON.parse(raw);
    } catch {
      return missing;
    }
  }

  /** Read a non-empty string identifier from an object when one exists. */
  function getId(value) {
    return value && typeof value === 'object' && typeof value.id === 'string' && value.id
      ? value.id
      : null;
  }

  /** Build a stable fallback identity for legacy objects without IDs. */
  function getDeterministicIdentity(value) {
    if (!isPlainObject(value)) return null;

    if (typeof value.role === 'string' && Number.isFinite(value.timestamp)) {
      return 'message:' + value.role + ':' + value.timestamp;
    }

    const normalized = {};
    Object.keys(value).sort((left, right) => left.localeCompare(right)).forEach(key => {
      if (key !== 'id') {
        normalized[key] = value[key];
      }
    });

    try {
      return 'value:' + JSON.stringify(normalized);
    } catch {
      return null;
    }
  }

  /** Resolve an array entry key using its ID or deterministic legacy identity. */
  function getArrayKey(value, baseKeys) {
    const id = getId(value);
    const deterministicIdentity = getDeterministicIdentity(value);
    const legacyKey = deterministicIdentity ? 'legacy:' + deterministicIdentity : null;

    if (id) {
      const idKey = 'id:' + id;
      if (!baseKeys || baseKeys.has(idKey)) return idKey;
      // The base holds this entry without an ID (legacy), and this tab assigned one since; keep the legacy key so the entry isn't duplicated.
      if (legacyKey && baseKeys.has(legacyKey)) return legacyKey;
      return idKey;
    }

    return legacyKey;
  }

  /** Hash a string into a short, deterministic 64-bit-ish hex token. */
  function hashIdentity(text) {
    let first = 0x811c9dc5;
    let second = 0x9e3779b9;
    for (let index = 0; index < text.length; index++) {
      const code = text.charCodeAt(index);
      first = Math.imul(first ^ code, 0x01000193);
      second = Math.imul(second ^ code, 0x85ebca6b);
    }
    return (first >>> 0).toString(16).padStart(8, '0') + (second >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Give id-less array entries a deterministic ID derived from their content and
   * occurrence index. Every window that loads the same legacy data derives the
   * same IDs, so later merges can key entries by ID instead of by content.
   * Returns the serialized array when anything changed, otherwise null.
   */
  function assignLegacyIds(parsed) {
    if (!Array.isArray(parsed)) return null;

    const occurrences = new Map();
    let changed = false;
    const result = parsed.map(entry => {
      if (!isPlainObject(entry) || getId(entry)) return entry;
      const identity = getDeterministicIdentity(entry);
      if (!identity) return entry;

      const occurrence = occurrences.get(identity) || 0;
      occurrences.set(identity, occurrence + 1);
      changed = true;
      return { id: 'legacy-' + hashIdentity(identity + '#' + occurrence), ...entry };
    });

    return changed ? JSON.stringify(result) : null;
  }

  /** Index array entries by stable IDs or deterministic legacy identities. */
  function createArrayMap(values, baseKeys = null) {
    const map = new Map();
    const order = [];

    for (const value of values) {
      const key = getArrayKey(value, baseKeys);
      if (!key || map.has(key)) return null;
      map.set(key, value);
      order.push(key);
    }

    return { map, order };
  }

  /** Resolve a three-way merge entry into a set/omit action. */
  function resolveMergeEntry(baseHas, currentHas, candidateHas, baseValue, currentValue, candidateValue) {
    if (!candidateHas) {
      if (!baseHas && currentHas) return { present: true, value: clone(currentValue) };
      if (baseHas && currentHas && !deepEqual(currentValue, baseValue)) {
        return { present: true, value: clone(currentValue) };
      }
      return { present: false };
    }

    if (!baseHas) return { present: true, value: clone(candidateValue) };
    if (!currentHas) {
      if (!deepEqual(candidateValue, baseValue)) {
        return { present: true, value: clone(candidateValue) };
      }
      return { present: false };
    }

    return { present: true, value: mergeJsonValue(baseValue, currentValue, candidateValue) };
  }

  /** Three-way merge object properties while preserving independent edits. */
  function mergeObject(base, current, candidate) {
    const merged = {};
    const keys = new Set([
      ...Object.keys(base),
      ...Object.keys(current),
      ...Object.keys(candidate)
    ]);

    keys.forEach(key => {
      const baseHas = Object.hasOwn(base, key);
      const currentHas = Object.hasOwn(current, key);
      const candidateHas = Object.hasOwn(candidate, key);
      const baseValue = baseHas ? base[key] : missing;
      const currentValue = currentHas ? current[key] : missing;
      const candidateValue = candidateHas ? candidate[key] : missing;
      const resolved = resolveMergeEntry(
        baseHas,
        currentHas,
        candidateHas,
        baseValue,
        currentValue,
        candidateValue
      );

      if (resolved.present) merged[key] = resolved.value;
    });

    return merged;
  }

  /** Three-way merge arrays of identified or deterministically identifiable objects. */
  function mergeIdentifiedArray(base, current, candidate) {
    const baseArray = createArrayMap(base);
    if (!baseArray) return clone(candidate);

    const baseKeys = new Set(baseArray.map.keys());
    const currentArray = createArrayMap(current, baseKeys);
    const candidateArray = createArrayMap(candidate, baseKeys);
    if (!currentArray || !candidateArray) return clone(candidate);

    const allKeys = new Set([
      ...baseArray.map.keys(),
      ...currentArray.map.keys(),
      ...candidateArray.map.keys()
    ]);

    const result = mergeArrayEntries(allKeys, key => {
      const baseHas = baseArray.map.has(key);
      const currentHas = currentArray.map.has(key);
      const candidateHas = candidateArray.map.has(key);
      return resolveMergeEntry(
        baseHas,
        currentHas,
        candidateHas,
        baseHas ? baseArray.map.get(key) : missing,
        currentHas ? currentArray.map.get(key) : missing,
        candidateHas ? candidateArray.map.get(key) : missing
      );
    });

    return orderMergedKeys(result, [
      candidateArray.order,
      currentArray.order,
      baseArray.order,
      allKeys
    ]);
  }

  /** Resolve each key via resolveKey and collect the present values into a Map. */
  function mergeArrayEntries(allKeys, resolveKey) {
    const result = new Map();
    allKeys.forEach(key => {
      const resolved = resolveKey(key);
      if (resolved.present) result.set(key, resolved.value);
    });
    return result;
  }

  /** Return merged values in the first-seen order across orderLists. */
  function orderMergedKeys(result, orderLists) {
    const orderedKeys = [];
    orderLists.flatMap(list => [...list]).forEach(key => {
      if (!orderedKeys.includes(key) && result.has(key)) {
        orderedKeys.push(key);
      }
    });
    return orderedKeys.map(key => result.get(key));
  }

  /** Merge concurrent arrays that share no merge base, keying entries by ID. */
  function mergeConcurrentArrays(current, candidate) {
    const currentArray = createArrayMap(current);
    if (!currentArray) return clone(candidate);

    const candidateArray = createArrayMap(candidate);
    if (!candidateArray) return clone(candidate);

    // An empty candidate is a deletion, not an "unmentioned" write. Without a
    // base to compare against, the union rule below would keep every item the
    // other tab wrote, so the deletion could never be expressed and the
    // removed items would come back on the next write. Let it win outright.
    if (candidateArray.order.length === 0) {
      return clone(candidate);
    }

    const allKeys = new Set([
      ...currentArray.map.keys(),
      ...candidateArray.map.keys()
    ]);

    const result = mergeArrayEntries(allKeys, key => {
      const currentHas = currentArray.map.has(key);
      const candidateHas = candidateArray.map.has(key);
      return resolveMergeEntry(
        false,
        currentHas,
        candidateHas,
        missing,
        currentHas ? currentArray.map.get(key) : missing,
        candidateHas ? candidateArray.map.get(key) : missing
      );
    });

    return orderMergedKeys(result, [candidateArray.order, currentArray.order]);
  }

  /** Recursively merge JSON values with local conflict precedence. */
  function mergeJsonValue(base, current, candidate) {
    if (deepEqual(candidate, base)) return clone(current);
    if (deepEqual(current, base)) return clone(candidate);

    if (Array.isArray(base) && Array.isArray(current) && Array.isArray(candidate)) {
      return mergeIdentifiedArray(base, current, candidate);
    }

    if (isPlainObject(base) && isPlainObject(current) && isPlainObject(candidate)) {
      return mergeObject(base, current, candidate);
    }

    // An overlapping scalar edit is a genuine conflict. The write currently
    // being applied wins, while independent array/object changes are merged.
    return clone(candidate);
  }

  /** Merge serialized storage snapshots, falling back safely on invalid data. */
  function mergeStoredValue(baseRaw, currentRaw, candidateRaw) {
    let base = missing;
    if (baseRaw !== null && baseRaw !== missing) {
      base = parseJson(baseRaw);
    }

    const current = parseJson(currentRaw);
    const candidate = parseJson(candidateRaw);

    if (base === missing) {
      // The key was absent when this tab first read it, so no merge base was
      // captured. If storage now holds a concurrently written array, merge the
      // concurrent additions keyed by ID so same-shaped records do not collide
      // and same-ID edits do not duplicate. A still-absent current value is a
      // genuine first write and stores the candidate verbatim, as does any
      // non-array pair.
      if (Array.isArray(current) && Array.isArray(candidate)) {
        try {
          return JSON.stringify(mergeConcurrentArrays(current, candidate));
        } catch (error) {
          console.warn('Failed to merge concurrent storage update; using latest local value:', error);
          return candidateRaw;
        }
      }
      return candidateRaw;
    }

    // Another window removed the key. An unchanged snapshot must not
    // resurrect it; a changed one is a genuine new write.
    if (currentRaw === null && candidate !== missing && deepEqual(candidate, base)) {
      return removed;
    }

    if (current === missing || candidate === missing) {
      return candidateRaw;
    }

    if (!Array.isArray(base) || !Array.isArray(current) || !Array.isArray(candidate)) {
      return candidateRaw;
    }

    try {
      return JSON.stringify(mergeIdentifiedArray(base, current, candidate));
    } catch (error) {
      console.warn('Failed to merge concurrent storage update; using latest local value:', error);
      return candidateRaw;
    }
  }

  /**
   * Read a key whose value the page is about to load into its in-memory state,
   * and record it as the merge base. Only this explicit observation advances
   * the base: generic reads must not, or a stale in-memory list would later be
   * treated as having deleted items another window added since.
   */
  function observeItem(key) {
    let value = nativeGetItem(key);
    if (TARGET_KEYS.has(key)) {
      const withIds = assignLegacyIds(parseJson(value));
      if (withIds !== null) {
        // Persist the assigned IDs so other windows observe the same entries.
        try {
          nativeSetItem(key, withIds);
          value = withIds;
        } catch (error) {
          console.warn('Failed to persist legacy IDs; continuing without them:', error);
        }
      }
      lastLocalValues.set(key, value);
    }
    return value;
  }

  /** Wrap Storage#setItem and reconcile stale writes against current storage. */
  function wrappedSetItem(key, value) {
    if (!TARGET_KEYS.has(key)) {
      return nativeSetItem(key, value);
    }

    bumpLocalWriteGeneration(key);
    const candidateRaw = String(value);
    const currentRaw = nativeGetItem(key);
    const baseRaw = lastLocalValues.has(key) ? lastLocalValues.get(key) : currentRaw;
    const mergedRaw = mergeStoredValue(baseRaw, currentRaw, candidateRaw);
    // Skip the write so the key stays removed; the base is left unchanged.
    if (mergedRaw === removed) return undefined;
    const result = nativeSetItem(key, mergedRaw);

    // A successful write establishes the caller's snapshot as the new base.
    // This preserves later external changes while allowing subsequent local
    // writes from the same in-memory snapshot to reconcile against them.
    if (result !== false) { // NOSONAR - the storage bridge may return false while native Storage#setItem returns void.
      lastLocalValues.set(key, candidateRaw);
    }

    return result;
  }

  // The storage bridge exposes async persistence methods (setItemAsync /
  // removeItemAsync) that update localStorage without passing through the
  // wrapped sync setItem. Settings import (data-manager.js) uses them for
  // todos/notes/ai_conversations; without a reseed the merge base keeps the
  // pre-import snapshot and later deletes of imported items are resurrected
  // by the three-way merge (issue #904). Reseed from the value actually
  // persisted after the bridge settles: on success that is the imported
  // value; on a rejected write the bridge rolled the cache back, so the
  // base returns to the real stored state. A per-key write generation makes
  // the settlement skip the reseed whenever a newer local write has already
  // established a merge base of its own, so an overdue settlement can never
  // overwrite the base that a later synchronous write recorded.

  /** Advance the per-key local write generation and return the new value. */
  function bumpLocalWriteGeneration(key) {
    const generation = (localWriteGenerations.get(key) || 0) + 1;
    localWriteGenerations.set(key, generation);
    return generation;
  }

  /** Reseed the merge base from the currently persisted value. */
  function reseedBaseFromStorage(key) {
    lastLocalValues.set(key, nativeGetItem(key));
  }

  /** Settle an async bridge result, reseeding only while still the latest write. */
  function reseedAfterAsyncWrite(key, result, generation) {
    const reseedIfLatest = function () {
      if (localWriteGenerations.get(key) === generation) {
        reseedBaseFromStorage(key);
      }
    };
    return Promise.resolve(result).then(function (ok) {
      reseedIfLatest();
      return ok;
    }, function (error) {
      reseedIfLatest();
      throw error;
    });
  }

  /** Wrap Storage#setItemAsync so bridge writes refresh the merge base. */
  function wrappedSetItemAsync(key, value) {
    if (!TARGET_KEYS.has(key)) return nativeSetItemAsync(key, value);
    const generation = bumpLocalWriteGeneration(key);
    return reseedAfterAsyncWrite(key, nativeSetItemAsync(key, value), generation);
  }

  /** Wrap Storage#removeItemAsync so bridge removals refresh the merge base. */
  function wrappedRemoveItemAsync(key) {
    if (!TARGET_KEYS.has(key)) return nativeRemoveItemAsync(key);
    const generation = bumpLocalWriteGeneration(key);
    return reseedAfterAsyncWrite(key, nativeRemoveItemAsync(key), generation);
  }

  globalThis.observeStorageItem = observeItem;
  /* Checked at call time: the observer is installed above, but readers may run before it exists. */
  globalThis.readRawStoredItem = function (key) {
    return typeof globalThis.observeStorageItem === 'function'
      ? globalThis.observeStorageItem(key)
      : localStorage.getItem(key);
  };
  storage.setItem = wrappedSetItem;
  if (nativeSetItemAsync) storage.setItemAsync = wrappedSetItemAsync;
  if (nativeRemoveItemAsync) storage.removeItemAsync = wrappedRemoveItemAsync;
})();
