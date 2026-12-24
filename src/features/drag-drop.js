// src/features/drag-drop.js - Drag and drop functionality for app grid

(function() {
  'use strict';

  // Drag state (using closure instead of global)
  const dragState = {
    sourceId: null,
    sourceElement: null,
    sourceOrderIndex: -1,
    placeholder: null,
    placeholderIndex: -1,
    dropIndex: -1,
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
    return Array.from(grid.querySelectorAll('.app-icon')).filter(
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
    const all = Array.from(grid.querySelectorAll('.app-icon')).filter(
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
    if (!isFinite(gridWidth) || gridWidth <= 0) {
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
      trackWidth
    };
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

  // Calculate the drop index based on mouse position
  function calculateDropIndex(e) {
    const grid = getAppGrid();
    const layout = dragState.cachedLayout || getGridLayout();
    if (!grid || !layout) return -1;
    
    const icons = getDraggableIcons();
    if (icons.length === 0) return 0;
    
    // Get the first icon to calculate row height
    const firstIcon = icons[0];
    const columnPitch = layout.trackWidth + layout.columnGap;
    if (!isFinite(columnPitch) || columnPitch <= 0) return -1;

    // Get grid bounding rect
    const gridRect = grid.getBoundingClientRect();
    if (!gridRect || gridRect.width <= 0) return -1;

    // Validate event coordinates
    if (!isFinite(e.clientX) || !isFinite(e.clientY)) return -1;

    // Calculate position relative to grid content. scrollLeft accounts for
    // the grid scrolling horizontally on narrow windows.
    const relativeX = e.clientX - gridRect.left - layout.paddingLeft + grid.scrollLeft;
    const firstIconEl = grid.querySelector('.app-icon');
    const firstIconOffsetTop = firstIconEl && Number.isFinite(firstIconEl.offsetTop)
      ? firstIconEl.offsetTop
      : 30;
    const relativeY = e.clientY - gridRect.top - firstIconOffsetTop;
    
    // Calculate row and column against the grid's real column count
    const col = Math.min(layout.columns - 1, Math.max(0, Math.floor(relativeX / columnPitch)));
    const row = Math.max(0, Math.floor(relativeY / (firstIcon.offsetHeight + layout.rowGap)));
    
    // The grid cell counts folder tiles, but `icons` is app-only. Convert the
    // cell to an app index by counting app tiles that occupy earlier cells.
    // The dragged source is absolutely positioned and the placeholder is a
    // virtual slot for it, so neither takes a cell in this count.
    const cell = row * layout.columns + col;
    const iconSet = new Set(icons);
    const flow = Array.from(grid.children).filter(
      el => !el.classList.contains('dragging') && !el.classList.contains('drag-placeholder')
    );
    let index = 0;
    for (let i = 0; i < Math.min(cell, flow.length); i++) {
      if (iconSet.has(flow[i])) index++;
    }
    
    // Allow index to reach icons.length so we can drop after the last icon
    // Clamp index to [0, icons.length]
    if (index < 0) index = 0;
    if (index > icons.length) index = icons.length;
    
    return index;
  }

  function getOrderIndexFromPlaceholderIndex(placeholderIndex) {
    if (placeholderIndex < 0) return -1;
    if (dragState.sourceOrderIndex < 0) return placeholderIndex;

    return placeholderIndex >= dragState.sourceOrderIndex
      ? placeholderIndex + 1
      : placeholderIndex;
  }

  // Create placeholder element
  function createPlaceholder(sourceElement) {
    const placeholder = document.createElement('div');
    placeholder.className = 'drag-placeholder';
    const computed = window.getComputedStyle(sourceElement);
    const width = sourceElement.offsetWidth || parseFloat(computed.width) || 40;
    const height = sourceElement.offsetHeight || parseFloat(computed.height) || 40;
    placeholder.style.width = width + 'px';
    placeholder.style.height = height + 'px';
    return placeholder;
  }

  // Insert placeholder at the calculated position
  function insertPlaceholder(index, sourceElement = dragState.sourceElement) {
    const grid = getAppGrid();
    const icons = getDraggableIcons();
    const addAppBtn = document.getElementById('new-app');
    
    // Remove existing placeholder
    removePlaceholder();
    
    // Create new placeholder if needed
    if (!dragState.placeholder) {
      if (!sourceElement) return;
      dragState.placeholder = createPlaceholder(sourceElement);
    }
    
    // Ensure we never place placeholder after the add app button
    // Clamp index to valid range (0 through icons.length inclusive)
    let insertIndex = index;
    if (insertIndex < 0) insertIndex = 0;
    if (insertIndex > icons.length) insertIndex = icons.length;
    
    // Insert at the appropriate position
    if (icons.length === 0) {
      // No icons yet, insert before add app button
      if (addAppBtn) {
        grid.insertBefore(dragState.placeholder, addAppBtn);
      } else {
        grid.appendChild(dragState.placeholder);
      }
    } else if (insertIndex === 0) {
      grid.insertBefore(dragState.placeholder, icons[0]);
    } else if (insertIndex === icons.length) {
      // Place after the last icon (before add-app button if present)
      if (addAppBtn) {
        grid.insertBefore(dragState.placeholder, addAppBtn);
      } else {
        grid.appendChild(dragState.placeholder);
      }
    } else {
      // Find the icon at the target index
      const targetIcon = icons[insertIndex];
      grid.insertBefore(dragState.placeholder, targetIcon);
    }
    
    // Animate other icons to dodge
    animateDodging(insertIndex);
    
    dragState.placeholderIndex = insertIndex;
    dragState.dropIndex = getOrderIndexFromPlaceholderIndex(insertIndex);
  }

  // Animate icons to dodge around the placeholder
  function animateDodging(placeholderIndex) {
    const icons = getDraggableIcons();
    
    icons.forEach((icon, idx) => {
      // Skip the source element - don't change its opacity
      if (icon.id === dragState.sourceId) {
        return;
      }
      
      icon.style.opacity = '1';
    });
  }

  // Remove placeholder
  function removePlaceholder() {
    if (dragState.placeholder && dragState.placeholder.parentNode) {
      dragState.placeholder.parentNode.removeChild(dragState.placeholder);
    }
    dragState.placeholderIndex = -1;
    dragState.dropIndex = -1;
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
    dragState.sourceOrderIndex = -1;
    dragState.placeholder = null;
    dragState.placeholderIndex = -1;
    dragState.dropIndex = -1;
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
    const target = e.target.closest('.app-icon');

    // Helper to ignore the "new/app" button for dragstart only
    const isControl = target && (target.id === 'new-app' || target.id === 'add-app');

    if (type === 'dragstart') {
      if (!target || isControl) return;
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
    dragState.sourceId = target.id;
    dragState.sourceElement = target;

    // Cache icon list and layout at drag start to avoid per-frame DOM queries
    cacheDraggableIcons();
    dragState.sourceOrderIndex = dragState.cachedIconsWithSource.indexOf(target);
    dragState.placeholderIndex = dragState.sourceOrderIndex;
    dragState.dropIndex = getOrderIndexFromPlaceholderIndex(dragState.placeholderIndex);

    // Cache layout measurements at drag start to avoid repeated reflows
    dragState.cachedLayout = getGridLayout();
    document.body.classList.add('glass-drag-active');
    window.addEventListener('resize', handleLayoutResize);

    // Use requestAnimationFrame so the browser captures the drag image
    // before we replace the source slot with a placeholder.
    requestAnimationFrame(() => {
      insertPlaceholder(dragState.placeholderIndex, target);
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
    const newIndex = calculateDropIndex(e);

    // If layout isn't ready, remove placeholder and allow default handling.
    if (newIndex < 0) {
      removePlaceholder();
      return;
    }

    e.preventDefault();
    if (newIndex !== dragState.placeholderIndex) {
      insertPlaceholder(newIndex);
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
    if (calculateDropIndex(e) < 0) {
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

      // Update placeholder position based on target
      const icons = getDraggableIcons();
      const targetIndex = icons.indexOf(target);
      if (targetIndex !== -1 && targetIndex !== dragState.placeholderIndex) {
        insertPlaceholder(targetIndex);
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
      dragState.dropIndex = -1;
      return;
    }

    // Compute where we want to move the source; prefer the placeholder index
    let toIdx = dragState.dropIndex;

    if (toIdx === -1 && target) {
      // fallback when we dropped directly on another icon
      const order = window.AppGridState.getOrder();
      if (order) toIdx = order.indexOf(target.id);
    } else if (toIdx !== -1) {
      // The placeholder index is measured against the app icons only (folder
      // icons are excluded from the drag math), while reorder() indexes into
      // the full appOrder.  Translate across the two coordinate spaces so
      // folder slots before the drop point don't shift the app into the
      // wrong slot (issue #599).
      toIdx = window.AppGridState.appIndexToOrderIndex(toIdx);
    }

    // Reorder via the shared state helper and refresh
    if (!window.AppGridState.reorder(sourceId, toIdx)) {
      return;
    }
    if (typeof window.syncAppGridOrder === 'function') {
      window.syncAppGridOrder();
    }

    playLandingAnimation(sourceId);

    // Clear placeholder & state (dragend will also run, but be safe)
    removePlaceholder();
    dragState.dropIndex = -1;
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
