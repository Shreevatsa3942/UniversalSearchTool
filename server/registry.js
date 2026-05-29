/**
 * Service registry – loads services from data/services.yaml,
 * provides fuzzy search via Fuse.js, and hot-reloads on file changes.
 */

import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import Fuse from 'fuse.js';
import chokidar from 'chokidar';

/* -------------------------------------------------------------------- */
/*  Paths                                                                */
/* -------------------------------------------------------------------- */

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const SERVICES_PATH = resolve(__dirname, '..', 'data', 'services.yaml');

/* -------------------------------------------------------------------- */
/*  Internal state                                                       */
/* -------------------------------------------------------------------- */

/** @type {Map<string, object>} Parsed service map keyed by service name. */
let serviceMap = new Map();

/** @type {Fuse | null} */
let fuse = null;

/** @type {import('chokidar').FSWatcher | null} */
let watcher = null;

/* -------------------------------------------------------------------- */
/*  Fuse.js config                                                       */
/* -------------------------------------------------------------------- */

const FUSE_OPTIONS = {
  keys: ['display_name', 'description', 'tags', 'repos', 'team'],
  threshold: 0.4,
  includeScore: true,
};

/* -------------------------------------------------------------------- */
/*  Loader                                                               */
/* -------------------------------------------------------------------- */

/**
 * (Re-)load services.yaml and rebuild the Fuse index.
 * Returns the number of services loaded.
 */
function loadServices() {
  try {
    const raw = readFileSync(SERVICES_PATH, 'utf-8');
    const parsed = yaml.load(raw);

    if (!parsed || typeof parsed !== 'object') {
      console.warn('[registry] services.yaml is empty or not an object – clearing registry.');
      serviceMap = new Map();
      fuse = new Fuse([], FUSE_OPTIONS);
      return 0;
    }

    // Normalise into a Map and a Fuse-friendly array.
    const entries = [];
    serviceMap = new Map();

    for (const [key, value] of Object.entries(parsed)) {
      const service = { _key: key, ...value };
      serviceMap.set(key, service);
      entries.push(service);
    }

    fuse = new Fuse(entries, FUSE_OPTIONS);

    console.log(`[registry] Loaded ${serviceMap.size} service(s) from ${SERVICES_PATH}`);
    return serviceMap.size;
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn(`[registry] ${SERVICES_PATH} not found – starting with empty registry.`);
    } else {
      console.error(`[registry] Failed to load services.yaml: ${err.message}`);
    }
    serviceMap = new Map();
    fuse = new Fuse([], FUSE_OPTIONS);
    return 0;
  }
}

/* -------------------------------------------------------------------- */
/*  Transformer                                                          */
/* -------------------------------------------------------------------- */

/**
 * Map an internal service record to the public output shape.
 *
 * @param {object} svc     – Internal service object.
 * @param {number} [score] – Fuse relevance score (0 = perfect, 1 = worst).
 */
const TOOL_DISPLAY = {
  pipeline:   { label: 'Pipeline',   icon: '🔧' },
  monitoring: { label: 'Monitoring', icon: '📊' },
  logging:    { label: 'Logging',    icon: '📋' },
  platform:   { label: 'Platform',   icon: '☁️' },
  dashboard:  { label: 'Dashboard',  icon: '📈' },
  grafana:    { label: 'Grafana',    icon: '📈' },
  dynatrace:  { label: 'Dynatrace',  icon: '📊' },
  splunk:     { label: 'Splunk',     icon: '🔍' },
  jenkins:    { label: 'Jenkins',    icon: '🔧' },
  pcf:        { label: 'PCF',        icon: '☁️' },
};

function toPublic(svc, score) {
  // Transform tools from { key: url } to [{ name, url, icon }]
  const rawTools = svc.tools ?? {};
  const tools = Object.entries(rawTools).map(([key, value]) => {
    const url = typeof value === 'string' ? value : (value?.url ?? '');
    const display = TOOL_DISPLAY[key] || { label: key.charAt(0).toUpperCase() + key.slice(1), icon: '🔗' };
    return {
      name: typeof value === 'object' && value?.name ? value.name : display.label,
      url,
      icon: typeof value === 'object' && value?.icon ? value.icon : display.icon,
    };
  });

  return {
    name: svc._key,
    displayName: svc.display_name ?? svc._key,
    description: svc.description ?? '',
    repos: svc.repos ?? [],
    tools,
    tags: svc.tags ?? [],
    team: svc.team ?? '',
    slack: svc.slack ?? '',
    // Fuse score is 0 (best) → 1 (worst); invert so 1 = best match.
    score: score !== undefined ? +(1 - score).toFixed(4) : 1,
  };
}

/* -------------------------------------------------------------------- */
/*  Public API                                                           */
/* -------------------------------------------------------------------- */

/**
 * Initialise the registry: load YAML and start watching for changes.
 * Safe to call multiple times (idempotent watcher setup).
 *
 * @returns {number} Number of services loaded.
 */
function initRegistry() {
  const count = loadServices();

  if (!watcher) {
    watcher = chokidar.watch(SERVICES_PATH, { ignoreInitial: true });
    watcher.on('change', () => {
      console.log('[registry] services.yaml changed – reloading…');
      loadServices();
    });
    watcher.on('error', (err) => {
      console.error(`[registry] File-watcher error: ${err.message}`);
    });
  }

  return count;
}

/**
 * Fuzzy-search services.
 *
 * @param {string} query
 * @returns {{ results: object[], totalCount: number }}
 */
function searchServices(query) {
  if (!fuse) {
    return { results: [], totalCount: 0 };
  }

  const hits = fuse.search(query);
  const results = hits.map((hit) => toPublic(hit.item, hit.score));

  return { results, totalCount: results.length };
}

/**
 * Get a single service by exact key.
 *
 * @param {string} name – The service key (as defined in YAML).
 * @returns {object|null}
 */
function getService(name) {
  const svc = serviceMap.get(name);
  return svc ? toPublic(svc) : null;
}

/**
 * Return every registered service.
 *
 * @returns {{ results: object[], totalCount: number }}
 */
function getAllServices() {
  const results = [...serviceMap.values()].map((svc) => toPublic(svc));
  return { results, totalCount: results.length };
}

export { searchServices, getService, getAllServices, initRegistry };
