// src/core/grid-layout.js - Pure placement logic for the unified sized-tile grid.
// Issue #1852: no DOM access so the rules stay testable in jsdom without UI.
// Tiles are `{ id, x, y, w, h }` on a fixed 12-column grid; sizes are integers 1..6.

(function () {
  'use strict';

  const COLUMNS = 12;
  const MIN_SIZE = 1;
  const MAX_SIZE = 6;
  // Widget tiles switch to their compact layout below these box sizes (px).
  const COMPACT_MIN_WIDTH = 200;
  const COMPACT_MIN_HEIGHT = 120;

  function isCompactBox(width, height) {
    return width < COMPACT_MIN_WIDTH || height < COMPACT_MIN_HEIGHT;
  }

  function clampSize(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return MIN_SIZE;
    return Math.min(MAX_SIZE, Math.max(MIN_SIZE, n));
  }

  function toNonNegativeInt(value) {
    const n = Math.floor(Number(value));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function normalizeTile(tile) {
    const w = clampSize(tile.w);
    const h = clampSize(tile.h);
    const x = Math.min(toNonNegativeInt(tile.x), COLUMNS - w);
    const y = toNonNegativeInt(tile.y);
    return { id: tile.id, x, y, w, h };
  }

  function collides(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }

  function hasOverlaps(tiles) {
    for (let i = 0; i < tiles.length; i++) {
      for (let j = i + 1; j < tiles.length; j++) {
        if (collides(tiles[i], tiles[j])) return true;
      }
    }
    return false;
  }

  // The incoming tile keeps its requested position (clamped to the grid).
  // Existing tiles that overlap it, or that overlap a tile already pushed,
  // are moved straight down until they clear. Tiles are settled top-to-bottom
  // so each push only ever moves a tile downward, which guarantees termination.
  // Returns a new array in the input order; the input is not mutated.
  function placeTile(tiles, incoming) {
    const placed = normalizeTile(incoming);
    const replaceIndex = tiles.findIndex((tile) => tile.id === placed.id);
    const others = tiles
      .map((tile, index) => ({ index, tile: normalizeTile(tile) }))
      .filter(({ index }) => index !== replaceIndex)
      .sort((a, b) => a.tile.y - b.tile.y || a.tile.x - b.tile.x || a.index - b.index);

    const settledByIndex = new Array(tiles.length);
    const settledList = [placed];

    for (const { index, tile } of others) {
      let current = tile;
      let blockers = settledList.filter((s) => collides(current, s));
      while (blockers.length > 0) {
        current = { ...current, y: Math.max(...blockers.map((s) => s.y + s.h)) };
        blockers = settledList.filter((s) => collides(current, s));
      }
      settledByIndex[index] = current;
      settledList.push(current);
    }

    const result = tiles.map((_, index) => (index === replaceIndex ? placed : settledByIndex[index]));
    if (replaceIndex === -1) result.push(placed);
    return result;
  }

  window.GridLayout = {
    COLUMNS,
    MIN_SIZE,
    MAX_SIZE,
    isCompactBox,
    clampSize,
    normalizeTile,
    collides,
    hasOverlaps,
    placeTile
  };
})();
