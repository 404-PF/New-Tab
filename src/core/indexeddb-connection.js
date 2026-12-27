// src/core/indexeddb-connection.js - Shared IndexedDB opener with reconnect hooks.
// Callers own their cached handle and clear it from onConnectionLost, which
// fires when the browser closes the connection or requests a version change.

(function () {
  'use strict';

  // options: { dbName, version, onUpgrade(event), onConnectionLost(database), errorMessage }
  function openIndexedDBConnection(options) {
    const opts = options || {};
    return new Promise(function (resolve, reject) {
      const request = indexedDB.open(opts.dbName, opts.version);
      request.onupgradeneeded = function (e) {
        if (typeof opts.onUpgrade === 'function') opts.onUpgrade(e);
      };
      request.onsuccess = function (e) {
        const database = e.target.result;
        const notifyLost = function () {
          if (typeof opts.onConnectionLost === 'function') opts.onConnectionLost(database);
        };
        try {
          database.onclose = notifyLost;
          database.onversionchange = function () {
            try { database.close(); } catch { /* ignore */ }
            notifyLost();
          };
        } catch { /* ignore */ }
        resolve(database);
      };
      request.onerror = function (e) {
        reject(e.target.error || new Error(opts.errorMessage || ('Failed to open ' + opts.dbName)));
      };
    });
  }

  window.openIndexedDBConnection = openIndexedDBConnection;
})();
