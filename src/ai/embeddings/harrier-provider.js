// src/ai/embeddings/harrier-provider.js - Harrier 270M INT8 provider adapter
// Issue #1186: 640-dim, last-token pooling + L2 normalize, instruction prefix
// on queries only, 512-token truncate.

(function () {
  'use strict';

  const HARRIER_MODEL_ID = 'onnx-community/harrier-oss-v1-270m-ONNX';
  const HARRIER_PROVIDER_ID = 'harrier-int8';
  const HARRIER_DIMS = 640;
  const HARRIER_MAX_TOKENS = 512;
  // Instruction prefix applied to search queries only, never to stored notes.
  const HARRIER_QUERY_INSTRUCTION = 'Instruct: retrieve relevant notes\nQuery: ';

  function formatHarrierQuery(text) {
    return HARRIER_QUERY_INSTRUCTION + (text || '');
  }

  function truncateTokenIds(tokenIds, maxTokens) {
    if (!Array.isArray(tokenIds)) return [];
    const max = Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : HARRIER_MAX_TOKENS;
    if (tokenIds.length <= max) return tokenIds.slice();
    return tokenIds.slice(0, max);
  }

  // pipelineFactory: async (docs, opts) => Promise<number[][]>, one vector
  // per input, for injection in tests. Production wiring is done by
  // embedding-service.js once the Transformers pipeline is loaded.
  function createHarrierProvider(pipelineFactory) {
    const runPipeline = typeof pipelineFactory === 'function' ? pipelineFactory : null;

    function embed(texts) {
      if (!runPipeline) {
        return Promise.reject(new Error('Harrier pipeline not loaded'));
      }
      const list = Array.isArray(texts) ? texts : [texts];
      const docs = list.map(function (t) { return t || ''; });
      return runPipeline(docs, { isQuery: false });
    }

    function embedQuery(text) {
      if (!runPipeline) {
        return Promise.reject(new Error('Harrier pipeline not loaded'));
      }
      return runPipeline([formatHarrierQuery(text)], { isQuery: true }).then(function (vectors) {
        return Array.isArray(vectors) ? vectors[0] || [] : [];
      });
    }

    return {
      id: HARRIER_PROVIDER_ID,
      label: 'Harrier 270M INT8',
      modelId: HARRIER_MODEL_ID,
      dims: HARRIER_DIMS,
      maxTokens: HARRIER_MAX_TOKENS,
      embed,
      embedQuery
    };
  }

  // NOTE: no file-scope self-registration. An eager stub would shadow the
  // live implementation later (registry rejects duplicates), leaving
  // getActiveEmbeddingProvider().embed* rejecting forever. Registration
  // happens in the embedding service once the real pipeline finishes loading.

  const api = {
    HARRIER_MODEL_ID,
    HARRIER_PROVIDER_ID,
    HARRIER_DIMS,
    HARRIER_MAX_TOKENS,
    formatHarrierQuery,
    truncateTokenIds,
    createHarrierProvider
  };

  if (typeof window !== 'undefined') {
    window.HarrierProvider = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
