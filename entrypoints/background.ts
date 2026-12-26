import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';

// The background service worker is the extension's always-available (but
// short-lived, in MV3) event handler. Kinetik barely needs one:
// the content script and popup do the work.
// WXT maps this file to the manifest's `background.service_worker`.
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
      console.log('[Kinetik] installed');
    }
  });
});
