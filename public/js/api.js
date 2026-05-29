/**
 * ApiClient — Fetch-based API client for the Universal Search backend.
 *
 * Features:
 *  • Cancels previous in-flight request when a new one starts.
 *  • 5-second timeout per request.
 *  • Structured error handling.
 */
export class ApiClient {
  /**
   * @param {string} [baseUrl='http://localhost:3001'] — Backend origin.
   */
  constructor(baseUrl = '') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    /** @type {AbortController|null} */
    this._inflightController = null;
  }

  /* ---- Public API ---- */

  /**
   * Execute a search query.
   *
   * @param {string} query
   * @param {Object} [options]
   * @param {string} [options.type]   — 'code' | 'services' | undefined (both)
   * @param {string} [options.repos]  — Comma-separated repo filter
   * @param {string} [options.lang]   — Language filter
   * @param {string} [options.files]  — File-path glob filter
   * @param {number} [options.limit]  — Max results
   * @returns {Promise<Object>}       — Parsed JSON response
   */
  async search(query, options = {}) {
    // Cancel any previous in-flight search
    this._cancel();

    const params = new URLSearchParams();
    params.set('q', query);
    if (options.type) params.set('type', options.type);
    if (options.repos) params.set('repos', options.repos);
    if (options.lang) params.set('lang', options.lang);
    if (options.files) params.set('files', options.files);
    if (options.limit) params.set('limit', String(options.limit));

    return this._fetch(`/api/search?${params.toString()}`);
  }

  /**
   * Check backend / Zoekt health.
   * @returns {Promise<Object>}
   */
  async healthCheck() {
    return this._fetch('/api/health', { cancelPrevious: false });
  }

  /* ---- Internal ---- */

  /**
   * @param {string} path
   * @param {Object} [opts]
   * @param {boolean} [opts.cancelPrevious=true]
   */
  async _fetch(path, { cancelPrevious = true } = {}) {
    const controller = new AbortController();
    if (cancelPrevious) {
      this._inflightController = controller;
    }

    // 5-second timeout
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        throw new ApiError(
          `Server responded with ${res.status}`,
          res.status,
          body,
        );
      }

      return await res.json();
    } catch (err) {
      clearTimeout(timeoutId);

      if (err.name === 'AbortError') {
        throw new ApiError('Request was cancelled', 0, '', true);
      }

      if (err instanceof ApiError) throw err;

      // Network / unknown error
      throw new ApiError(
        err.message || 'Network error — is the backend running?',
        0,
        '',
      );
    }
  }

  /** Cancel the current in-flight request (if any). */
  _cancel() {
    if (this._inflightController) {
      this._inflightController.abort();
      this._inflightController = null;
    }
  }
}

/**
 * Structured API error.
 */
export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {number} status
   * @param {string} body
   * @param {boolean} [cancelled=false]
   */
  constructor(message, status, body, cancelled = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.cancelled = cancelled;
  }
}
