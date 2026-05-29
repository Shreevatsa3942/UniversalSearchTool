import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { searchCode, healthCheck } from './zoekt.js';
import { searchServices, getAllServices, initRegistry } from './registry.js';
import cache from './cache.js';

/* -------------------------------------------------------------------- */
/*  App setup                                                            */
/* -------------------------------------------------------------------- */

const app = express();
const PORT = process.env.PORT || 3001;

/* -------------------------------------------------------------------- */
/*  Middleware                                                           */
/* -------------------------------------------------------------------- */

// CORS – allow all origins (Chrome extension compatibility).
app.use(cors());

// JSON body parsing.
app.use(express.json());

// Serve static frontend files from public/.
app.use(express.static(join(__dirname, '..', 'public')));

// Request logging (method, path, duration).
app.use((req, _res, next) => {
  const start = Date.now();
  _res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.path} – ${_res.statusCode} (${duration}ms)`);
  });
  next();
});

/* -------------------------------------------------------------------- */
/*  Routes                                                               */
/* -------------------------------------------------------------------- */

/**
 * GET /api/search
 *
 * Unified search endpoint.
 * Query params:
 *   q     – search query (required)
 *   type  – "all" | "code" | "services"  (default "all")
 *   repos – repository filter
 *   lang  – language filter
 *   files – file path filter
 *   limit – max results (default 30)
 */
app.get('/api/search', async (req, res, next) => {
  try {
    const {
      q: query,
      type = 'all',
      repos,
      lang,
      files,
      limit = '30',
    } = req.query;

    if (!query) {
      return res.status(400).json({ error: 'Missing required query parameter "q".' });
    }

    const maxResults = Math.min(parseInt(limit, 10) || 30, 200);

    // ---- Cache check -------------------------------------------------
    const cacheKey = `search:${type}:${query}:${repos || ''}:${lang || ''}:${files || ''}:${maxResults}`;
    const cached = cache.get(cacheKey);

    if (cached) {
      return res.json({ ...cached, cached: true });
    }

    // ---- Execute search(es) -----------------------------------------
    let codeResults = null;
    let serviceResults = null;

    if (type === 'all') {
      [codeResults, serviceResults] = await Promise.all([
        searchCode(query, { repos, files, language: lang, maxResults }).catch((err) => ({
          results: [],
          totalCount: 0,
          duration: 0,
          error: err.message,
        })),
        Promise.resolve(searchServices(query)),
      ]);
    } else if (type === 'code') {
      codeResults = await searchCode(query, { repos, files, language: lang, maxResults }).catch(
        (err) => ({
          results: [],
          totalCount: 0,
          duration: 0,
          error: err.message,
        }),
      );
    } else if (type === 'services') {
      serviceResults = searchServices(query);
    } else {
      return res.status(400).json({ error: `Invalid type "${type}". Use "all", "code", or "services".` });
    }

    const payload = {
      query,
      ...(codeResults && { code: codeResults }),
      ...(serviceResults && { services: serviceResults }),
      cached: false,
      timestamp: new Date().toISOString(),
    };

    // ---- Store in cache ---------------------------------------------
    cache.set(cacheKey, payload);

    return res.json(payload);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/health
 *
 * Server + Zoekt health status.
 */
app.get('/api/health', async (_req, res, next) => {
  try {
    const zoekt = await healthCheck();

    res.json({
      status: 'ok',
      uptime: process.uptime(),
      zoekt,
      cache: cache.stats(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/services
 *
 * Return all registered services.
 */
app.get('/api/services', (_req, res) => {
  res.json(getAllServices());
});

/* -------------------------------------------------------------------- */
/*  Error-handling middleware                                             */
/* -------------------------------------------------------------------- */

// 404 catch-all.
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

/* -------------------------------------------------------------------- */
/*  Startup                                                              */
/* -------------------------------------------------------------------- */

async function start() {
  // 1. Initialise the service registry.
  const serviceCount = initRegistry();
  console.log(`[startup] ${serviceCount} service(s) loaded into registry.`);

  // 2. Check whether Zoekt is reachable.
  const zoekt = await healthCheck();
  if (zoekt.ok) {
    console.log(`[startup] Zoekt is reachable at ${zoekt.host}`);
  } else {
    console.warn(`[startup] Zoekt is NOT reachable at ${zoekt.host} – code search will fail until it is started.`);
  }

  // 3. Start listening.
  app.listen(PORT, () => {
    console.log(`[startup] Universal Search API listening on http://localhost:${PORT}`);
  });
}

start();
