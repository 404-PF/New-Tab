import { beforeAll, describe, expect, it, vi } from 'vitest';
import { injectScript } from './helpers/inject-script.js';
import { withWindowOverride } from './helpers/window-override.js';

describe('tile size picker (#1855)', () => {
  const openContextMenu = (element) => {
    element.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      pageX: 32,
      pageY: 32
    }));
  };

  let grid;
  let tile;

  beforeAll(() => {
    injectScript('src/core/dom-ready.js');
    document.getElementById('app-context-menu')?.remove();

    grid = document.createElement('div');
    grid.id = 'app-grid';
    document.body.appendChild(grid);

    tile = document.createElement('a');
    tile.id = 'custom-9';
    tile.className = 'app-icon custom-app';
    grid.appendChild(tile);

    injectScript('src/features/context-menu.js');
  });

  it('applies the picked size to the right-clicked tile', () => {
    const setGridTileSize = vi.fn();

    withWindowOverride('setGridTileSize', setGridTileSize, () => {
      openContextMenu(tile);
      expect(document.getElementById('tile-size-picker').style.display).toBe('block');

      document.querySelector('.context-menu-size-cell[data-w="3"][data-h="2"]').click();

      expect(setGridTileSize).toHaveBeenCalledExactlyOnceWith('custom-9', 3, 2);
      expect(document.getElementById('app-context-menu').style.display).toBe('none');
    });
  });

  it('hides the size picker when right-clicking empty grid space', () => {
    openContextMenu(grid);

    expect(document.getElementById('tile-size-picker').style.display).toBe('none');
  });
});
