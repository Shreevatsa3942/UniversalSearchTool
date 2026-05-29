# Universal Search Tool — Chrome Web Store Listing

This document serves as the single source of truth for the Chrome Web Store listing parameters, metadata, and permissions justifications for the Universal Search Tool extension.

## Store Metadata

| Parameter | Value |
|-----------|-------|
| **Extension Name** | Universal Search Tool |
| **Subtitle** | Spotlight-style instant code and services finder |
| **Category** | Developer Tools |
| **Description** | A blazing-fast Spotlight/Raycast-inspired unified search overlay. Instant search across code, APIs, and service registries directly from any page via a keyboard hotkey (Cmd+Shift+K). Connects to a self-hosted Zoekt trigram search index and fuzzy-matches service dashboards, pipelines, log platforms, and monitoring tools. |

---

## Permissions Justifications

Every permission requested by the extension is listed below with a clear justification to pass Web Store review:

### `storage`
* **Purpose**: Used to store user settings, specifically the custom self-hosted Backend API Server URL (e.g. `http://localhost:3001` or your private organization VPS endpoint).
* **Justification**: Storing this configuration locally is essential so users do not have to re-enter their backend URL every time they reload their browser or trigger search.

### `activeTab`
* **Purpose**: Temporarily grants host access to the active webpage when the spotlight overlay is triggered by the user via the command hotkey or popup link.
* **Justification**: This temporary access allows the extension to dynamically inject the Shadow DOM container for the search modal on the user's active tab. It adheres to the Principle of Least Privilege.

---

## Privacy & Data Disclosures

The Universal Search Tool prioritizes user data security. 

* **Data Collected**: The extension does **NOT** collect, transmit, or store any personal data, web browsing history, or keystrokes on third-party servers.
* **Storage Location**: The Backend API URL is saved locally inside the browser's sandbox using `chrome.storage.local`.
* **Search Queries**: Search queries are transmitted directly to the private API endpoint configured by the user. They are not monitored or stored by the extension developer.

---

## Release History

### v1.0.0 (May 2026)
* Initial MVP release.
* Added `manifest_version: 3` compatibility.
* Integrated global shortcut `Cmd+Shift+K` / `Ctrl+Shift+K` for instant Spotlight search.
* Isolated Spotlight DOM inside a scoped Shadow DOM to avoid host style bleeding.
* Created a popup fallback view for internal pages.
* Created options page to customize the self-hosted Backend API URL.
