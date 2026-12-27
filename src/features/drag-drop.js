// src/features/drag-drop.js - Drag and drop functionality for app grid

(function() {
  'use strict';

  // Drag state (using closure instead of global)
  const dragState = {
    sourceId: null,
    sourceElement: null,
    // Size of the dragged tile in grid cells, { w, h }
    sourceTile: null,
    placeholder: null,
    // Target cell under the pointer, { col, row }
    dropCell: null,
    // Cached layout measured at drag start to avoid repeated reflows
    cachedLayout: null,
    // Cached draggable icon lists measured at drag start to avoid per-frame DOM queries
    cachedIcons: null,
    cachedIconsWithSource: null
  };

  // Get container element
  function getAppGrid() {
    return document.getElementById('app-grid');
  }

  // Get all draggable app icons (excluding add-app button and folder icons).
  // When a drag session is active the result is served from a snapshot taken
  // at `dragstart`, avoiding a full DOM query on every `dragover` frame.
  function getDraggableIcons(options = {}) {
    const { includeSource = false } = options;

    // Return cached lists when a drag session is active
    if (dragState.sourceId) {
      return includeSource
        ? (dragState.cachedIconsWithSource || [])
        : (dragState.cachedIcons || []);
    }

    // Outside of a drag session, query the DOM directly
    const grid = getAppGrid();
    if (!grid) return [];
    return Array.from(grid.querySelectorAll('.app-icon, .grid-widget')).filter(
      icon =>
        icon.id !== 'new-app' &&
        icon.id !== 'add-app' &&
        !icon.classList.contains('folder-icon')
    );
  }

  // Snapshot the current draggable icon list into dragState.cachedIcons /
  // dragState.cachedIconsWithSource.  Called once at dragstart.
  function cacheDraggableIcons() {
    const grid = getAppGrid();
    if (!grid) {
      dragState.cachedIcons = [];
      dragState.cachedIconsWithSource = [];
      return;
    }
    const all = Array.from(grid.querySelectorAll('.app-icon, .grid-widget')).filter(
      icon =>
        icon.id !== 'new-app' &&
        icon.id !== 'add-app' &&
        !icon.classList.contains('folder-icon')
    );
    dragState.cachedIconsWithSource = all;
    dragState.cachedIcons = all.filter(icon => icon.id !== dragState.sourceId);
  }

  // Invalidate the cached icon list (e.g. after renderAllApps rebuilds the
  // grid during an active drag).  Re-captures immediately so subsequent
  // dragover frames see the fresh list.
  function invalidateIconCache() {
    if (!dragState.sourceId) return;
    cacheDraggableIcons();
  }

  // Get the grid's layout info for calculating positions
  function getGridLayout() {
    const grid = getAppGrid();
    if (!grid) return null;
    
    const style = window.getComputedStyle(grid);
    // column-gap is 'normal' (0) on the app grid; only row-gap is explicit.
    const columnGap = parseFloat(style.columnGap) || 0;
    const rowGap = parseFloat(style.rowGap) || 50;
    const paddingLeft = parseInt(style.paddingLeft) || 70;
    const paddingRight = parseInt(style.paddingRight) || 70;
    
    const rawWidth = grid.offsetWidth;
    const gridWidth = rawWidth - paddingLeft - paddingRight;

    // If the grid hasn't been laid out (hidden, display:none, or zero width),
    // abort layout calculations so callers can handle it gracefully.
    if (!Number.isFinite(gridWidth) || gridWidth <= 0) {
      return null;
    }

    // Resolved track sizes, one entry per column. Falls back to a single
    // column when the browser reports no tracks (e.g. non-layout environments).
    const tracks = style.gridTemplateColumns.split(/\s+/).map(parseFloat).filter(Number.isFinite);
    const columns = tracks.length || 1;
    const trackWidth = tracks[0] || gridWidth;

    return {
      columnGap,
      rowGap,
      paddingLeft,
      paddingRight,
      columns,
      trackWidth,
      rowPitch: measureRowPitch(grid, rowGap)
    };
  }

  // Rows auto-size and a tile stretches across its whole span, so a tile of
  // height h measures h rows plus (h - 1) gaps. Prefers a one-row tile, whose
  // height is exactly one row track.
  function measureRowPitch(grid, rowGap) {
    const icons = Array.from(grid.querySelectorAll('.app-icon, .grid-widget')).filter(
      el => !el.classList.contains('dragging') && el.offsetHeight > 0
    );
    const icon = icons.find(el => (el.style.gridRow || '').endsWith('span 1')) || icons[0];
    if (!icon) return 0;
    const span = Number(/span (\d+)/.exec(icon.style.gridRow || '')?.[1]) || 1;
    return (icon.offsetHeight + rowGap) / span;
  }

  // Update the cached layout while a drag session is active
  function updateCachedLayout() {
    dragState.cachedLayout = getGridLayout();
  }

  // On resize while dragging, refresh cached layout
  function handleLayoutResize() {
    if (!dragState.sourceId) return;
    updateCachedLayout();
  }

  // Row zero is the top of the highest grid item. Apps can be pushed below a
  // widget that now sits in row zero, so the first .app-icon is not a reliable origin.
  function getRowZeroTop(grid) {
    const tops = Array.from(grid.querySelectorAll('.app-icon, .grid-widget'))
      .filter(el => !el.classList.contains('dragging') && el.offsetHeight > 0)
      .map(el => el.offsetTop);
    return tops.length ? Math.min(...tops) : 30;
  }

  // Maps the pointer to the grid cell the dragged tile's top-left would take.
  // The column is clamped so the tile stays inside the 12-column grid.
  function calculateDropCell(e) {
    const grid = getAppGrid();
    const layout = dragState.cachedLayout || getGridLayout();
    if (!grid || !layout || !dragState.sourceTile) return null;

    const columnPitch = layout.trackWidth + layout.columnGap;
    if (!Number.isFinite(columnPitch) || columnPitch <= 0) return null;

    const gridRect = grid.getBoundingClientRect();
    if (!gridRect || gridRect.width <= 0) return null;
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return null;

    // scrollLeft accounts for the grid scrolling horizontally on narrow windows.
    const relativeX = e.clientX - gridRect.left - layout.paddingLeft + grid.scrollLeft;
    const relativeY = e.clientY - gridRect.top - getRowZeroTop(grid);

    const rowPitch = layout.rowPitch;
    if (!Number.isFinite(rowPitch) || rowPitch <= 0) return null;
    const maxCol = Math.max(0, layout.columns - dragState.sourceTile.w);
    const col = Math.min(maxCol, Math.max(0, Math.floor(relativeX / columnPitch)));
    const row = Math.max(0, Math.floor(relativeY / rowPitch));
    return { col, row };
  }

  // Looks up a tile's cell and size in the saved grid layout.
  function getTileRect(id) {
    if (!window.AppGridStorage || typeof window.AppGridStorage.loadGridLayout !== 'function') return null;
    return window.AppGridStorage.loadGridLayout().find(tile => tile.id === id) || null;
  }

  // Create placeholder element
  function createPlaceholder() {
    const placeholder = document.createElement('div');
    placeholder.className = 'drag-placeholder';
    return placeholder;
  }

  // Shows the placeholder over the target cell, spanning the dragged tile's size.
  function showPlaceholder(cell) {
    const grid = getAppGrid();
    if (!grid || !dragState.sourceTile) return;

    if (!dragState.placeholder) {
      dragState.placeholder = createPlaceholder();
    }
    const placeholder = dragState.placeholder;
    placeholder.style.gridColumn = `${cell.col + 1} / span ${dragState.sourceTile.w}`;
    placeholder.style.gridRow = `${cell.row + 1} / span ${dragState.sourceTile.h}`;
    if (placeholder.parentNode !== grid) {
      grid.appendChild(placeholder);
    }
    dragState.dropCell = cell;
  }

  // Remove placeholder
  function removePlaceholder() {
    if (dragState.placeholder && dragState.placeholder.parentNode) {
      dragState.placeholder.parentNode.removeChild(dragState.placeholder);
    }
    dragState.dropCell = null;
  }

  function cleanupDragSession() {
    const sourceElement = dragState.sourceElement;
    document.body.classList.remove('glass-drag-active');
    if (sourceElement) {
      sourceElement.classList.remove('dragging');
    }

    getDraggableIcons().forEach(icon => {
      icon.classList.remove('drag-over');
    });

    const grid = getAppGrid();
    if (grid) {
      grid.querySelectorAll('.drag-over-folder, .drag-over-folder-rejected').forEach(icon => {
        icon.classList.remove('drag-over-folder', 'drag-over-folder-rejected');
      });
    }

    removePlaceholder();
    document.removeEventListener('dragover', handleGlobalDragOver);
    window.removeEventListener('blur', handleDragAbort);
    window.removeEventListener('pagehide', handleDragAbort);
    document.removeEventListener('visibilitychange', handleDragAbort);
    window.removeEventListener('resize', handleLayoutResize);

    dragState.sourceId = null;
    dragState.sourceElement = null;
    dragState.sourceTile = null;
    dragState.placeholder = null;
    dragState.dropCell = null;
    dragState.cachedLayout = null;
    dragState.cachedIcons = null;
    dragState.cachedIconsWithSource = null;
  }

  function handleDragAbort(e) {
    if (!dragState.sourceId) return;

    if (e && e.type === 'visibilitychange' && document.visibilityState !== 'hidden') {
      return;
    }

    cleanupDragSession();
  }

  // Handle drag events using event delegation.  We want drop events
  // even when the pointer isn't over another icon, so `handleDrop` may be
  // invoked with `target===null`.
  function handleDragEvent(e) {
    const type = e.type;
    const target = e.target.closest('.app-icon, .grid-widget');

    // Helper to ignore the "new/app" button for dragstart only
    const isControl = target && (target.id === 'new-app' || target.id === 'add-app');

    if (type === 'dragstart') {
      if (!target || isControl) return;
      if (target.hasAttribute('data-grid-grip') && !e.target.closest('.grid-widget-grip')) return;
      handleDragStart(e, target);
      return;
    }

    if (type === 'dragend') {
      // even if target is null, we need to clean up state
      handleDragEnd(e, target);
      return;
    }

    // For the remaining events we allow target to be null
    switch (type) {
      case 'dragover':
        handleDragOver(e, target);
        break;
      case 'dragleave':
        handleDragLeave(e, target);
        break;
      case 'drop':
        handleDrop(e, target);
        break;
    }
  }

  // Drag start handler
  function handleDragStart(e, target) {
    // A resize grip that was pressed owns this gesture, not a move.
    if (resizeState) {
      e.preventDefault();
      return;
    }

    dragState.sourceId = target.id;
    dragState.sourceElement = target;

    // Cache icon list and layout at drag start to avoid per-frame DOM queries
    cacheDraggableIcons();
    const tile = getTileRect(target.id) || { col: 0, row: 0, w: 1, h: 1 };
    dragState.sourceTile = { w: tile.w, h: tile.h };
    dragState.dropCell = { col: tile.col, row: tile.row };

    // Cache layout measurements at drag start to avoid repeated reflows
    dragState.cachedLayout = getGridLayout();
    document.body.classList.add('glass-drag-active');
    window.addEventListener('resize', handleLayoutResize);

    // Use requestAnimationFrame so the browser captures the drag image
    // before we replace the source slot with a placeholder.
    requestAnimationFrame(() => {
      if (dragState.sourceId) showPlaceholder(dragState.dropCell);
      target.classList.add('dragging');
    });
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', target.id);
    
    // Set drag image at the position where the user clicked inside the element
    const rect = target.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;
    e.dataTransfer.setDragImage(target, offsetX, offsetY);
    
    // Add global drag over listener for calculating drop position
    document.addEventListener('dragover', handleGlobalDragOver);
    window.addEventListener('blur', handleDragAbort);
    window.addEventListener('pagehide', handleDragAbort);
    document.addEventListener('visibilitychange', handleDragAbort);
  }

  // Handle global drag over for placeholder positioning
  function handleGlobalDragOver(e) {
    // Skip placeholder math when hovering a folder icon (handled by handleDragOver)
    if (e.target.closest && e.target.closest('.app-icon.folder-icon')) return;
    const cell = calculateDropCell(e);

    // If layout isn't ready, remove placeholder and allow default handling.
    if (!cell) {
      removePlaceholder();
      return;
    }

    e.preventDefault();
    const current = dragState.dropCell;
    if (current?.col !== cell.col || current?.row !== cell.row) {
      showPlaceholder(cell);
    }
  }

  // Drag end handler
  function handleDragEnd(e, target) {
    cleanupDragSession();
  }

  // Any app tile can be organized into a folder, including hideable
  // built-ins (issue #1010). Settings stays out because it is the
  // guaranteed restore path for hidden apps, and folder icons stay out
  // because folders cannot nest.
  function isFolderableDragSource(sourceEl) {
    if (!sourceEl || !sourceEl.classList.contains('app-icon')) return false;
    if (sourceEl.classList.contains('folder-icon')) return false;
    if (sourceEl.classList.contains('custom-app')) return true;
    if (sourceEl.classList.contains('default-app')) {
      return typeof window.AppGridState?.canHideDefaultApp === 'function' &&
        window.AppGridState.canHideDefaultApp(sourceEl.id);
    }
    return false;
  }

  // Drag over handler (fires when cursor is over an icon).  It is
  // possible for `target` to be null if the user is hovering empty grid
  // space; the global dragover listener already handles placeholder
  // positioning in that case.
  function handleDragOver(e, target) {
    // Guard against unstable/hidden layouts - skip placeholder math
    if (!calculateDropCell(e)) {
      removePlaceholder();
      return;
    }

    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';

    if (target) {
      // If hovering over a folder icon, show folder highlight feedback
      if (target.classList.contains('folder-icon')) {
        if (isFolderableDragSource(dragState.sourceElement)) {
          target.classList.add('drag-over-folder');
        } else {
          target.classList.add('drag-over-folder-rejected');
        }
        removePlaceholder();
        return;
      }
      target.classList.remove('drag-over-folder', 'drag-over-folder-rejected');

      // Only add class if not dragging the same element
      if (target.id !== dragState.sourceId) {
        target.classList.add('drag-over');
      }
    }
  }

  // Drag leave handler
  function handleDragLeave(e, target) {
    if (target) {
      target.classList.remove('drag-over');
      target.classList.remove('drag-over-folder');
      target.classList.remove('drag-over-folder-rejected');
    }
  }

  // Adds the dragged app to the folder under the drop target when allowed.
  function handleFolderDrop(target, sourceId) {
    target.classList.remove('drag-over-folder', 'drag-over-folder-rejected');
    if (!isFolderableDragSource(dragState.sourceElement)) return;
    const folderId = target.id;
    if (window.AppFolders && window.AppGridState.getFolders().some(f => f.id === folderId)) {
      const moved = window.AppGridState.moveAppToFolder(folderId, sourceId);
      // Only patch the grid when the move persisted; otherwise the visible
      // grid would disagree with the folders that storage still holds.
      if (moved && typeof window.removeAppIcon === 'function') {
        cleanupDragSession();
        window.removeAppIcon(sourceId);
        if (typeof window.AppFolders.refreshFolderUI === 'function') {
          window.AppFolders.refreshFolderUI(folderId);
        }
      }
    }
  }

  // Bounce landing animation on the moved icon. The `animationend`
  // listener is the primary cleanup. The setTimeout fallback covers edge
  // cases where `animationend` never fires (e.g. the element is removed
  // from the DOM mid-animation, or a browser quirk swallows the event).
  // The timer handle is tracked so `animationend` can cancel it; without
  // this both paths run and a stale timer accumulates per drop during
  // heavy drag sessions.
  function playLandingAnimation(sourceId) {
    requestAnimationFrame(() => {
      const movedEl = document.getElementById(sourceId);
      if (!movedEl) return;
      movedEl.classList.add('drag-drop-landed');
      let cleanupTimer = null;
      const cleanup = () => {
        movedEl.removeEventListener('animationend', onAnimationEnd);
        if (cleanupTimer !== null) {
          clearTimeout(cleanupTimer);
          cleanupTimer = null;
        }
        movedEl.classList.remove('drag-drop-landed');
      };
      const onAnimationEnd = cleanup;
      movedEl.addEventListener('animationend', onAnimationEnd, { once: true });
      cleanupTimer = setTimeout(cleanup, 500);
    });
  }

  // Drop handler
  function handleDrop(e, target) {
    e.preventDefault();
    e.stopPropagation();

    if (target) {
      target.classList.remove('drag-over');
    }

    const sourceId = dragState.sourceId;
    if (!sourceId) return;

    // If dropped on a folder icon, add the app to the folder
    if (target && target.classList.contains('folder-icon')) {
      handleFolderDrop(target, sourceId);
      removePlaceholder();
      return;
    }

    // Capture the target cell before removePlaceholder clears it
    const cell = dragState.dropCell;
    removePlaceholder();

    if (cell && window.setGridTileRect?.(sourceId, cell)) {
      playLandingAnimation(sourceId);
    }
  }

  // Resize grip: pressing the bottom-right handle of a tile starts a resize.
  // The new size is previewed on the tile and committed on mouseup, where
  // setGridTileRect pushes any tiles it now overlaps.
  const MAX_TILE_CELLS = 6;
  let resizeState = null;
  let suppressResizeClick = false;

  function clampCells(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function isPositive(value) {
    return Number.isFinite(value) && value > 0;
  }

  function handleResizeStart(e) {
    if (e.button !== 0) return;
    const handle = e.target.closest('.app-resize-handle');
    const tileEl = handle?.closest('.app-icon, .grid-widget');
    const grid = getAppGrid();
    const layout = getGridLayout();
    const tile = tileEl ? getTileRect(tileEl.id) : null;
    if (!tileEl || !grid || !layout || !tile || !isPositive(layout.rowPitch)) return;

    // Stop the anchor from starting a native drag or navigating on press.
    e.preventDefault();
    e.stopPropagation();

    resizeState = {
      id: tile.id,
      el: tileEl,
      tile,
      layout,
      startX: e.clientX,
      startY: e.clientY,
      rowUnit: layout.rowPitch,
      w: tile.w,
      h: tile.h
    };
    document.addEventListener('mousemove', handleResizeMove);
    document.addEventListener('mouseup', handleResizeEnd);
    window.addEventListener('blur', handleResizeAbort);
    window.addEventListener('pagehide', handleResizeAbort);
    document.addEventListener('visibilitychange', handleResizeAbort);
  }

  function removeResizeListeners() {
    document.removeEventListener('mousemove', handleResizeMove);
    document.removeEventListener('mouseup', handleResizeEnd);
    window.removeEventListener('blur', handleResizeAbort);
    window.removeEventListener('pagehide', handleResizeAbort);
    document.removeEventListener('visibilitychange', handleResizeAbort);
  }

  function handleResizeMove(e) {
    if (!resizeState) return;
    const { layout, tile, el, rowUnit, startX, startY } = resizeState;
    const colUnit = layout.trackWidth + layout.columnGap;
    if (!isPositive(colUnit) || !isPositive(rowUnit)) return;

    // Snap by pointer travel from the press point: the tile edge moves with the
    // pointer, so the grip's offset inside the centered tile doesn't matter.
    const maxW = Math.min(MAX_TILE_CELLS, layout.columns - tile.col);
    const w = clampCells(Math.round(tile.w + (e.clientX - startX) / colUnit), 1, maxW);
    const h = clampCells(Math.round(tile.h + (e.clientY - startY) / rowUnit), 1, MAX_TILE_CELLS);
    if (w === resizeState.w && h === resizeState.h) return;

    resizeState.w = w;
    resizeState.h = h;
    el.style.gridColumn = `${tile.col + 1} / span ${w}`;
    el.style.gridRow = `${tile.row + 1} / span ${h}`;
  }

  function handleResizeEnd() {
    removeResizeListeners();
    const state = resizeState;
    resizeState = null;
    if (!state) return;

    // The click that follows mouseup must not open the app.
    suppressResizeClick = true;
    setTimeout(() => { suppressResizeClick = false; }, 0);

    if (state.w !== state.tile.w || state.h !== state.tile.h) {
      if (typeof window.setGridTileSize === 'function') window.setGridTileSize(state.id, state.w, state.h);
    } else if (typeof window.applyGridPlacement === 'function') {
      window.applyGridPlacement();
    }
  }

  // Drops an in-progress resize without saving, so a lost mouseup can't leave
  // resizeState set and block later drags.
  function handleResizeAbort(e) {
    if (!resizeState) return;
    if (e?.type === 'visibilitychange' && document.visibilityState !== 'hidden') return;
    removeResizeListeners();
    resizeState = null;
    if (typeof window.applyGridPlacement === 'function') window.applyGridPlacement();
  }

  const RESIZE_KEY_STEPS = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
  };

  // Shift+Arrow on a focused tile grows or shrinks it by one cell.
  function handleResizeKeydown(e) {
    const step = e.shiftKey ? RESIZE_KEY_STEPS[e.key] : null;
    if (!step) return;
    const tileEl = e.target.closest ? e.target.closest('.app-icon, .grid-widget') : null;
    const tile = tileEl ? getTileRect(tileEl.id) : null;
    const layout = tile ? getGridLayout() : null;
    if (!tile || !layout || typeof window.setGridTileSize !== 'function') return;

    e.preventDefault();
    const maxW = Math.min(MAX_TILE_CELLS, layout.columns - tile.col);
    const w = clampCells(tile.w + step[0], 1, maxW);
    const h = clampCells(tile.h + step[1], 1, MAX_TILE_CELLS);
    if (w !== tile.w || h !== tile.h) window.setGridTileSize(tile.id, w, h);
  }

  // Clicks that end a resize, or start on the grip, must not open the app.
  function handleGridClick(e) {
    if (!suppressResizeClick && !e.target.closest('.app-resize-handle')) return;
    e.preventDefault();
    e.stopPropagation();
  }

  // Attach event listeners to the container (event delegation)
  function attachDnDEvents() {
    const grid = getAppGrid();
    if (!grid) {
      console.warn('App grid not found');
      return;
    }
    
    // Use event delegation - attach single listener to container
    const events = ['dragstart', 'dragend', 'dragover', 'dragleave', 'drop'];
    
    events.forEach(eventType => {
      grid.addEventListener(eventType, handleDragEvent, false);
    });
    grid.addEventListener('mousedown', handleResizeStart, false);
    grid.addEventListener('keydown', handleResizeKeydown, false);
    grid.addEventListener('click', handleGridClick, true);
  }


  // Initialize drag and drop
  function init() {
    attachDnDEvents();
  }

  // Auto-initialize when DOM is ready
  window.onDomReady(init);

  // Export for external use if needed
  window.DnD = {
    refresh: attachDnDEvents,
    invalidateIconCache: invalidateIconCache
  };

})();
