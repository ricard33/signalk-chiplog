const { withTransaction } = require('./database');
const { distanceBetween, findNearestPlace } = require('./places');

const GEOCODING_DEFAULTS = {
  geocodingEnabled: true,
  geocodingUrl: 'https://nominatim.openstreetmap.org'
};

const REQUEST_TIMEOUT_MS = 10 * 1000;
// Nominatim's usage policy allows at most one request per second.
const NEXT_LOOKUP_MS = 2 * 1000;
// Between the two requests that name one position.
const BETWEEN_REQUESTS_MS = 1100;
const IDLE_MS = 60 * 1000;
// Offline is the normal state at sea; retry patiently rather than hammering.
const FIRST_RETRY_MS = 5 * 60 * 1000;
const MAX_RETRY_MS = 60 * 60 * 1000;

const HARBOUR_TYPES = new Set(['marina', 'harbour', 'port']);
const SETTLEMENT_KEYS = [
  'city',
  'town',
  'village',
  'hamlet',
  'isolated_dwelling',
  'locality',
  'island',
  'municipality'
];
const DISTRICT_KEYS = ['quarter', 'suburb', 'neighbourhood', 'city_district'];

function coordinatesName({ lat, lon }) {
  const latitude = `${Math.abs(lat).toFixed(4)}${lat >= 0 ? 'N' : 'S'}`;
  const longitude = `${Math.abs(lon).toFixed(4)}${lon >= 0 ? 'E' : 'W'}`;
  return `${latitude} ${longitude}`;
}

// Name for a departure or arrival as it happens: a known place, or failing
// that a name from coordinates left pending until geocoding answers.
function initialPlaceName(db, position, radius) {
  if (!position) {
    return { id: null, name: null, pending: 0 };
  }
  const place = findNearestPlace(db, position, radius);
  return place
    ? { id: place.id, name: place.name, pending: 0 }
    : { id: null, name: coordinatesName(position), pending: 1 };
}

// Near a marina Nominatim tends to answer with the quay's road, and at sea with
// a bare administrative boundary: neither is a logbook place name. The
// settlement, with its district when there is one, is. Where there is no
// settlement but a district -- Puerto Rico's barrios, under a municipality
// Nominatim calls a county -- the two together are. A county with no district
// is only ever a département or the like: no place name.
function pickName(result) {
  if (result.name && HARBOUR_TYPES.has(result.type)) {
    return result.name;
  }
  const address = result.address ?? {};
  const district = DISTRICT_KEYS.map((key) => address[key]).find(Boolean);
  const settlement = SETTLEMENT_KEYS.map((key) => address[key]).find(Boolean) ?? address.county;
  if (!settlement) {
    return district ?? null;
  }
  if (!district) {
    return settlement === address.county ? null : settlement;
  }
  return district !== settlement ? `${settlement} (${district})` : settlement;
}

// A town or village is named as such even when an islet lies off it.
function hasSettlement(result) {
  const address = result?.address ?? {};
  return SETTLEMENT_KEYS.some((key) => address[key]);
}

// An anchorage is named for its bay, not for the town the bay belongs to: Francis Bay and Coral
// Bay on St John are a few miles apart. Nominatim's natural layer answers with the nearest bay,
// however far; one only counts when the boat was in it -- close to its centre, and not so large
// that it names a whole gulf.
const BAY_TYPES = new Set(['bay', 'cove']);
const MAX_BAY_DISTANCE_METRES = 2000;
const MAX_BAY_SPAN_DEGREES = 0.1;

function pickBay(result, position) {
  if (!result?.name || result.category !== 'natural' || !BAY_TYPES.has(result.type)) {
    return null;
  }
  const centre = { lat: Number(result.lat), lon: Number(result.lon) };
  if (
    !Number.isFinite(centre.lat) ||
    !Number.isFinite(centre.lon) ||
    distanceBetween(position, centre) > MAX_BAY_DISTANCE_METRES
  ) {
    return null;
  }
  const [south, north, west, east] = (result.boundingbox ?? []).map(Number);
  if (
    Number.isFinite(south + north + west + east) &&
    (north - south > MAX_BAY_SPAN_DEGREES || east - west > MAX_BAY_SPAN_DEGREES)
  ) {
    return null;
  }
  return result.name;
}

// Anchored off an islet, Nominatim's reverse lookup answers with nothing nearer than the state or
// a barrio: it never returns an island, even from the middle of one. Its search does, by
// type within a box around the boat ("island", then "islet" when no island will do). An island is
// the place name when the boat lies within 1 km of it -- of its outline's bounding box, or of the
// point when it is mapped as one -- and it is small: Puerto Rico, Ré or St John name nothing.
const ISLAND_TYPES = new Set(['island', 'islet']);
const MAX_ISLAND_DISTANCE_METRES = 1000;
const MAX_ISLAND_SPAN_DEGREES = 0.05;
// Half the side of the search box: an island that counts lies within it.
const ISLAND_SEARCH_DEGREES = 0.03;

