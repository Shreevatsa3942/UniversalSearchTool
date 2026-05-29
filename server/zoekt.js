/**
 * Zoekt REST API client.
 *
 * Communicates with a running Zoekt web-server and returns clean,
 * normalised search results.
 */

const ZOEKT_HOST = process.env.ZOEKT_HOST || 'http://localhost:6070';
const REQUEST_TIMEOUT_MS = 5_000;

/* -------------------------------------------------------------------- */
/*  Query builder                                                        */
/* -------------------------------------------------------------------- */

/**
 * Build a Zoekt query string from a base query and optional filters.
 *
 * @param {string} query          – The raw search text.
 * @param {object} [options]
 * @param {string} [options.repos]     – Repository filter pattern.
 * @param {string} [options.files]     – File path filter pattern.
 * @param {string} [options.language]  – Language filter.
 * @returns {string} Zoekt-compatible query string.
 */
function buildQuery(query, { repos, files, language } = {}) {
  const parts = [];

  if (repos) {
    parts.push(`repo:${repos}`);
  }
  if (files) {
    parts.push(`file:${files}`);
  }
  if (language) {
    parts.push(`lang:${language}`);
  }

  parts.push(query);
  return parts.join(' ');
}

/* -------------------------------------------------------------------- */
/*  Response transformer                                                 */
/* -------------------------------------------------------------------- */

/**
 * Transform the raw Zoekt API response into our clean format.
 *
 * @param {object} raw        – Raw JSON body from Zoekt.
 * @param {number} duration   – Elapsed request time in ms.
 * @returns {{ results: object[], totalCount: number, duration: number }}
 */
function transformResponse(raw, duration) {
  const fileMatches = raw?.Result?.FileMatches ?? [];
  const totalCount = raw?.Result?.MatchCount ?? fileMatches.length;

  const results = fileMatches.map((fm) => {
    const repo = fm.Repository || '';
    const fileName = fm.FileName || '';
    const language = fm.Language || '';

    // Build line-level matches from ChunkMatches (Zoekt v2 format) or
    // fall back to LineMatches (Zoekt v1 format).
    const lines = [];

    if (fm.ChunkMatches) {
      for (const chunk of fm.ChunkMatches) {
        const contentLines = (chunk.Content || '').split('\n');
        const startLine = chunk.ContentStart?.LineNumber ?? 0;

        // Determine which lines within the chunk are actual matches.
        const matchedLineSet = new Set();
        if (chunk.Ranges) {
          for (const range of chunk.Ranges) {
            const from = range.Start?.LineNumber ?? 0;
            const to = range.End?.LineNumber ?? from;
            for (let l = from; l <= to; l++) {
              matchedLineSet.add(l);
            }
          }
        }

        contentLines.forEach((content, idx) => {
          if (content === '' && idx === contentLines.length - 1) return; // trailing newline artefact
          const lineNumber = startLine + idx;
          lines.push({
            lineNumber,
            content,
            isMatch: matchedLineSet.has(lineNumber),
          });
        });
      }
    } else if (fm.LineMatches) {
      for (const lm of fm.LineMatches) {
        lines.push({
          lineNumber: lm.LineNumber ?? 0,
          content: lm.Line || '',
          isMatch: true,
        });
      }
    }

    // Construct a best-effort GitHub URL.
    const repoPath = repo.replace(/^github\.com\//, '');
    const url = repo.startsWith('github.com')
      ? `https://github.com/${repoPath}/blob/main/${fileName}`
      : '';

    return { repo, file: fileName, language, lines, url };
  });

  return { results, totalCount, duration };
}

/* -------------------------------------------------------------------- */
/*  Public API                                                           */
/* -------------------------------------------------------------------- */

/**
 * Search code via the Zoekt REST API.
 *
 * @param {string} query              – Search query text.
 * @param {object} [options]
 * @param {string} [options.repos]         – Repository filter.
 * @param {string} [options.files]         – File path filter.
 * @param {string} [options.language]      – Language filter.
 * @param {number} [options.maxResults=50] – Maximum matches to display.
 * @returns {Promise<{ results: object[], totalCount: number, duration: number }>}
 */
async function searchCode(query, options = {}) {
  const { repos, files, language, maxResults = 50 } = options;
  const zoektQuery = buildQuery(query, { repos, files, language });

  const body = JSON.stringify({
    Q: zoektQuery,
    Opts: {
      NumContextLines: 2,
      MaxMatchDisplayCount: maxResults,
    },
  });

  const start = Date.now();

  try {
    const response = await fetch(`${ZOEKT_HOST}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Zoekt returned HTTP ${response.status}: ${response.statusText}`);
    }

    const raw = await response.json();
    const duration = Date.now() - start;

    return transformResponse(raw, duration);
  } catch (err) {
    // Provide friendlier messages for common failure modes.
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new Error(`Zoekt request timed out after ${REQUEST_TIMEOUT_MS}ms`);
    }
    if (err.cause?.code === 'ECONNREFUSED') {
      throw new Error(
        `Cannot connect to Zoekt at ${ZOEKT_HOST} – is the server running?`,
      );
    }
    throw new Error(`Zoekt search failed: ${err.message}`);
  }
}

/**
 * Lightweight health-check: pings the Zoekt server.
 *
 * @returns {Promise<{ ok: boolean, host: string, error?: string }>}
 */
async function healthCheck() {
  try {
    const response = await fetch(`${ZOEKT_HOST}/`, {
      method: 'GET',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    return { ok: response.ok, host: ZOEKT_HOST };
  } catch (err) {
    return {
      ok: false,
      host: ZOEKT_HOST,
      error: err.message,
    };
  }
}

export { searchCode, healthCheck };
