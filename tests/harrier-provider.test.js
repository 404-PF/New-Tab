import { describe, it, expect, beforeAll } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/ai/embeddings/harrier-provider.js');
});

describe('HarrierProvider constants', () => {
  it('exposes the expected model shape', () => {
    expect(window.HarrierProvider.HARRIER_MODEL_ID).toBe('onnx-community/harrier-oss-v1-270m-ONNX');
    expect(window.HarrierProvider.HARRIER_DIMS).toBe(640);
    expect(window.HarrierProvider.HARRIER_MAX_TOKENS).toBe(512);
  });

  it('prefixes queries', () => {
    const query = window.HarrierProvider.formatHarrierQuery('buy milk');
    expect(query).toContain('buy milk');
    expect(query.length).toBeGreaterThan('buy milk'.length);
  });
});

describe('HarrierProvider token truncation', () => {
  it('truncates token ids to the limit', () => {
    expect(window.HarrierProvider.truncateTokenIds([1, 2, 3], 2)).toEqual([1, 2]);
    expect(window.HarrierProvider.truncateTokenIds([1, 2], 512)).toEqual([1, 2]);
    expect(window.HarrierProvider.truncateTokenIds('nope', 8)).toEqual([]);
  });
});

describe('HarrierProvider provider factory', () => {
  it('creates a provider that prefixes query text', async () => {
    const seen = [];
    const factory = function (docs, opts) {
      seen.push({ docs: docs.slice(), opts });
      return Promise.resolve(docs.map(function () { return [1, 0]; }));
    };
    const provider = window.HarrierProvider.createHarrierProvider(factory);
    expect(provider.id).toBe('harrier-int8');
    expect(provider.dims).toBe(640);
    await provider.embed(['hello']);
    expect(seen[0].docs).toEqual(['hello']);
    const q = await provider.embedQuery('hello');
    expect(q).toEqual([1, 0]);
    expect(seen[1].docs[0]).toBe(window.HarrierProvider.formatHarrierQuery('hello'));
  });

  it('rejects without a loaded pipeline', async () => {
    const provider = window.HarrierProvider.createHarrierProvider(null);
    await expect(provider.embed(['x'])).rejects.toThrow('not loaded');
    await expect(provider.embedQuery('x')).rejects.toThrow('not loaded');
  });
});
