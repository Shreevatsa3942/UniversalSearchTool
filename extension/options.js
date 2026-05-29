/**
 * Options Script for Universal Search Tool.
 *
 * Saves and loads API endpoints configuration inside chrome.storage.
 */

document.addEventListener('DOMContentLoaded', async () => {
  const apiUrlInput = document.getElementById('api-url');
  const saveBtn = document.getElementById('save-btn');
  const statusMsg = document.getElementById('status-msg');

  // Load saved settings
  try {
    const data = await chrome.storage.local.get('api_url');
    apiUrlInput.value = data.api_url || 'http://localhost:3001';
  } catch (err) {
    console.error('Failed to load options:', err);
  }

  // Save settings handler
  saveBtn.addEventListener('click', async () => {
    let url = apiUrlInput.value.trim();

    // Basic URL validation
    if (!url) {
      showStatus('Please enter a server URL.', 'error');
      return;
    }

    if (!/^https?:\/\//i.test(url)) {
      url = 'http://' + url;
    }

    try {
      // Test if URL is valid by creating a URL object
      new URL(url);
    } catch {
      showStatus('Invalid URL format. Please check and try again.', 'error');
      return;
    }

    // Save to storage
    try {
      await chrome.storage.local.set({ api_url: url });
      apiUrlInput.value = url; // display normalized URL
      showStatus('Settings saved successfully!', 'success');
    } catch (err) {
      showStatus('Failed to save settings: ' + err.message, 'error');
    }
  });

  function showStatus(msg, type) {
    statusMsg.textContent = msg;
    statusMsg.className = `status-msg ${type}`;
    
    // Auto-hide after 3 seconds
    setTimeout(() => {
      statusMsg.style.display = 'none';
    }, 3000);
  }
});
