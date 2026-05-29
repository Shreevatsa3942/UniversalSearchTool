/**
 * App — Main controller for Universal Search.
 *
 * Builds the entire UI inside #app, wires up:
 *  • Debounced search (300ms)
 *  • Tab switching (Code / Services)
 *  • Filter bar (languages, repos)
 *  • Keyboard shortcuts
 *  • Search history
 *  • Status bar with Zoekt health polling
 */
import { SearchHistory } from './history.js';
import { ApiClient, ApiError } from './api.js';
import {
  renderCodeResults,
  renderServiceResults,
  renderLoading,
  renderEmpty,
  renderError,
  renderHistory,
  escapeHtml,
} from './renderer.js';

/* ================================================================
   Bootstrap
   ================================================================ */
document.addEventListener('DOMContentLoaded', () => {
  const app = new UniversalSearchApp();
  app.init();
});

class UniversalSearchApp {
  constructor() {
    this.history = new SearchHistory();
    this.api = new ApiClient(); // default localhost:3001
    this.debounceTimer = null;
    this.debounceMs = 300;

    // State
    this.activeTab = 'code';
    this.codeResults = [];
    this.serviceResults = [];
    this.lastQuery = '';
    this.lastDuration = 0;
    this.selectedIndex = -1;
    this.activeFilters = { lang: null, repos: null };
    this.isHealthy = false;

    // DOM refs (set in _buildUI)
    this.els = {};
  }

  /* ---- Lifecycle ---- */

  init() {
    this._buildUI();
    this._attachListeners();
    this._checkHealth();
    this._startHealthPoll();
    // Show initial empty state
    renderEmpty(this.els.resultsInner, '');
  }

  /* ================================================================
     UI Construction
     ================================================================ */

  _buildUI() {
    const root = document.getElementById('app');

    root.innerHTML = `
      <!-- Search Container -->
      <div class="search-container">

        <!-- Header -->
        <div class="search-header">
          <h1>Universal Search</h1>
          <p class="subtitle">Search code, APIs, and services across your organization</p>
          <span class="shortcut-hint">Press <kbd class="kbd">/</kbd> to focus</span>
        </div>

        <!-- Search Input -->
        <div class="search-input-wrapper" id="search-wrapper">
          <svg class="search-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="8.5" cy="8.5" r="5.5"/>
            <line x1="13" y1="13" x2="18" y2="18"/>
          </svg>
          <input
            class="search-input"
            id="search-input"
            type="text"
            placeholder="Search code, APIs, services…"
            autocomplete="off"
            spellcheck="false"
          />
          <div class="search-input-actions">
            <div class="loading-spinner" id="loading-spinner"></div>
            <button class="clear-btn" id="clear-btn" aria-label="Clear search">&times;</button>
          </div>
        </div>

        <!-- Filter Bar -->
        <div class="filter-bar" id="filter-bar"></div>

        <!-- Results Panel -->
        <div class="results-container" id="results-container">
          <!-- Tab Bar -->
          <div class="tab-bar" id="tab-bar">
            <button class="tab active" data-tab="code" id="tab-code">
              Code <span class="tab-count" id="count-code">0</span>
            </button>
            <button class="tab" data-tab="services" id="tab-services">
              Services <span class="tab-count" id="count-services">0</span>
            </button>
          </div>
          <!-- Results inner -->
          <div id="results-inner"></div>
        </div>

        <!-- History dropdown (below input, above results) -->
        <div id="history-container"></div>
      </div>

      <!-- Status Bar -->
      <div class="status-bar" id="status-bar">
        <span class="status-item" id="status-results"></span>
        <span class="status-item">
          <span class="status-dot" id="status-dot"></span>
          <span id="status-zoekt">Zoekt</span>
        </span>
      </div>
    `;

    // Cache DOM refs
    this.els = {
      searchInput: root.querySelector('#search-input'),
      clearBtn: root.querySelector('#clear-btn'),
      spinner: root.querySelector('#loading-spinner'),
      filterBar: root.querySelector('#filter-bar'),
      tabBar: root.querySelector('#tab-bar'),
      tabCode: root.querySelector('#tab-code'),
      tabServices: root.querySelector('#tab-services'),
      countCode: root.querySelector('#count-code'),
      countServices: root.querySelector('#count-services'),
      resultsContainer: root.querySelector('#results-container'),
      resultsInner: root.querySelector('#results-inner'),
      historyContainer: root.querySelector('#history-container'),
      statusResults: root.querySelector('#status-results'),
      statusDot: root.querySelector('#status-dot'),
      statusZoekt: root.querySelector('#status-zoekt'),
    };
  }

  /* ================================================================
     Event Listeners
     ================================================================ */

