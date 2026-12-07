const { cellBounds, nextPendingArea, saveArea } = require('./landmarks');

// Fills the gazetteer of amers (SPEC §4.13) from OpenStreetMap, one area at a
// time, on the same pattern as place names and the forecasts: `resolveNext()`
// does at most one request and says when the next is due. Offline is the
// normal state at sea, so a failure is retried patiently; an area already
// fetched is never asked for again.

const LANDMARK_DEFAULTS = {
  landmarksEnabled: true,
  landmarksCacheEnabled: true,
  overpassUrl: 'https://overpass-api.de/api/interpreter'
};

// The shared cache of the cells already fetched (SPEC §4.13), asked before
// Overpass. Its address is not a setting: it is a service of the project, and
// a self-hosted Overpass is what `overpassUrl` is for.
const LANDMARK_CACHE_URL = 'https://landmarks.chiplog.boats';

const METRES_PER_NM = 1852;

// Overpass is a shared, often busy service: ask it for one area at a time and
// leave room between requests.
const QUERY_TIMEOUT_S = 60;
const REQUEST_TIMEOUT_MS = 90 * 1000;
const NEXT_FETCH_MS = 10 * 1000;
const IDLE_MS = 5 * 60 * 1000;
// The cache is a plain file per cell, quick to answer or not at all; and an
// area it holds costs it nothing, so the next one can follow soon.
const CACHE_TIMEOUT_MS = 10 * 1000;
const NEXT_CACHED_MS = 2 * 1000;
const CACHE_RETRY_MS = 60 * 60 * 1000;
const FIRST_RETRY_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

// What counts as an amer, in OpenStreetMap's tags. Deliberately narrow: the
// lateral and cardinal marks of a channel are named "6 c" or "L1" on the
// chart, which says nothing in a logbook, so only the features a position is
// traditionally read against are kept.
const SEAMARK_TYPES = [
  'light_major',
  'light_minor',
  'light_vessel',
  'landmark',
  'harbour',
  'beacon_isolated_danger',
  'beacon_safe_water'
];

function kindOf(tags) {
  const seamark = tags['seamark:type'];
  if (tags.man_made === 'lighthouse' || seamark === 'light_major' || seamark === 'light_vessel') {
    return 'lighthouse';
  }
  if (seamark === 'light_minor') {
    return 'light';
  }
  if (tags.natural === 'cape') {
    return 'cape';
  }
  if (seamark === 'landmark') {
    return 'landmark';
  }
  if (seamark === 'beacon_isolated_danger' || seamark === 'beacon_safe_water') {
    return 'beacon';
  }
  if (seamark === 'harbour' || tags.leisure === 'marina') {
    return 'harbour';
  }
  return null;
}

// A sectored light carries one range per sector ("seamark:light:2:range"); the
// greatest is how far the light is seen at all.
function lightRangeOf(tags) {
  const ranges = Object.entries(tags)
    .filter(([key]) => /^seamark:light(:\d+)?:range$/.test(key))
    .map(([, value]) => Number.parseFloat(value))
    .filter((range) => Number.isFinite(range) && range > 0);
  return ranges.length === 0 ? null : Math.max(...ranges) * METRES_PER_NM;
}

// The name the crew would use: OpenStreetMap's own ("Phare du Cap-Ferret")
// rather than the chart's abbreviation in `seamark:name` ("Cap Ferret").
// A feature with neither is not an amer anyone can be told about.
function landmarkFrom(element) {
  const tags = element.tags ?? {};
  const name = (tags.name ?? tags['seamark:name'] ?? '').trim();
  const kind = kindOf(tags);
  // Ways and relations -- a lighthouse drawn as a building, a harbour as an
  // area -- are asked for with their centre.
  const position = element.type === 'node' ? element : element.center;
  if (name === '' || !kind || !position) {
    return null;
  }
  return {
    osmType: element.type,
    osmId: element.id,
    name,
    kind,
    lat: position.lat,
    lon: position.lon,
    lightRange: lightRangeOf(tags)
  };
}

function parseElements(elements = []) {
  return elements.map(landmarkFrom).filter(Boolean);
}

const CACHE_KINDS = new Set(['lighthouse', 'light', 'cape', 'landmark', 'beacon', 'harbour']);
const OSM_TYPES = new Set(['node', 'way', 'relation']);

// What the cache says of a cell, or null when it is not an answer to use: a
// cell is only recorded as covered on a well-formed list, since a covered cell
// is never asked for again.
function parseCached(body) {
  if (!Array.isArray(body?.landmarks)) {
    return null;
  }
  const landmarks = [];
  for (const one of body.landmarks) {
    const valid =
      OSM_TYPES.has(one?.osmType) &&
      Number.isSafeInteger(one.osmId) &&
      typeof one.name === 'string' &&
      one.name.trim() !== '' &&
      CACHE_KINDS.has(one.kind) &&
      Number.isFinite(one.lat) &&
      Math.abs(one.lat) <= 90 &&
      Number.isFinite(one.lon) &&
      Math.abs(one.lon) <= 180 &&
      (one.lightRange === null || (Number.isFinite(one.lightRange) && one.lightRange > 0));
    if (!valid) {
      return null;
    }
    landmarks.push({
      osmType: one.osmType,
      osmId: one.osmId,
      name: one.name.trim(),
      kind: one.kind,
      lat: one.lat,
      lon: one.lon,
      lightRange: one.lightRange
    });
  }
  return landmarks;
}

