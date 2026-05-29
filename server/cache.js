import { LRUCache } from 'lru-cache';

/**
 * LRU Cache wrapper with hit/miss statistics and key normalization.
 */
class Cache {
  /**
   * @param {object} options
   * @param {number} [options.max=500]        – Maximum number of items in the cache.
   * @param {number} [options.ttl=300000]     – Time-to-live per entry in ms (default 5 min).
   */
  constructor({ max = 500, ttl = 300_000 } = {}) {
    this._lru = new LRUCache({ max, ttl });
    this._hits = 0;
    this._misses = 0;
  }

  /* ------------------------------------------------------------------ */
  /*  Key helpers                                                        */
  /* ------------------------------------------------------------------ */

  /**
   * Normalize a cache key: trim whitespace + lowercase.
   * @param {string} key
   * @returns {string}
   */
  _normalizeKey(key) {
    return String(key).trim().toLowerCase();
  }

  /* ------------------------------------------------------------------ */
  /*  Public API                                                         */
  /* ------------------------------------------------------------------ */

  /**
   * Retrieve a value from the cache.
   * @param {string} key
   * @returns {*} The cached value, or `undefined` on a miss.
   */
  get(key) {
    const normalized = this._normalizeKey(key);
    const value = this._lru.get(normalized);

    if (value !== undefined) {
      this._hits++;
    } else {
      this._misses++;
    }

    return value;
  }

  /**
   * Store a value in the cache.
   * @param {string} key
   * @param {*} value
   */
  set(key, value) {
    const normalized = this._normalizeKey(key);
    this._lru.set(normalized, value);
  }

  /**
   * Check whether a key exists (without affecting hit/miss counters).
   * @param {string} key
   * @returns {boolean}
   */
  has(key) {
    const normalized = this._normalizeKey(key);
    return this._lru.has(normalized);
  }

  /**
   * Evict all entries and reset statistics.
   */
  clear() {
    this._lru.clear();
    this._hits = 0;
    this._misses = 0;
  }

  /**
   * Return current cache statistics.
   * @returns {{ hits: number, misses: number, size: number, maxSize: number }}
   */
  stats() {
    return {
      hits: this._hits,
      misses: this._misses,
      size: this._lru.size,
      maxSize: this._lru.max,
    };
  }
}

/* -------------------------------------------------------------------- */
/*  Singleton instance                                                    */
/* -------------------------------------------------------------------- */

const cache = new Cache();

export { Cache };
export default cache;