  _attachListeners() {
    const { searchInput, clearBtn } = this.els;

    // Input → debounced search
    searchInput.addEventListener('input', () => this._onInput());

    // Clear button
    clearBtn.addEventListener('click', () => this._clearSearch());

    // Focus / blur → show/hide history
    searchInput.addEventListener('focus', () => this._onFocus());
    searchInput.addEventListener('blur', () => {
      // Delay so click events on history items fire first
      setTimeout(() => this._hideHistory(), 200);
    });

    // Tab clicks
    this.els.tabCode.addEventListener('click', () => this._switchTab('code'));
    this.els.tabServices.addEventListener('click', () => this._switchTab('services'));

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => this._onKeyDown(e));
  }

  /* ================================================================
     Input Handling
     ================================================================ */

  _onInput() {
    const query = this.els.searchInput.value;

    // Toggle clear button visibility
    this.els.clearBtn.classList.toggle('visible', query.length > 0);

    // Hide history when typing
    this._hideHistory();

    if (query.trim().length === 0) {
      this._clearResults();
      return;
    }

    // Debounce
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this._executeSearch(query), this.debounceMs);
  }

  /* ================================================================
     Search Execution
     ================================================================ */

  async _executeSearch(query, retryCount = 0) {
    this.lastQuery = query;
    this._showLoading();

    const options = {};
    if (this.activeFilters.lang) options.lang = this.activeFilters.lang;
    if (this.activeFilters.repos) options.repos = this.activeFilters.repos;

    const start = performance.now();

    try {
      const data = await this.api.search(query, options);
      const duration = Math.round(performance.now() - start);
      this.lastDuration = duration;

      this.codeResults = data.code?.results ?? [];
      this.serviceResults = data.services?.results ?? [];

      const totalCount = this.codeResults.length + this.serviceResults.length;

      // Update history
      this.history.add(query, totalCount);

      // Update counts
      this._updateCounts();

      // Show tab bar if we have results
      this.els.tabBar.classList.toggle('visible', totalCount > 0);

      // Build filter chips
      this._buildFilters();

      // Render active tab
      this._renderActiveTab();

      // Status bar
      this.els.statusResults.textContent =
        `${totalCount} result${totalCount !== 1 ? 's' : ''} in ${duration}ms`;
    } catch (err) {
      if (err instanceof ApiError && err.cancelled) return; // user typed again

      this._hideLoading();

      // Auto-retry once on network failure
      if (retryCount === 0 && !(err instanceof ApiError && err.status > 0)) {
        return this._executeSearch(query, 1);
      }

      renderError(this.els.resultsInner, err, () => this._executeSearch(query));
      this.els.tabBar.classList.remove('visible');
    }
  }

  /* ================================================================
     Rendering Helpers
     ================================================================ */

  _renderActiveTab() {
    this._hideLoading();

    if (this.activeTab === 'code') {
      if (this.codeResults.length > 0) {
        renderCodeResults(this.codeResults, this.els.resultsInner, this.lastQuery);
      } else {
        renderEmpty(this.els.resultsInner, this.lastQuery);
      }
    } else {
      if (this.serviceResults.length > 0) {
        renderServiceResults(this.serviceResults, this.els.resultsInner);
      } else {
        renderEmpty(this.els.resultsInner, this.lastQuery);
      }
    }

    this.selectedIndex = -1;
  }

  _updateCounts() {
    this.els.countCode.textContent = String(this.codeResults.length);
    this.els.countServices.textContent = String(this.serviceResults.length);
  }

  _showLoading() {
    this.els.spinner.classList.add('visible');
    renderLoading(this.els.resultsInner);
    this.els.tabBar.classList.add('visible');
  }

  _hideLoading() {
    this.els.spinner.classList.remove('visible');
  }

  _clearSearch() {
    this.els.searchInput.value = '';
    this.els.clearBtn.classList.remove('visible');
    this._clearResults();
    this.els.searchInput.focus();
  }

  _clearResults() {
    clearTimeout(this.debounceTimer);
    this.codeResults = [];
    this.serviceResults = [];
    this.lastQuery = '';
    this._updateCounts();
    this.els.tabBar.classList.remove('visible');
    this.els.filterBar.classList.remove('visible');
    this.els.statusResults.textContent = '';
    this._hideLoading();
    renderEmpty(this.els.resultsInner, '');
  }

  /* ================================================================
     Tab Switching
     ================================================================ */

  _switchTab(tab) {
    this.activeTab = tab;

    this.els.tabCode.classList.toggle('active', tab === 'code');
    this.els.tabServices.classList.toggle('active', tab === 'services');

    this._renderActiveTab();
  }

  /* ================================================================
     Filter Bar
     ================================================================ */

  _buildFilters() {
    const langs = new Set();
    const repos = new Set();

    for (const r of this.codeResults) {
      const lang = r.language || r.Language;
      const repo = r.repo || r.Repository;
      if (lang) langs.add(lang);
      if (repo) repos.add(repo);
    }

    if (langs.size === 0 && repos.size === 0) {
      this.els.filterBar.classList.remove('visible');
      return;
    }

    let chips = '';

    for (const lang of langs) {
      const active = this.activeFilters.lang === lang ? ' active' : '';
      chips += `<button class="filter-chip${active}" data-filter-type="lang" data-filter-value="${escapeHtml(lang)}">${escapeHtml(lang)}</button>`;
    }

    for (const repo of repos) {
      const short = repo.split('/').pop() || repo;
      const active = this.activeFilters.repos === repo ? ' active' : '';
      chips += `<button class="filter-chip${active}" data-filter-type="repos" data-filter-value="${escapeHtml(repo)}">${escapeHtml(short)}</button>`;
    }

    this.els.filterBar.innerHTML = chips;
    this.els.filterBar.classList.add('visible');

    // Attach handlers
    this.els.filterBar.querySelectorAll('.filter-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const type = chip.dataset.filterType;
        const value = chip.dataset.filterValue;

        // Toggle
        if (this.activeFilters[type] === value) {
          this.activeFilters[type] = null;
        } else {
          this.activeFilters[type] = value;
        }

        this._executeSearch(this.lastQuery);
      });
    });
  }

  /* ================================================================
     Search History
     ================================================================ */

  _onFocus() {
    const query = this.els.searchInput.value.trim();
    if (query.length === 0) {
      this._showHistory();
    }
  }

  _showHistory() {
    const entries = this.history.getAll();
    renderHistory(
      entries,
      this.els.historyContainer,
      (q) => {
        this.els.searchInput.value = q;
        this.els.clearBtn.classList.add('visible');
        this._hideHistory();
        this._executeSearch(q);
      },
      () => {
        this.history.clear();
        this._hideHistory();
      },
    );
  }

  _hideHistory() {
    this.els.historyContainer.innerHTML = '';
  }

  /* ================================================================
     Keyboard Shortcuts
     ================================================================ */

  _onKeyDown(e) {
    const input = this.els.searchInput;
    const isInputFocused = document.activeElement === input;

    // "/" → focus input (when not already focused and not in another input)
    if (e.key === '/' && !isInputFocused && !_isEditable(document.activeElement)) {
      e.preventDefault();
      input.focus();
      return;
    }

    // Escape
    if (e.key === 'Escape') {
      if (isInputFocused) {
        if (input.value.length > 0) {
          this._clearSearch();
        } else {
          input.blur();
          this._hideHistory();
        }
      }
      return;
    }

    // Tab → switch tabs (only when search input focused and we have results)
    if (e.key === 'Tab' && isInputFocused && this.els.tabBar.classList.contains('visible')) {
      e.preventDefault();
      this._switchTab(this.activeTab === 'code' ? 'services' : 'code');
      return;
    }

    // Arrow navigation within results
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const cards = this.els.resultsInner.querySelectorAll('.code-result, .service-result');
      if (cards.length === 0) return;
      e.preventDefault();

      // Remove previous selection
      if (this.selectedIndex >= 0 && this.selectedIndex < cards.length) {
        cards[this.selectedIndex].style.outline = '';
      }

      if (e.key === 'ArrowDown') {
        this.selectedIndex = (this.selectedIndex + 1) % cards.length;
      } else {
        this.selectedIndex = (this.selectedIndex - 1 + cards.length) % cards.length;
      }

      const card = cards[this.selectedIndex];
      card.style.outline = '2px solid var(--accent-primary)';
      card.style.outlineOffset = '-2px';
      card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }

    // Enter → open selected result
    if (e.key === 'Enter' && this.selectedIndex >= 0) {
      const cards = this.els.resultsInner.querySelectorAll('.code-result, .service-result');
      if (this.selectedIndex < cards.length) {
        const card = cards[this.selectedIndex];
        // Code result → open repo link
        const link = card.querySelector('a[target="_blank"]');
        if (link) {
          window.open(link.href, '_blank', 'noopener');
        }
      }
    }
  }

  /* ================================================================
     Health Check
     ================================================================ */

  async _checkHealth() {
    try {
      const data = await this.api.healthCheck();
      this.isHealthy = !!(data && (data.ok || data.status === 'ok' || data.healthy));
    } catch {
      this.isHealthy = false;
    }

    const dot = this.els.statusDot;
    dot.classList.toggle('online', this.isHealthy);
    dot.classList.toggle('offline', !this.isHealthy);
    this.els.statusZoekt.textContent = this.isHealthy ? 'Zoekt connected' : 'Zoekt offline';
  }

  _startHealthPoll() {
    setInterval(() => this._checkHealth(), 30_000);
  }
}

/* ---- Utility ---- */

function _isEditable(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}
