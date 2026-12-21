// src/core/version.js - Centralized version management

function readManifest(errorMessage) {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
      const manifest = chrome.runtime.getManifest();
      if (!manifest) {
        throw new Error('Manifest is unavailable');
      }
      return manifest;
    }
  } catch (error) {
    console.error(errorMessage, error);
  }

  return null;
}

function getCurrentVersion() {
  const manifest = readManifest('Failed to read extension version from manifest:');
  return manifest?.version || null;
}

function getDisplayVersion() {
  const manifest = readManifest('Failed to read extension display version from manifest:');
  if (typeof manifest?.version_name === 'string' && manifest.version_name.trim() !== '') {
    return manifest.version_name.trim();
  }
  return manifest?.version || null;
}

const CURRENT_VERSION = getCurrentVersion();
const CURRENT_VERSION_DISPLAY = getDisplayVersion();
const VERSION_DISPLAY_UNAVAILABLE_TEXT = 'extension only';

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CURRENT_VERSION, CURRENT_VERSION_DISPLAY, VERSION_DISPLAY_UNAVAILABLE_TEXT, getCurrentVersion, getDisplayVersion };
}

// Also expose to window for global access
if (typeof window !== 'undefined') {
  window.CURRENT_VERSION = CURRENT_VERSION;
  window.CURRENT_VERSION_DISPLAY = CURRENT_VERSION_DISPLAY;
  window.VERSION_DISPLAY_UNAVAILABLE_TEXT = VERSION_DISPLAY_UNAVAILABLE_TEXT;
}

function renderVersionDisplay() {
  const versionDisplay = document.getElementById('version-display');
  if (versionDisplay) {
    const displayVersion = CURRENT_VERSION_DISPLAY || CURRENT_VERSION;
    versionDisplay.textContent = displayVersion ? `v${displayVersion}` : VERSION_DISPLAY_UNAVAILABLE_TEXT;
  }
}

// This file loads dynamically after the storage bridge. By that point the DOM
// may already be ready, so support both document states.
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', renderVersionDisplay, { once: true });
  } else {
    renderVersionDisplay();
  }
}
