import { injectScript } from './inject-script.js';

const EMBEDDING_CORE_SCRIPTS = [
  'src/ai/embeddings/embedding-scripts.js',
  'src/ai/embeddings/embedding-registry.js',
  'src/ai/embeddings/harrier-provider.js',
  'src/ai/embeddings/notes-vector-cache.js',
  'src/ai/embeddings/embedding-service.js',
  'src/ai/embeddings/hybrid-ranker.js',
  'src/ai/embeddings/notes-semantic-search.js'
];

const APP_SEMANTIC_SCRIPT = 'src/ai/embeddings/app-semantic-search.js';

// Injects `before`, the embedding chain (embedding-scripts.js must come first),
// then `after`, preserving order. Pass withAppSearch: false to omit app-semantic-search.
export function loadEmbeddingScripts({ before = [], after = [], withAppSearch = true } = {}) {
  const chain = withAppSearch
    ? [...EMBEDDING_CORE_SCRIPTS, APP_SEMANTIC_SCRIPT]
    : EMBEDDING_CORE_SCRIPTS;
  [...before, ...chain, ...after].forEach((src) => injectScript(src));
}

export function grantModelHosts() {
  try {
    (window.MODEL_ORIGINS || []).forEach(function (origin) {
      chrome.permissions._granted[origin] = true;
    });
  } catch { /* ignore */ }
}

// Mock EmbeddingService whose ensureModel() counts calls. `overrides` replaces or adds members.
export function installCountingService(overrides = {}) {
  const state = { calls: 0 };
  window.EmbeddingService = {
    getStatus: function () { return { status: 'idle', progress: 0, error: '', modelId: 'test-model' }; },
    isReady: function () { return false; },
    ensureModel: function () {
      state.calls += 1;
      return Promise.resolve({ id: 'harrier-int8' });
    },
    cancelLoad: function () {},
    ...overrides
  };
  return state;
}
