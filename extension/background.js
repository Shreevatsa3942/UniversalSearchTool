/**
 * Background Service Worker for Universal Search Tool.
 *
 * Listens for the global Command+Shift+K (Mac) / Ctrl+Shift+K (Windows/Linux)
 * hotkey and relays a message to the active tab's content script to toggle the
 * Spotlight search overlay.
 */

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-spotlight') {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return;

      // Send toggle message to the active tab.
      await chrome.tabs.sendMessage(tab.id, { action: 'toggle-spotlight' });
    } catch (err) {
      // Content script might not be loaded on this page (e.g., chrome://, file://, webstore)
      console.warn('[background] Could not toggle spotlight:', err.message);
    }
  }
});

// Set default settings on installation.
chrome.runtime.onInstalled.addListener(async () => {
  const settings = await chrome.storage.local.get('api_url');
  if (!settings.api_url) {
    await chrome.storage.local.set({ api_url: 'http://localhost:3001' });
    console.log('[background] Initialised API URL to http://localhost:3001');
  }
});
