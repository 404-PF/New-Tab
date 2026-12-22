// src/core/confirm-dialog.js - Shared lifecycle for the .ai-confirm-* import dialogs

(function () {
  'use strict';

  // Cleanup for the most recent open of each dialog. Closes via ModalHelper skip
  // hideDialog, so the next open runs this to drop the old listeners.
  const openCleanups = new WeakMap();

  // Wires merge/replace/cancel/overlay/Escape and returns hideDialog. onMerge and
  // onReplace run before the dialog closes. Omit replaceBtnId for a confirm-only
  // dialog (mergeBtnId is then the confirm button). focusFirst and handleEscape
  // default to true; pass false to leave focus and Escape to the page.
  function openConfirmDialog({
    dialogId,
    mergeBtnId,
    replaceBtnId,
    onMerge,
    onReplace,
    focusFirst = true,
    handleEscape = true
  }) {
    const dialog = document.getElementById(dialogId);
    if (!dialog) return null;
    openCleanups.get(dialog)?.();

    const overlay = dialog.querySelector('.ai-confirm-overlay');
    const cancelBtn = dialog.querySelector('.ai-confirm-cancel');
    const mergeBtn = document.getElementById(mergeBtnId);
    const replaceBtn = replaceBtnId ? document.getElementById(replaceBtnId) : null;

    dialog.classList.add('ai-confirm-open');

    if (focusFirst) {
      requestAnimationFrame(() => {
        const firstBtn = dialog.querySelector('button');
        if (firstBtn) firstBtn.focus();
      });
    }

    const cleanup = () => {
      mergeBtn?.removeEventListener('click', handleMerge);
      replaceBtn?.removeEventListener('click', handleReplace);
      cancelBtn?.removeEventListener('click', handleCancel);
      overlay?.removeEventListener('click', handleCancel);
      if (handleEscape) dialog.removeEventListener('keydown', handleKeydown);
    };

    const hideDialog = () => {
      dialog.classList.remove('ai-confirm-open');
      cleanup();
      if (openCleanups.get(dialog) === cleanup) openCleanups.delete(dialog);
    };

    const handleCancel = () => {
      hideDialog();
    };

    const handleKeydown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
      }
    };

    const handleMerge = () => {
      onMerge();
      hideDialog();
    };

    const handleReplace = () => {
      onReplace();
      hideDialog();
    };

    mergeBtn?.addEventListener('click', handleMerge);
    replaceBtn?.addEventListener('click', handleReplace);
    cancelBtn?.addEventListener('click', handleCancel);
    overlay?.addEventListener('click', handleCancel);
    if (handleEscape) dialog.addEventListener('keydown', handleKeydown);
    openCleanups.set(dialog, cleanup);

    return hideDialog;
  }

  window.openConfirmDialog = openConfirmDialog;
})();