function overpassQuery({ south, west, north, east }) {
  const box = `(${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)})`;
  return [
    `[out:json][timeout:${QUERY_TIMEOUT_S}];`,
    '(',
    `  nwr["man_made"="lighthouse"]${box};`,
    `  nwr["seamark:type"~"^(${SEAMARK_TYPES.join('|')})$"]${box};`,
    `  nwr["natural"="cape"]${box};`,
    `  nwr["leisure"="marina"]${box};`,
    ');',
    'out tags center;'
  ].join('\n');
}

function createLandmarkFinder({
  db,
  settings,
  userAgent,
  fetch = globalThis.fetch,
  now = () => Date.now()
}) {
  const stopping = new AbortController();
  let failures = 0;
  let cacheRetryAt = 0;

  // The shared cache, asked for the cell's two indexes and nothing else: no
  // token, no logbook identity. `null` is "not there, ask Overpass" -- a cell
  // it does not hold (404), an answer that makes no sense, or a service out of
  // reach, which is then left alone for an hour rather than waited on at every
  // area, since being offline is the normal state at sea.
  async function lookupCache({ cellLat, cellLon }) {
    if (settings.landmarksCacheEnabled === false || now() < cacheRetryAt) {
      return null;
    }
    try {
      const response = await fetch(`${LANDMARK_CACHE_URL}/v1/landmarks/${cellLat}/${cellLon}`, {
        headers: { 'User-Agent': userAgent, Accept: 'application/json' },
        signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(CACHE_TIMEOUT_MS)])
      });
      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw new Error(`the cache answered HTTP ${response.status}`);
      }
      return parseCached(await response.json());
    } catch {
      if (!stopping.signal.aborted) {
        cacheRetryAt = now() + CACHE_RETRY_MS;
      }
      return null;
    }
  }

  // Overpass reports a busy dispatcher or a query timeout in the body, with
  // HTTP 200 -- as an HTML page, or as a "remark" beside empty elements. Both
  // mean "ask again later", not "there is nothing there".
  async function lookup(cell) {
    const response = await fetch(settings.overpassUrl, {
      method: 'POST',
      headers: {
        'User-Agent': userAgent,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ data: overpassQuery(cellBounds(cell)) }).toString(),
      signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    });
    if (response.status === 429 || response.status === 504 || response.status >= 500) {
      throw new Error(`Overpass answered HTTP ${response.status}`);
    }
    if (!response.ok) {
      return null;
    }
    let result;
    try {
      result = await response.json();
    } catch {
      throw new Error('Overpass answered something other than JSON');
    }
    if (typeof result?.remark === 'string' && /error|timeout/i.test(result.remark)) {
      throw new Error(`Overpass reported: ${result.remark}`);
    }
    return Array.isArray(result?.elements) ? result.elements : [];
  }

  return {
    async resolveNext() {
      if (!settings.landmarksEnabled) {
        return { outcome: 'disabled', retryInMs: IDLE_MS };
      }
      const pending = nextPendingArea(db);
      if (!pending) {
        failures = 0;
        return { outcome: 'idle', retryInMs: IDLE_MS };
      }

      const cached = await lookupCache(pending.cell);
      if (stopping.signal.aborted) {
        return { outcome: 'stopped' };
      }
      if (cached) {
        failures = 0;
        saveArea(db, pending.cell, cached, new Date().toISOString());
        return {
          outcome: 'cached',
          count: cached.length,
          areasLeft: pending.remaining - 1,
          retryInMs: NEXT_CACHED_MS
        };
      }

      let elements;
      try {
        elements = await lookup(pending.cell);
      } catch (error) {
        if (stopping.signal.aborted) {
          return { outcome: 'stopped' };
        }
        failures += 1;
        return {
          outcome: 'failed',
          error,
          retryInMs: Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS)
        };
      }
      if (stopping.signal.aborted) {
        return { outcome: 'stopped' };
      }
      failures = 0;

      // A refusal Overpass will not answer differently (a rejected query) is
      // final for this area: record it as covered rather than blocking every
      // other one behind it.
      const landmarks = elements === null ? [] : parseElements(elements);
      saveArea(db, pending.cell, landmarks, new Date().toISOString());
      return {
        outcome: elements === null ? 'refused' : 'fetched',
        count: landmarks.length,
        areasLeft: pending.remaining - 1,
        // Whatever is left to cover waits for the next slot: Overpass is not a
        // service to run through as fast as it will answer.
        retryInMs: NEXT_FETCH_MS
      };
    },

    stop() {
      stopping.abort();
    }
  };
}

module.exports = {
  createLandmarkFinder,
  kindOf,
  landmarkFrom,
  lightRangeOf,
  overpassQuery,
  parseCached,
  parseElements,
  LANDMARK_CACHE_URL,
  LANDMARK_DEFAULTS
};
