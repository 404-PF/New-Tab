// src/ui/add-app.js - Add app modal bootstrap

function bootstrapAddAppModal() {
  if (window.initAddAppModal) {
    window.initAddAppModal();
  }
}

window.onDomReady(bootstrapAddAppModal);