function distanceToIsland(result, position) {
  const centre = { lat: Number(result.lat), lon: Number(result.lon) };
  if (!Number.isFinite(centre.lat) || !Number.isFinite(centre.lon)) {
    return Infinity;
  }
  // A point carries a bounding box Nominatim makes up around it, not the island's.
  const [south, north, west, east] = (result.boundingbox ?? []).map(Number);
  if (result.osm_type === 'node' || !Number.isFinite(south + north + west + east)) {
    return distanceBetween(position, centre);
  }
  if (north - south > MAX_ISLAND_SPAN_DEGREES || east - west > MAX_ISLAND_SPAN_DEGREES) {
    return Infinity;
  }
  const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
  return distanceBetween(position, {
    lat: clamp(position.lat, south, north),
    lon: clamp(position.lon, west, east)
  });
}

// The nearest island a search answered with that the boat was at, or null.
function pickIsland(results, position) {
  if (!Array.isArray(results)) {
    return null;
  }
  const islands = results
    .filter(
      (result) => result?.name && result.category === 'place' && ISLAND_TYPES.has(result.type)
    )
    .map((result) => ({ name: result.name, distance: distanceToIsland(result, position) }))
    .filter(({ distance }) => distance <= MAX_ISLAND_DISTANCE_METRES)
    .sort((a, b) => a.distance - b.distance);
  return islands[0]?.name ?? null;
}

// The country as an upper-case ISO 3166-1 alpha-2 code, which Nominatim gives in
// lower case. Null when the position has none, as at sea.
function pickCountry(result) {
  const code = result?.address?.country_code;
  return typeof code === 'string' && /^[a-z]{2}$/i.test(code) ? code.toUpperCase() : null;
}

// Country level for a place asked about only for its country: the answer to a
// position in a marina at street level would be the same, at more cost to
// Nominatim's own lookup.
const COUNTRY_ZOOM = 3;
const NAME_ZOOM = 17;

