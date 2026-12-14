// Passages recorded in another Chiplog logbook, read from its JSON export
// (`GET /export?format=json`, or a passage file of the USB copy) into the
// bodies `POST /entries` takes (docs/API.md, SPEC §4.15). Pure, so the import
// page's logic is tested under Node: it imports nothing from vendor/.
//
// Each passage comes as `{ label, startTime, body }`.

const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

const TRACK_READINGS = ['sog', 'cog', 'stw', 'heading', 'tws', 'twd', 'aws', 'awa'];
const OBSERVATION_READINGS = [
  ...TRACK_READINGS,
  'depth',
  'pressure',
  'airTemp',
  'waterTemp',
  'tripLog',
  'engineRuntime'
];
const OBSERVATION_REASONS = new Set(['periodic', 'entry_start', 'entry_end', 'event']);
const TANK_FIELDS = ['type', 'id', 'name', 'level', 'volume', 'capacity'];
const BATTERY_FIELDS = ['id', 'name', 'voltage', 'current', 'stateOfCharge', 'temperature'];
const EVENT_FIELDS = ['time', 'type', 'subtype', 'comment', 'payload', 'source', 'clientRef'];
// A correction's payload points at rows of the logbook it was made in: the
// passage comes as corrected, without the means to undo it.
const LEFT_OUT_EVENT_TYPES = new Set(['manual_correction']);

// The fields of `item` the API takes, those present and not null.
function pick(item, fields) {
  return Object.fromEntries(
    fields.filter((field) => item?.[field] != null).map((field) => [field, item[field]])
  );
}

const isPosition = (position) => number(position?.lat) !== null && number(position?.lon) !== null;

function positionOf(position) {
  return isPosition(position) ? { lat: position.lat, lon: position.lon } : null;
}

// A list the export may hold as null: tanks nobody noted.
function listOf(items, fields) {
  return Array.isArray(items) ? items.map((item) => pick(item, fields)) : [];
}

// Keeps what falls within the passage, counting what does not: the logbook
// refuses a passage holding anything outside its bounds, and losing a stray
// point is better than losing the passage.
function within(items, timeOf, start, end, discarded, key) {
  const kept = items.filter((item) => {
    const time = Date.parse(timeOf(item));
    return time >= start && time <= end;
  });
  if (kept.length < items.length) {
    discarded[key] = items.length - kept.length;
  }
  return kept;
}

// An engine or sail period running past the passage is cut at its bounds; one
// wholly outside it is left out.
function clampPeriods(periods, start, end, discarded) {
  const iso = (ms) => new Date(ms).toISOString();
  const kept = [];
  for (const period of periods) {
    const from = Math.max(Date.parse(period.startTime), start);
    const to = Math.min(Date.parse(period.endTime), end);
    if (!(from <= to)) {
      continue;
    }
    const inside = from === Date.parse(period.startTime) && to === Date.parse(period.endTime);
    kept.push(inside ? period : { ...period, startTime: iso(from), endTime: iso(to) });
  }
  if (kept.length < periods.length) {
    discarded.propulsion = periods.length - kept.length;
  }
  return kept;
}

function fromBundle(bundle) {
  const { entry } = bundle;
  const start = Date.parse(entry.startTime);
  const end = Date.parse(entry.endTime);
  const discarded = {};
  const body = {
    startTime: entry.startTime,
    endTime: entry.endTime,
    // A name still pending is only the coordinates: the logbook it goes to names
    // the place itself, from its known places or online.
    ...(entry.startPlaceName && !entry.startPlacePending
      ? { startPlaceName: entry.startPlaceName }
      : {}),
    ...(entry.endPlaceName && !entry.endPlacePending ? { endPlaceName: entry.endPlaceName } : {}),
    ...(number(entry.distance) === null ? {} : { distance: entry.distance }),
    startTanks: listOf(entry.startTanks, TANK_FIELDS),
    endTanks: listOf(entry.endTanks, TANK_FIELDS),
    startBatteries: listOf(entry.startBatteries, BATTERY_FIELDS),
    // A point whose position was discarded as erroneous has nothing left to place it.
    trackPoints: within(
      (bundle.trackPoints ?? []).filter((point) => isPosition(point)),
      (point) => point.time,
      start,
      end,
      discarded,
      'trackPoints'
    ).map((point) => ({
      time: point.time,
      lat: point.lat,
      lon: point.lon,
      ...pick(point, TRACK_READINGS)
    })),
    observations: within(
      (bundle.observations ?? []).filter((observation) =>
        OBSERVATION_REASONS.has(observation.reason)
      ),
      (observation) => observation.time,
      start,
      end,
      discarded,
      'observations'
    ).map((observation) => ({
      time: observation.time,
      reason: observation.reason,
      ...(isPosition(observation.position) ? { position: positionOf(observation.position) } : {}),
      ...pick(observation, OBSERVATION_READINGS)
    })),
    propulsion: clampPeriods(
      (bundle.propulsion ?? [])
        .filter(
          (segment) => segment.endTime && (segment.type === 'engine' || segment.type === 'sail')
        )
        .map((segment) => pick(segment, ['type', 'startTime', 'endTime'])),
      start,
      end,
      discarded
    ),
    events: within(
      (bundle.events ?? []).filter((event) => !LEFT_OUT_EVENT_TYPES.has(event.type)),
      (event) => event.time,
      start,
      end,
      discarded,
      'events'
    ).map((event) => ({
      ...pick(event, EVENT_FIELDS),
      ...(isPosition(event.position) ? { position: positionOf(event.position) } : {})
    })),
    crew: (bundle.crew ?? []).map((member) => pick(member, ['name', 'role']))
  };
  const startPosition = positionOf(entry.startPosition);
  const endPosition = positionOf(entry.endPosition);
  if (startPosition) {
    body.startPosition = startPosition;
  }
  if (endPosition) {
    body.endPosition = endPosition;
  }
  const places = [entry.startPlaceName, entry.endPlaceName].filter(Boolean).join(' → ');
  return {
    label: places ? `${places} (${entry.startTime})` : entry.startTime,
    startTime: entry.startTime,
    body,
    // What was left out for falling outside the passage, by list: { trackPoints: 2 }.
    discarded
  };
}

// The passages of a parsed Chiplog JSON export, oldest first. One still under way
// has no end to import.
export function convertPassageFile(data) {
  if (!Array.isArray(data?.entries)) {
    throw new Error('Not a Chiplog JSON export');
  }
  const bundles = data.entries.filter(
    (bundle) => typeof bundle?.entry?.startTime === 'string' && 'endTime' in (bundle.entry ?? {})
  );
  const finished = bundles.filter((bundle) => typeof bundle.entry.endTime === 'string');
  return {
    passages: finished.map(fromBundle).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    skipped: data.entries.length - finished.length
  };
}
