/**
 * Renderer — Pure DOM rendering helpers for Universal Search.
 *
 * Every function receives a container element and writes its innerHTML.
 * No external state mutation.
 */

/* ================================================================
   Utilities
   ================================================================ */

/** Escape HTML to prevent XSS. */
export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Wrap substrings that match `query` inside <mark> tags.
 * Works on already-escaped HTML text.
 */
export function highlightMatch(escapedText, query) {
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

/* ================================================================
   Basic syntax highlighting (regex-based, best-effort)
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

/**
 * Apply basic syntax colouring to a single line of code.
 * Operates on already-escaped HTML.
 */
function syntaxHighlight(escapedLine) {
  let result = escapedLine;

  // Comments (// and #) — must run first so later passes don't break them
  result = result.replace(
    /(\/\/.*|#.*)/g,
    '<span class="syn-comment">$1</span>',
  );

  // Strings (double-quoted and single-quoted, non-greedy)
  result = result.replace(
    /(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;|"[^"]*?"|'[^']*?')/g,
    '<span class="syn-string">$1</span>',
  );

  // Numbers
  result = result.replace(
    /\b(\d+\.?\d*)\b/g,
    '<span class="syn-number">$1</span>',
  );

  // Keywords (word-boundary match)
  result = result.replace(/\b([a-zA-Z_]\w*)\b/g, (match) =>
    KEYWORDS.has(match)
      ? `<span class="syn-keyword">${match}</span>`
      : match,
  );

  return result;
}

/* ================================================================
   Code Results
   ================================================================ */

/**
 * Render a list of code search results.
 * @param {Array}       results
 * @param {HTMLElement}  container
 * @param {string}      [query='']
 */
export function renderCodeResults(results, container, query = '') {
  if (!results || results.length === 0) {
    container.innerHTML = '';
    return;
  }

  const html = results
    .map((r, i) => {
      const repo = escapeHtml(r.repo || '');
      const file = escapeHtml(r.file || '');
      const lang = escapeHtml(r.language || '');
      const fileUrl = r.url || (repo ? `https://github.com/${repo}` : '#');
      const repoUrl = repo
        ? `https://github.com/${repo.replace(/^github\.com\//, '')}`
        : '#';

      const lines = (r.lines || r.LineMatches || r.Matches || [])
        .map((line) => {
          const num = line.lineNumber || line.LineNumber || '';
          const raw = escapeHtml(line.line || line.Line || line.content || '');
          const highlighted = highlightMatch(syntaxHighlight(raw), query);
          const isMatch = line.isMatch !== false;
          return `<div class="code-line${isMatch ? ' highlighted' : ''}">
            <span class="code-line-number">${escapeHtml(String(num))}</span>
            <span class="code-line-content">${highlighted}</span>
          </div>`;
        })
        .join('');

      return `<div class="code-result" style="animation-delay:${i * 50}ms" data-index="${i}">
        <div class="code-result-header">
          <a class="code-result-repo" href="${escapeHtml(repoUrl)}" target="_blank" rel="noopener">${repo.replace(/^github\.com\//, '')}</a>
          <span class="code-result-path">${file}</span>
          ${lang ? `<span class="code-result-lang">${lang}</span>` : ''}
        </div>
        <div class="code-block">${lines}</div>
        ${fileUrl !== '#' ? `<a class="code-result-link" href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener">Open on GitHub ↗</a>` : ''}
      </div>`;
    })
    .join('');

  container.innerHTML = `<div class="results-list">${html}</div>`;
}

/* ================================================================
   Service Results
   ================================================================ */

const TOOL_ICONS = {
  github: '🐙',
  jenkins: '🔧',
  pcf: '☁️',
  dynatrace: '📊',
  splunk: '🔍',
  confluence: '📝',
  jira: '🎫',
  slack: '💬',
  grafana: '📈',
  kibana: '📋',
  sonarqube: '🛡️',
  artifactory: '📦',
  default: '🔗',
};

function toolIcon(name) {
  const lower = (name || '').toLowerCase();
  for (const [key, icon] of Object.entries(TOOL_ICONS)) {
    if (lower.includes(key)) return icon;
  }
  return TOOL_ICONS.default;
}

/**
 * Render service discovery cards.
 * @param {Array}       results
 * @param {HTMLElement}  container
 */
export function renderServiceResults(results, container) {
  if (!results || results.length === 0) {
    container.innerHTML = '';
    return;
  }

  const html = results
    .map((s, i) => {
      const name = escapeHtml(s.displayName || s.name || '');
      const desc = escapeHtml(s.description || '');
      const team = escapeHtml(s.team || '');
      const slack = escapeHtml(s.slack || '');

      const tools = (s.tools || s.Tools || [])
        .map((t) => {
          const label = escapeHtml(t.name || t.Name || 'Link');
          const url = escapeHtml(t.url || t.Url || '#');
          const icon = toolIcon(label);
          return `<a class="service-tool-btn" href="${url}" target="_blank" rel="noopener" data-tooltip="${label}">
            <span class="tool-icon">${icon}</span>
            <span class="tool-label">${label}</span>
          </a>`;
        })
        .join('');

      const tags = (s.tags || s.Tags || [])
        .map((t) => `<span class="service-tag">${escapeHtml(t)}</span>`)
        .join('');

      return `<div class="service-result" style="animation-delay:${i * 50}ms" data-index="${i}">
        <div class="service-result-name">${name}</div>
        <div class="service-result-desc">${desc}</div>
        ${tools ? `<div class="service-tools-grid">${tools}</div>` : ''}
        ${tags ? `<div class="service-tags">${tags}</div>` : ''}
        <div class="service-meta">
          ${team ? `<span class="service-meta-item">👥 ${team}</span>` : ''}
          ${slack ? `<span class="service-meta-item">💬 ${slack}</span>` : ''}
        </div>
      </div>`;
    })
    .join('');

  container.innerHTML = `<div class="results-list">${html}</div>`;
}

/* ================================================================
   Loading Skeleton
   ================================================================ */

export function renderLoading(container) {
  const card = `<div class="skeleton-card">
    <div class="skeleton-line w-40 h-10"></div>
    <div class="skeleton-line w-80 h-6"></div>
    <div class="skeleton-code">
      <div class="skeleton-line w-100 h-6"></div>
      <div class="skeleton-line w-60 h-6"></div>
      <div class="skeleton-line w-80 h-6"></div>
    </div>
  </div>`;

  container.innerHTML = `<div class="loading results-list">${card.repeat(4)}</div>`;
}

/* ================================================================
   Empty State
   ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {string}      [query='']
 */
export function renderEmpty(container, query = '') {
  const hasQuery = query.trim().length > 0;
  container.innerHTML = `<div class="empty-state">
    <div class="empty-state-icon">${hasQuery ? '🔎' : '✨'}</div>
    <div class="empty-state-title">${hasQuery ? 'No results found' : 'Start typing to search…'}</div>
    <div class="empty-state-text">${
      hasQuery
        ? `We couldn't find anything matching "<strong>${escapeHtml(query)}</strong>". Try broadening your search or check for typos.`
        : 'Search code, APIs, and services across your entire organization.'
    }</div>
    ${
      !hasQuery
        ? `<div class="empty-state-tips">
            <span class="empty-state-tip"><span class="kbd">/</span> Focus search</span>
            <span class="empty-state-tip">Try: <strong>v1/invoice</strong>, <strong>AuthService</strong>, <strong>getUserById</strong></span>
          </div>`
        : ''
    }
  </div>`;
}

/* ================================================================
   Error State
   ================================================================ */

/**
 * @param {HTMLElement} container
 * @param {Error}       error
 * @param {Function}    [onRetry]
 */
export function renderError(container, error, onRetry) {
  container.innerHTML = `<div class="error-state">
    <div class="error-state-icon">⚠️</div>
    <div class="error-state-title">Something went wrong</div>
    <div class="error-state-message">${escapeHtml(error.message || 'An unexpected error occurred.')}</div>
    <button class="retry-btn" id="retry-btn">Retry</button>
  </div>`;

  if (onRetry) {
    const btn = container.querySelector('#retry-btn');
    if (btn) btn.addEventListener('click', onRetry);
  }
}

/* ================================================================
   Search History
   ================================================================ */

/**
 * @param {Array}       history — entries from SearchHistory.getAll()
 * @param {HTMLElement}  container
 * @param {Function}    onSelect — called with query string
 * @param {Function}    [onClear]
 */
export function renderHistory(history, container, onSelect, onClear) {
  if (!history || history.length === 0) {
    container.innerHTML = '';
    return;
  }

  const clockSvg =
    '<svg class="search-history-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/></svg>';

  const items = history
    .map((entry) => {
      const timeAgo = _relativeTime(entry.timestamp);
      return `<li class="search-history-item" data-query="${escapeHtml(entry.query)}">
        ${clockSvg}
        <span class="search-history-query">${escapeHtml(entry.query)}</span>
        <span class="search-history-meta">${escapeHtml(timeAgo)}</span>
      </li>`;
    })
    .join('');

  container.innerHTML = `<div class="search-history">
    <div class="search-history-header">
      <span class="search-history-title">Recent</span>
      <button class="search-history-clear" id="clear-history-btn">Clear</button>
    </div>
    <ul class="search-history-list">${items}</ul>
  </div>`;

  // Attach click handlers
  container.querySelectorAll('.search-history-item').forEach((el) => {
    el.addEventListener('click', () => {
      onSelect(el.dataset.query);
    });
  });

  const clearBtn = container.querySelector('#clear-history-btn');
  if (clearBtn && onClear) {
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClear();
    });
  }
}

/* ---- helpers ---- */

function _relativeTime(ts) {
  const diff = Date.now() - ts;
  const secs = Math.floor(diff / 1000);
  if (secs < 60) return 'just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