function createPlaceNamer({
  db,
  settings,
  userAgent,
  fetch = globalThis.fetch,
  wait = (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    })
}) {
  const stopping = new AbortController();
  let failures = 0;

  function nextPending() {
    return db
      .prepare(
        `SELECT id, 'start' AS side, start_lat AS lat, start_lon AS lon FROM log_entries
         WHERE start_place_pending = 1 AND start_lat IS NOT NULL
         UNION ALL
         SELECT id, 'end' AS side, end_lat AS lat, end_lon AS lon FROM log_entries
         WHERE end_place_pending = 1 AND end_lat IS NOT NULL
         ORDER BY id DESC, side DESC
         LIMIT 1`
      )
      .get();
  }

  // Only a name still pending for the position that was looked up is replaced:
  // a name typed, or a position corrected, while the lookup was out stays.
  function settle({ id, side, lat, lon }, place) {
    const prefix = side === 'start' ? 'start' : 'end';
    const stillAsLookedUp = `id = ? AND ${prefix}_place_pending = 1 AND ${prefix}_lat = ? AND ${prefix}_lon = ?`;
    if (place) {
      db.prepare(
        `UPDATE log_entries
         SET ${prefix}_place_name = ?, ${prefix}_place_id = ?, ${prefix}_place_pending = 0
         WHERE ${stillAsLookedUp}`
      ).run(place.name, place.id, id, lat, lon);
    } else {
      db.prepare(`UPDATE log_entries SET ${prefix}_place_pending = 0 WHERE ${stillAsLookedUp}`).run(
        id,
        lat,
        lon
      );
    }
  }

  // The places table is the geocoding cache: the next departure or arrival
  // within the radius is named from it, with no request.
  function rememberGeocoded(name, { lat, lon }, countryCode) {
    const now = new Date().toISOString();
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO places (name, lat, lon, source, country_code, country_checked, created_at, updated_at)
         VALUES (?, ?, ?, 'geocoding', ?, 1, ?, ?)`
      )
      .run(name, lat, lon, countryCode, now, now);
    return { id: Number(lastInsertRowid), name };
  }

  // A place added by hand, or one saved before countries were recorded, has
  // not been asked about yet.
  function nextPlaceWithoutCountry() {
    return db
      .prepare('SELECT id, lat, lon FROM places WHERE country_checked = 0 ORDER BY id DESC LIMIT 1')
      .get();
  }

  // Only a place whose country has not been set since is filled in, so a
  // lookup that was out while the place was deleted or corrected changes nothing.
  function settleCountry({ id }, countryCode) {
    db.prepare(
      'UPDATE places SET country_code = ?, country_checked = 1 WHERE id = ? AND country_checked = 0'
    ).run(countryCode, id);
  }

  // The raw answer, or null when Nominatim has nothing for the position.
  async function lookup({ lat, lon }, zoom, layer = null) {
    return request('reverse', {
      lat: String(lat),
      lon: String(lon),
      zoom: String(zoom),
      addressdetails: '1',
      ...(layer ? { layer } : {})
    });
  }

  // The islands, or islets, Nominatim knows of in a box around the position.
  async function searchIslands({ lat, lon }, type) {
    const dLat = ISLAND_SEARCH_DEGREES;
    const dLon = ISLAND_SEARCH_DEGREES / Math.max(Math.cos((lat * Math.PI) / 180), 0.1);
    return request('search', {
      q: type,
      viewbox: [lon - dLon, lat + dLat, lon + dLon, lat - dLat].join(','),
      bounded: '1',
      limit: '20'
    });
  }

  async function request(endpoint, params) {
    const base = settings.geocodingUrl.endsWith('/')
      ? settings.geocodingUrl
      : `${settings.geocodingUrl}/`;
    const url = new URL(endpoint, base);
    url.searchParams.set('format', 'jsonv2');
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }

    const response = await fetch(url, {
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      signal: AbortSignal.any([stopping.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    });
    // Rate limiting, server trouble or a refused client are worth retrying
    // later; anything else about this position is a final answer.
    if (
      response.status === 401 ||
      response.status === 403 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      throw new Error(`Geocoding service answered HTTP ${response.status}`);
    }
    if (!response.ok) {
      return null;
    }
    const result = await response.json();
    return result.error ? null : result;
  }

  // What the caller does with a lookup that could not be made or was
  // interrupted; shared by naming and country lookups.
  function failure(error) {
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

  async function resolveCountry(place) {
    let result;
    try {
      result = await lookup(place, COUNTRY_ZOOM);
    } catch (error) {
      return failure(error);
    }
    if (stopping.signal.aborted) {
      return { outcome: 'stopped' };
    }
    failures = 0;
    settleCountry(place, pickCountry(result));
    return { outcome: 'country', retryInMs: NEXT_LOOKUP_MS };
  }

  return {
    async resolveNext() {
      if (!settings.geocodingEnabled) {
        return { outcome: 'disabled', retryInMs: IDLE_MS };
      }
      const pending = nextPending();
      if (!pending) {
        const unchecked = nextPlaceWithoutCountry();
        return unchecked ? resolveCountry(unchecked) : { outcome: 'idle', retryInMs: IDLE_MS };
      }

      // A lookup for a nearby departure or arrival may already have named it.
      const known = findNearestPlace(db, pending, settings.placeMatchRadius);
      if (known) {
        settle(pending, known);
        return { outcome: 'known', retryInMs: 0 };
      }

      let result;
      try {
        result = await lookup(pending, NAME_ZOOM);
      } catch (error) {
        return failure(error);
      }
      if (stopping.signal.aborted) {
        return { outcome: 'stopped' };
      }
      failures = 0;

      // A marina or harbour is the place; anywhere else the bay the boat is in, else -- away from
      // any settlement -- the island it lies at, else the settlement or district. Each is asked
      // for only when the one before found nothing.
      let name = null;
      if (result?.name && HARBOUR_TYPES.has(result.type)) {
        name = result.name;
      } else {
        const lookups = [async () => pickBay(await lookup(pending, NAME_ZOOM, 'natural'), pending)];
        if (!hasSettlement(result)) {
          lookups.push(
            async () => pickIsland(await searchIslands(pending, 'island'), pending),
            async () => pickIsland(await searchIslands(pending, 'islet'), pending)
          );
        }
        for (const next of lookups) {
          await wait(BETWEEN_REQUESTS_MS, stopping.signal);
          try {
            name = await next();
          } catch (error) {
            return failure(error);
          }
          if (stopping.signal.aborted) {
            return { outcome: 'stopped' };
          }
          if (name) {
            break;
          }
        }
        name = name ?? (result ? pickName(result) : null);
      }
      if (!name) {
        settle(pending, null);
        return { outcome: 'no_result', retryInMs: NEXT_LOOKUP_MS };
      }
      withTransaction(db, () => {
        const place =
          findNearestPlace(db, pending, settings.placeMatchRadius) ??
          rememberGeocoded(name, pending, pickCountry(result));
        settle(pending, place);
      });
      return { outcome: 'resolved', name, retryInMs: NEXT_LOOKUP_MS };
    },

    stop() {
      stopping.abort();
    }
  };
}

module.exports = {
  coordinatesName,
  initialPlaceName,
  pickName,
  pickBay,
  pickIsland,
  createPlaceNamer,
  GEOCODING_DEFAULTS
};
