import { describe, it, expect, beforeAll } from 'vitest';
import { injectScript } from './helpers/inject-script.js';

beforeAll(() => {
  injectScript('src/core/grid-layout.js');
});

const GL = () => window.GridLayout;

const byId = (tiles) => Object.fromEntries(tiles.map((t) => [t.id, t]));

describe('GridLayout (issue #1852)', () => {
  it('fixes the grid at 12 columns with sizes 1..6', () => {
    expect(GL().COLUMNS).toBe(12);
    expect(GL().MIN_SIZE).toBe(1);
    expect(GL().MAX_SIZE).toBe(6);
  });

  it('clamps sizes to integers in 1..6', () => {
    expect(GL().clampSize(0)).toBe(1);
    expect(GL().clampSize(-3)).toBe(1);
    expect(GL().clampSize(9)).toBe(6);
    expect(GL().clampSize(2.6)).toBe(3);
    expect(GL().clampSize(NaN)).toBe(1);
  });

  it('keeps tiles inside the 12-column grid when placing at the right edge', () => {
    const tile = GL().normalizeTile({ id: 'a', x: 11, y: 0, w: 4, h: 1 });
    expect(tile.w).toBe(4);
    expect(tile.x).toBe(8);
    expect(tile.y).toBe(0);
  });

  it('normalizes out-of-range sizes and right-edge x when placed through placeTile', () => {
    const [tile] = GL().placeTile([], { id: 'a', x: 11, y: 0, w: 9, h: 0 });
    expect(tile).toMatchObject({ id: 'a', x: 6, y: 0, w: 6, h: 1 });

    const [minTile] = GL().placeTile([], { id: 'b', x: 11, y: 0, w: 0, h: 1 });
    expect(minTile).toMatchObject({ id: 'b', x: 11, y: 0, w: 1, h: 1 });
  });

  it('gives each duplicate-id input tile its own placement without overlaps', () => {
    const tiles = [
      { id: 'dup', x: 0, y: 0, w: 2, h: 1 },
      { id: 'dup', x: 0, y: 0, w: 2, h: 1 }
    ];
    const result = GL().placeTile(tiles, { id: 'new', x: 0, y: 0, w: 2, h: 1 });
    expect(result).toHaveLength(3);
    expect(GL().hasOverlaps(result)).toBe(false);
  });

  it('detects collisions only for true rectangle overlap', () => {
    const a = { id: 'a', x: 0, y: 0, w: 2, h: 2 };
    expect(GL().collides(a, { id: 'b', x: 1, y: 1, w: 2, h: 2 })).toBe(true);
    expect(GL().collides(a, { id: 'c', x: 2, y: 0, w: 2, h: 2 })).toBe(false);
    expect(GL().collides(a, { id: 'd', x: 0, y: 2, w: 2, h: 2 })).toBe(false);
  });

  it('pushes an overlapping tile down out of the way', () => {
    const tiles = [{ id: 'old', x: 0, y: 0, w: 3, h: 2 }];
    const placed = GL().placeTile(tiles, { id: 'new', x: 0, y: 0, w: 3, h: 1 });
    expect(placed.map((tile) => tile.id)).toEqual(['old', 'new']);
    const result = byId(placed);
    expect(result.new).toMatchObject({ x: 0, y: 0 });
    expect(result.old.y).toBe(1);
    expect(GL().hasOverlaps(Object.values(result))).toBe(false);
  });

  it('cascades pushes through a chain of stacked tiles', () => {
    const tiles = [
      { id: 'a', x: 0, y: 0, w: 4, h: 2 },
      { id: 'b', x: 0, y: 2, w: 4, h: 2 },
      { id: 'c', x: 0, y: 4, w: 4, h: 2 }
    ];
    const result = byId(GL().placeTile(tiles, { id: 'new', x: 0, y: 0, w: 4, h: 2 }));
    expect(result.new.y).toBe(0);
    expect(result.a.y).toBe(2);
    expect(result.b.y).toBe(4);
    expect(result.c.y).toBe(6);
    expect(GL().hasOverlaps(Object.values(result))).toBe(false);
  });

  it('leaves non-overlapping tiles and tiles above the placement untouched', () => {
    const tiles = [
      { id: 'above', x: 0, y: 0, w: 6, h: 1 },
      { id: 'beside', x: 6, y: 2, w: 6, h: 2 }
    ];
    const result = byId(GL().placeTile(tiles, { id: 'new', x: 0, y: 2, w: 6, h: 2 }));
    expect(result.above).toMatchObject({ y: 0 });
    expect(result.beside).toMatchObject({ x: 6, y: 2 });
    expect(result.new).toMatchObject({ x: 0, y: 2 });
  });

  it('does not mutate the input tiles', () => {
    const tiles = [{ id: 'old', x: 0, y: 0, w: 2, h: 2 }];
    GL().placeTile(tiles, { id: 'new', x: 0, y: 0, w: 2, h: 2 });
    expect(tiles[0]).toEqual({ id: 'old', x: 0, y: 0, w: 2, h: 2 });
  });

  it('switches to the compact layout when a box is narrower or shorter than the thresholds (issue #1856)', () => {
    expect(GL().isCompactBox(199, 300)).toBe(true);
    expect(GL().isCompactBox(300, 119)).toBe(true);
    expect(GL().isCompactBox(200, 120)).toBe(false);
  });
});
