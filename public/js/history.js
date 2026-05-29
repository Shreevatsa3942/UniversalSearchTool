/**
 * SearchHistory — Manages recent search queries in localStorage.
 *
 * Each entry: { query: string, timestamp: number, resultCount: number }
 * Max 20 items. Deduplicates by query (moves to top on repeat).
 */
export class SearchHistory {
  /** @param {string} [storageKey='ust-search-history'] */
  constructor(storageKey = 'ust-search-history') {
    this._key = storageKey;
    this._max = 20;
  }

  /* ---- Public API ---- */

  /**
   * Add (or promote) a query in the history.
   * @param {string} query
   * @param {number} [resultCount=0]
   */
  add(query, resultCount = 0) {
    if (!query || typeof query !== 'string') return;
    const trimmed = query.trim();
    if (trimmed.length === 0) return;

    const entries = this._load();

    // Remove duplicate if it exists
    const idx = entries.findIndex(
      (e) => e.query.toLowerCase() === trimmed.toLowerCase(),
    );
    if (idx !== -1) entries.splice(idx, 1);

    // Push to front
    entries.unshift({
      query: trimmed,
      timestamp: Date.now(),
      resultCount,
    });

    // Cap at max
    if (entries.length > this._max) entries.length = this._max;

    this._save(entries);
  }

  /**
   * Return all history entries (newest first).
   * @returns {Array<{query: string, timestamp: number, resultCount: number}>}
   */
  getAll() {
    return this._load();
  }

  /** Remove a specific query from history. */
  remove(query) {
    if (!query) return;
    const entries = this._load().filter(
      (e) => e.query.toLowerCase() !== query.trim().toLowerCase(),
    );
    this._save(entries);
  }

  /** Clear all history. */
  clear() {
    try {
      localStorage.removeItem(this._key);
    } catch {
      /* storage unavailable */
    }
  }

  /* ---- Internal ---- */

  /** @returns {Array} */
  _load() {
    try {
      const raw = localStorage.getItem(this._key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /** @param {Array} entries */
  _save(entries) {
    try {
      localStorage.setItem(this._key, JSON.stringify(entries));
    } catch {
      /* quota exceeded — silently drop */
    }
  }
}
