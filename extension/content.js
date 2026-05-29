/**
 * Content Script for Universal Search Tool.
 *
 * Injects a scope-isolated Spotlight UI into any page via Shadow DOM.
 * Listens for hotkeys (Cmd+Shift+K or Ctrl+Shift+K) to toggle the display.
 * Communicates with the background service worker and makes API requests
 * to the configured backend.
 */

(function () {
  // Prevent duplicate injections
  if (window.ustSpotlightLoaded) return;
  window.ustSpotlightLoaded = true;

  /* ================================================================
     HTML Template
     ================================================================ */
  const SHELL_HTML = `
    <div class="spotlight-backdrop" id="backdrop">
      <div class="search-container">
        
        <!-- Search Input Bar -->
        <div class="search-input-wrapper">
          <svg class="search-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="8.5" cy="8.5" r="5.5"/>
            <line x1="13" y1="13" x2="18" y2="18"/>
          </svg>
          <input
            class="search-input"
            id="search-input"
            type="text"
            placeholder="Search code, APIs, services across org…"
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

        <!-- Tab Bar -->
        <div class="tab-bar" id="tab-bar">
          <button class="tab active" data-tab="code" id="tab-code">
            Code <span class="tab-count" id="count-code">0</span>
          </button>
          <button class="tab" data-tab="services" id="tab-services">
            Services <span class="tab-count" id="count-services">0</span>
          </button>
        </div>

        <!-- Results Panel -->
        <div class="results-container" id="results-container">
          <div id="results-inner"></div>
        </div>

        <!-- Status / Legend Bar -->
        <div class="status-bar" id="status-bar">
          <span class="status-item" id="status-results">Ready</span>
          <div class="kbd-legend">
            <span class="kbd-legend-item"><span class="kbd">Tab</span> Switch type</span>
            <span class="kbd-legend-item"><span class="kbd">↑↓</span> Move</span>
            <span class="kbd-legend-item"><span class="kbd">Enter</span> Open</span>
            <span class="kbd-legend-item"><span class="kbd">Esc</span> Close</span>
          </div>
        </div>
      </div>
    </div>
  `;

  /* ================================================================
     Constants & Helpers
     ================================================================ */
  const KEYWORDS = new Set([
    'function','const','let','var','return','if','else','for','while','do',
    'switch','case','break','continue','class','extends','import','export',
    'from','default','new','this','super','try','catch','finally','throw',
    'async','await','yield','typeof','instanceof','in','of','void','delete',
    'true','false','null','undefined','static','get','set','public','private',
    'protected','interface','type','enum','implements','package','def','self',
    'lambda','pass','raise','with','as','elif','except','print','None','True',
    'False','fn','mut','pub','use','mod','struct','impl','trait','match','loop',
  ]);

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function highlightMatch(escapedText, query) {
    if (!query || query.length === 0) return escapedText;
    try {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Match query outside of HTML tags to prevent tag mangling
      const re = new RegExp(`(<[^>]+>)|(${escaped})`, 'gi');
      return escapedText.replace(re, (m, p1, p2) => p1 ? p1 : `<mark>${p2}</mark>`);
    } catch {
      return escapedText;
    }
  }

  function syntaxHighlight(escapedLine) {
    let result = escapedLine;
    result = result.replace(/(\/\/.*|#.*)/g, '<span class="syn-comment">$1</span>');
    result = result.replace(/(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;|"[^"]*?"|'[^']*?')/g, '<span class="syn-string">$1</span>');
    result = result.replace(/\b(\d+\.?\d*)\b/g, '<span class="syn-number">$1</span>');
    result = result.replace(/\b([a-zA-Z_]\w*)\b/g, (match) =>
      KEYWORDS.has(match) ? `<span class="syn-keyword">${match}</span>` : match
    );
    return result;
  }

  const TOOL_ICONS = {
    github: '🐙', jenkins: '🔧', pcf: '☁️', dynatrace: '📊',
    splunk: '🔍', confluence: '📝', jira: '🎫', slack: '💬',
    grafana: '📈', kibana: '📋', sonarqube: '🛡️', artifactory: '📦',
    default: '🔗'
  };

  function toolIcon(name) {
    const lower = (name || '').toLowerCase();
    for (const [key, icon] of Object.entries(TOOL_ICONS)) {
      if (lower.includes(key)) return icon;
    }
    return TOOL_ICONS.default;
  }

  /* ================================================================
     Spotlight Controller
     ================================================================ */
  class SpotlightOverlay {
    constructor() {
      this.isOpen = false;
      this.apiUrl = 'http://localhost:3001';
      this.debounceTimer = null;
      
      // State
      this.activeTab = 'code';
      this.codeResults = [];
      this.serviceResults = [];
      this.lastQuery = '';
      this.selectedIndex = -1;
      this.activeFilters = { lang: null, repos: null };
      this.abortController = null;

      // Mount Shadow DOM
      this.root = document.createElement('div');
      this.root.id = 'ust-spotlight-root';
      this.root.style.position = 'fixed';
      this.root.style.top = '0';
      this.root.style.left = '0';
      this.root.style.zIndex = '2147483647'; // absolute top
      
      this.shadow = this.root.attachShadow({ mode: 'open' });
      
      // Inject CSS safely using fetch to bypass strict host CSP
      const style = document.createElement('style');
      this.shadow.appendChild(style);
      fetch(chrome.runtime.getURL('css/spotlight.css'))
        .then((r) => r.text())
        .then((css) => {
          style.textContent = css;
        })
        .catch((err) => console.warn('[spotlight] Failed to inject styles:', err));

      const bodyContainer = document.createElement('div');
      bodyContainer.innerHTML = SHELL_HTML;
      this.shadow.appendChild(bodyContainer);

      // DOM Cache
      this.els = {
        backdrop: this.shadow.querySelector('#backdrop'),
        searchInput: this.shadow.querySelector('#search-input'),
        clearBtn: this.shadow.querySelector('#clear-btn'),
        spinner: this.shadow.querySelector('#loading-spinner'),
        filterBar: this.shadow.querySelector('#filter-bar'),
        tabBar: this.shadow.querySelector('#tab-bar'),
        tabCode: this.shadow.querySelector('#tab-code'),
        tabServices: this.shadow.querySelector('#tab-services'),
        countCode: this.shadow.querySelector('#count-code'),
        countServices: this.shadow.querySelector('#count-services'),
        resultsInner: this.shadow.querySelector('#results-inner'),
        statusResults: this.shadow.querySelector('#status-results'),
      };

      document.body.appendChild(this.root);
      this._attachListeners();
      this._loadSettings();
    }

    async _loadSettings() {
      try {
        const data = await chrome.storage.local.get('api_url');
        if (data.api_url) {
          this.apiUrl = data.api_url.replace(/\/+$/, '');
        }
      } catch (err) {
        console.warn('[spotlight] Failed to read storage:', err);
      }
    }

    _attachListeners() {
      // Toggle on backdrop click
      this.els.backdrop.addEventListener('click', (e) => {
        if (e.target === this.els.backdrop) {
          this.hide();
        }
      });

      // Search input changes
      this.els.searchInput.addEventListener('input', () => this._onInput());
      
      // Clear search
      this.els.clearBtn.addEventListener('click', () => {
        this.els.searchInput.value = '';
        this.els.clearBtn.classList.remove('visible');
        this._clearResults();
        this.els.searchInput.focus();
      });

      // Tabs click
      this.els.tabCode.addEventListener('click', () => this._switchTab('code'));
      this.els.tabServices.addEventListener('click', () => this._switchTab('services'));

      // Keyboard navigation
      this.shadow.addEventListener('keydown', (e) => this._onKeyDown(e));
    }

    /* ---- Controls ---- */

    toggle() {
      if (this.isOpen) this.hide();
      else this.show();
    }

    show() {
      this.previouslyActiveElement = document.activeElement;
      this._loadSettings(); // refresh backend URL before search
      this.isOpen = true;
      this.els.backdrop.classList.add('visible');
      
      // Prevent host page scrolling while overlay is active
      document.body.style.overflow = 'hidden';
      
      setTimeout(() => {
        this.els.searchInput.focus();
        this.els.searchInput.select();
      }, 100);
    }

    hide() {
      this.isOpen = false;
      this.els.backdrop.classList.remove('visible');
      document.body.style.overflow = '';
      this.els.searchInput.blur();

      // Restore focus to previously active element
      if (this.previouslyActiveElement && typeof this.previouslyActiveElement.focus === 'function') {
        this.previouslyActiveElement.focus();
      }
    }

    /* ---- Logic ---- */

    _onInput() {
      const q = this.els.searchInput.value;
      this.els.clearBtn.classList.toggle('visible', q.length > 0);

      if (q.trim().length === 0) {
        this._clearResults();
        return;
      }

      clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => this._search(q), 300);
    }

    async _search(query) {
      this.lastQuery = query;
      this._showLoading();

      if (this.abortController) {
        this.abortController.abort();
      }
      this.abortController = new AbortController();

      // Build parameters
      let url = `${this.apiUrl}/api/search?q=${encodeURIComponent(query)}&type=all`;
      if (this.activeFilters.lang) url += `&lang=${encodeURIComponent(this.activeFilters.lang)}`;
      if (this.activeFilters.repos) url += `&repos=${encodeURIComponent(this.activeFilters.repos)}`;

      const start = performance.now();

      try {
        const res = await fetch(url, { signal: this.abortController.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        
        const data = await res.json();
        const duration = Math.round(performance.now() - start);

        this.codeResults = data.code?.results ?? [];
        this.serviceResults = data.services?.results ?? [];

        const totalCount = this.codeResults.length + this.serviceResults.length;

        // Render UI
        this._hideLoading();
        this.els.countCode.textContent = String(this.codeResults.length);
        this.els.countServices.textContent = String(this.serviceResults.length);
        this.els.tabBar.classList.add('visible');

        this._buildFilters();
        this._renderResults();
        this.els.statusResults.textContent = `${totalCount} results in ${duration}ms`;
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.error('[spotlight] Search error:', err);
        this._hideLoading();
        this._renderError(err.message || 'Connection failed.');
      }
    }

    _clearResults() {
      clearTimeout(this.debounceTimer);
      if (this.abortController) this.abortController.abort();
      
      this.codeResults = [];
      this.serviceResults = [];
      this.lastQuery = '';
      this.selectedIndex = -1;

      this.els.countCode.textContent = '0';
      this.els.countServices.textContent = '0';
      this.els.tabBar.classList.remove('visible');
      this.els.filterBar.classList.remove('visible');
      this.els.statusResults.textContent = 'Ready';
      
      this._renderEmpty();
    }

    _switchTab(tab) {
      this.activeTab = tab;
      this.els.tabCode.classList.toggle('active', tab === 'code');
      this.els.tabServices.classList.toggle('active', tab === 'services');
      this._renderResults();
    }

    /* ---- Renderers ---- */

    _showLoading() {
      this.els.spinner.classList.add('visible');
      const skeletonCard = `
        <div class="skeleton-card">
          <div class="skeleton-line w-40 h-10"></div>
          <div class="skeleton-line w-80 h-6"></div>
          <div class="skeleton-code">
            <div class="skeleton-line w-100 h-6"></div>
            <div class="skeleton-line w-60 h-6"></div>
          </div>
        </div>
      `;
      this.els.resultsInner.innerHTML = `<div class="loading results-list">${skeletonCard.repeat(3)}</div>`;
      this.els.tabBar.classList.add('visible');
    }

    _hideLoading() {
      this.els.spinner.classList.remove('visible');
    }

    _renderResults() {
      this.selectedIndex = -1;
      const list = this.activeTab === 'code' ? this.codeResults : this.serviceResults;

      if (list.length === 0) {
        this._renderEmpty();
        return;
      }

      if (this.activeTab === 'code') {
        const html = this.codeResults.map((r, i) => {
          const repo = escapeHtml(r.repo || '');
          const file = escapeHtml(r.file || '');
          const lang = escapeHtml(r.language || '');
          const fileUrl = r.url || (repo ? `https://github.com/${repo}` : '#');
          const repoUrl = repo ? `https://github.com/${repo.replace(/^github\.com\//, '')}` : '#';

          const lines = (r.lines || []).map((line) => {
            const num = line.lineNumber || '';
            const raw = escapeHtml(line.content || '');
            const highlighted = highlightMatch(syntaxHighlight(raw), this.lastQuery);
            return `
              <div class="code-line${line.isMatch ? ' highlighted' : ''}">
                <span class="code-line-number">${escapeHtml(String(num))}</span>
                <span class="code-line-content">${highlighted}</span>
              </div>
            `;
          }).join('');

          return `
            <div class="code-result" data-index="${i}">
              <div class="code-result-header">
                <a class="code-result-repo" href="${repoUrl}" target="_blank" rel="noopener">${repo.replace(/^github\.com\//, '')}</a>
                <span class="code-result-path">${file}</span>
                ${lang ? `<span class="code-result-lang">${lang}</span>` : ''}
              </div>
              <div class="code-block">${lines}</div>
              ${fileUrl !== '#' ? `<a class="code-result-link" href="${fileUrl}" target="_blank" rel="noopener">Open on GitHub ↗</a>` : ''}
            </div>
          `;
        }).join('');
        this.els.resultsInner.innerHTML = `<div class="results-list">${html}</div>`;
      } else {
        const html = this.serviceResults.map((s, i) => {
          const name = escapeHtml(s.displayName || s.name || '');
          const desc = escapeHtml(s.description || '');
          const team = escapeHtml(s.team || '');
          const slack = escapeHtml(s.slack || '');

          const tools = (s.tools || []).map((t) => {
            const label = escapeHtml(t.name || 'Link');
            const url = escapeHtml(t.url || '#');
            const icon = escapeHtml(t.icon || toolIcon(label));
            return `
              <a class="service-tool-btn" href="${url}" target="_blank" rel="noopener">
                <span class="tool-icon">${icon}</span>
                <span class="tool-label">${label}</span>
              </a>
            `;
          }).join('');

          const tags = (s.tags || []).map(t => `<span class="service-tag">${escapeHtml(t)}</span>`).join('');

          return `
            <div class="service-result" data-index="${i}">
              <div class="service-result-name">${name}</div>
              <div class="service-result-desc">${desc}</div>
              ${tools ? `<div class="service-tools-grid">${tools}</div>` : ''}
              ${tags ? `<div class="service-tags">${tags}</div>` : ''}
              <div class="service-meta">
                ${team ? `<span class="service-meta-item">👥 ${team}</span>` : ''}
                ${slack ? `<span class="service-meta-item">💬 ${slack}</span>` : ''}
              </div>
            </div>
          `;
        }).join('');
        this.els.resultsInner.innerHTML = `<div class="results-list">${html}</div>`;
      }
    }

    _buildFilters() {
      const langs = new Set();
      const repos = new Set();

      for (const r of this.codeResults) {
        if (r.language) langs.add(r.language);
        if (r.repo) repos.add(r.repo);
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

      this.els.filterBar.querySelectorAll('.filter-chip').forEach(chip => {
        chip.addEventListener('click', () => {
          const type = chip.dataset.filterType;
          const value = chip.dataset.filterValue;

          if (this.activeFilters[type] === value) {
            this.activeFilters[type] = null;
          } else {
            this.activeFilters[type] = value;
          }

          this._search(this.lastQuery);
        });
      });
    }

    _renderEmpty() {
      const hasQuery = this.lastQuery.trim().length > 0;
      this.els.resultsInner.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">${hasQuery ? '🔎' : '✨'}</div>
          <div class="empty-state-title">${hasQuery ? 'No results found' : 'Start typing to search…'}</div>
          <div class="empty-state-text">
            ${hasQuery 
              ? `No unified search results found matching "<strong>${escapeHtml(this.lastQuery)}</strong>".`
              : 'Spotlight instant search for code, APIs, and service dashboards.'}
          </div>
        </div>
      `;
    }

    _renderError(msg) {
      this.els.resultsInner.innerHTML = `
        <div class="error-state">
          <div class="error-state-icon">⚠️</div>
          <div class="error-state-title">Search Failed</div>
          <div class="error-state-message">${escapeHtml(msg)}</div>
          <button class="retry-btn" id="retry-btn">Retry</button>
        </div>
      `;
      const btn = this.els.resultsInner.querySelector('#retry-btn');
      if (btn) btn.addEventListener('click', () => this._search(this.lastQuery));
    }

    /* ---- Key Handling ---- */

    _onKeyDown(e) {
      // Escape -> close
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.hide();
        return;
      }

      // Tab -> switch tabs
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        this._switchTab(this.activeTab === 'code' ? 'services' : 'code');
        return;
      }

      // ArrowUp / ArrowDown -> navigate results list
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const cards = this.els.resultsInner.querySelectorAll('.code-result, .service-result');
        if (cards.length === 0) return;

        e.preventDefault();
        e.stopPropagation();

        if (this.selectedIndex >= 0 && this.selectedIndex < cards.length) {
          cards[this.selectedIndex].style.outline = '';
          cards[this.selectedIndex].style.boxShadow = '';
        }

        if (e.key === 'ArrowDown') {
          this.selectedIndex = (this.selectedIndex + 1) % cards.length;
        } else {
          this.selectedIndex = (this.selectedIndex - 1 + cards.length) % cards.length;
        }

        const card = cards[this.selectedIndex];
        card.style.outline = '2px solid var(--accent-primary)';
        card.style.outlineOffset = '-2px';
        card.style.boxShadow = '0 0 10px rgba(99, 102, 241, 0.2)';
        card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }

      // Enter -> open selected result
      if (e.key === 'Enter') {
        const cards = this.els.resultsInner.querySelectorAll('.code-result, .service-result');
        if (this.selectedIndex >= 0 && this.selectedIndex < cards.length) {
          e.preventDefault();
          e.stopPropagation();
          const card = cards[this.selectedIndex];
          
          if (this.activeTab === 'code') {
            const link = card.querySelector('.code-result-link');
            if (link) window.open(link.href, '_blank', 'noopener');
          } else {
            // Service result -> open first available tool link
            const firstTool = card.querySelector('.service-tool-btn');
            if (firstTool) window.open(firstTool.href, '_blank', 'noopener');
          }
        }
      }
    }
  }

  /* ================================================================
     Init & Global Listener
     ================================================================ */
  const overlay = new SpotlightOverlay();

  // Listen for background page commands
  chrome.runtime.onMessage.addListener((message) => {
    if (message.action === 'toggle-spotlight') {
      overlay.toggle();
    }
  });

  // Local page hotkey fallback (Cmd+Shift+K or Ctrl+Shift+K)
  document.addEventListener('keydown', (e) => {
    const isK = e.key === 'k' || e.key === 'K';
    const isCommandOrCtrl = e.metaKey || e.ctrlKey;
    if (isCommandOrCtrl && e.shiftKey && isK) {
      e.preventDefault();
      overlay.toggle();
    }
  });
})();
