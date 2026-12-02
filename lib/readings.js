const { withTransaction } = require('./database');
const { rangeWhere, requireEntryRow } = require('./entries');
const { badRequest, conflict, notFound } = require('./errors');
const { distanceBetween } = require('./places');

// Finding and discarding erroneous readings (SPEC §4.19): a sensor glitch such
// as 62 kn of wind on a 20 kn day would otherwise stand as the passage's, and
// the logbook's, record for good.

const KNOT = 1852 / 3600;

// The readings that can be discarded. `key` is the one searched and compared;
// `fields` are discarded together, being worthless without it.
const MEASURES = {
  trueWind: { key: 'tws', fields: ['tws', 'twd'], minDelta: 15 * KNOT },
  apparentWind: { key: 'aws', fields: ['aws', 'awa'], minDelta: 15 * KNOT },
  speed: { key: 'sog', fields: ['sog', 'cog'], minDelta: 5 * KNOT },
  waterSpeed: { key: 'stw', fields: ['stw'], minDelta: 5 * KNOT }
};
const CORRECTABLE = [...Object.keys(MEASURES), 'position'];

// A reading is suspect when it stands both `minDelta` above and at least this
// many times over what was typical around it.
const SPIKE_RATIO = 2;
const TYPICAL_WINDOW_MS = 30 * 60 * 1000;
const MIN_NEIGHBOURS = 5;
// A glitch is brief: what lasts longer is the weather, or the boat, changing.
const MAX_SPIKE_MS = 10 * 60 * 1000;

// A fix is suspect when reaching it, and coming back, takes a speed no passage
// of this boat shows.
const MIN_JUMP_SPEED = 30 * KNOT;
const JUMP_SPEED_RATIO = 3;
const MIN_JUMP_METRES = 100;
const MAX_JUMP_POINTS = 20;

// Every discarded value is kept on the correction's event, which travels with
// the passage to exports and backups: this bounds its size.
const MAX_CORRECTED = 5000;
const MAX_SUSPECTS = 200;

const TRACK_COLUMNS = [
  'time',
  'lat',
  'lon',
  'sog',
  'cog',
  'stw',
  'tws',
  'twd',
  'aws',
  'awa',
  'heading'
];

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// The runs of consecutive outliers in one series, sorted by time.
function findSpikes(series, minDelta) {
  const runs = [];
  let run = null;
  let first = 0;
  let end = 0;
  series.forEach((reading, index) => {
    while (series[first].ms < reading.ms - TYPICAL_WINDOW_MS) {
      first += 1;
    }
    while (end < series.length && series[end].ms <= reading.ms + TYPICAL_WINDOW_MS) {
      end += 1;
    }
    // The typical value is at most `limit` when half of the neighbours are:
    // counting them spares sorting a window for every ordinary reading.
    const limit = Math.min(reading.value - minDelta, reading.value / SPIKE_RATIO);
    let typical = null;
    if (limit >= 0) {
      const sparse = end - first <= MIN_NEIGHBOURS;
      const from = sparse ? 0 : first;
      const to = sparse ? series.length : end;
      let below = 0;
      for (let i = from; i < to; i += 1) {
        if (i !== index && series[i].value <= limit) {
          below += 1;
        }
      }
      const neighbours = to - from - 1;
      if (neighbours >= MIN_NEIGHBOURS && below * 2 > neighbours) {
        typical = median(
          series.slice(from, to).flatMap((other) => (other === reading ? [] : [other.value]))
        );
      }
    }
    if (typical === null) {
      run = null;
      return;
    }
    if (!run) {
      run = { from: reading.time, to: reading.time, count: 0, peak: reading, typical };
      runs.push(run);
    }
    run.to = reading.time;
    run.count += 1;
    if (reading.value > run.peak.value) {
      run.peak = reading;
      run.typical = typical;
    }
  });
  return runs.filter(
    (candidate) => Date.parse(candidate.to) - Date.parse(candidate.from) <= MAX_SPIKE_MS
  );
}

// Runs of fixes the vessel cannot have been at: far from the fix before, with
// the track coming back within reach of it afterwards.
function findJumps(points) {
  if (points.length < 3) {
    return [];
  }
  const speeds = points.flatMap((point) => (isNumber(point.sog) ? [point.sog] : []));
  const limit = Math.max(MIN_JUMP_SPEED, speeds.length > 0 ? JUMP_SPEED_RATIO * median(speeds) : 0);
  const speedBetween = (a, b) =>
    distanceBetween(a, b) / Math.max(1, Math.abs(Date.parse(b.time) - Date.parse(a.time)) / 1000);
  const reachable = (a, b) =>
    distanceBetween(a, b) <= MIN_JUMP_METRES || speedBetween(a, b) <= limit;

  const runs = [];
  const add = (start, stop, anchor) => {
    const bad = points.slice(start, stop);
    const worst = bad.reduce((a, b) => (speedBetween(anchor, b) > speedBetween(anchor, a) ? b : a));
    runs.push({
      from: bad[0].time,
      to: bad[bad.length - 1].time,
      count: bad.length,
      peak: {
        time: worst.time,
        value: speedBetween(anchor, worst),
        lat: worst.lat,
        lon: worst.lon
      },
      typical: null
    });
  };

  let last = 0;
  if (
    !reachable(points[0], points[1]) &&
    !reachable(points[0], points[2]) &&
    reachable(points[1], points[2])
  ) {
    add(0, 1, points[1]);
    last = 1;
  }
  for (let i = last + 1; i < points.length; i += 1) {
    if (reachable(points[last], points[i])) {
      last = i;
      continue;
    }
    let back = i + 1;
    const furthest = Math.min(points.length, i + MAX_JUMP_POINTS + 1);
    while (back < furthest && !reachable(points[last], points[back])) {
      back += 1;
    }
    if (back < furthest) {
      add(i, back, points[last]);
      i = back;
    } else if (i === points.length - 1) {
      add(i, i + 1, points[last]);
    }
    // A track that never comes back moved for good (a gap): carry on from there.
    last = i;
  }
  return runs;
}

function entrySuspects(db, entry) {
  const points = db
    .prepare('SELECT * FROM track_points WHERE entry_id = ? ORDER BY time, id')
    .all(entry.id);
  const observations = db
    .prepare('SELECT * FROM observations WHERE entry_id = ? ORDER BY time, id')
    .all(entry.id);
  const readings = [...points, ...observations].sort((a, b) => a.time.localeCompare(b.time));

  const found = [];
  const add = (measure, run) => {
    const { peak } = run;
    found.push({
      entryId: entry.id,
      startPlaceName: entry.start_place_name,
      endTime: entry.end_time,
      endPlaceName: entry.end_place_name,
      measure,
      from: run.from,
      to: run.to,
      count: run.count,
      time: peak.time,
      value: peak.value,
      typical: run.typical,
      position: isNumber(peak.lat) && isNumber(peak.lon) ? { lat: peak.lat, lon: peak.lon } : null
    });
  };

  for (const [measure, { key, minDelta }] of Object.entries(MEASURES)) {
    const series = readings
      .filter((row) => isNumber(row[key]))
      .map((row) => ({
        time: row.time,
        ms: Date.parse(row.time),
        value: row[key],
        lat: row.lat,
        lon: row.lon
      }));
    findSpikes(series, minDelta).forEach((run) => add(measure, run));
  }
  findJumps(points.filter((point) => isNumber(point.lat) && isNumber(point.lon))).forEach((run) =>
    add('position', run)
  );
  return found.sort((a, b) => a.time.localeCompare(b.time));
}

// Suspect readings of one passage, or of every passage in a date range, newest
// passage first. Only candidates: the crew decides what really is an error.
function findSuspects(db, { entryId, from, to }) {
  let entries;
  if (entryId !== undefined) {
    entries = [requireEntryRow(db, entryId)];
  } else {
    const { where, params } = rangeWhere({ from, to });
    entries = db
      .prepare(`SELECT * FROM log_entries ${where} ORDER BY start_time DESC, id DESC`)
      .all(...params);
  }
  const items = [];
  for (const entry of entries) {
    items.push(...entrySuspects(db, entry));
    if (items.length > MAX_SUSPECTS) {
      return { items: items.slice(0, MAX_SUSPECTS), truncated: true };
    }
  }
  return { items, truncated: false };
}

function trackLength(points) {
  let length = 0;
  for (let i = 1; i < points.length; i += 1) {
    length += distanceBetween(points[i - 1], points[i]);
  }
  return length;
}

const allPoints = (db, entryId) =>
  db.prepare('SELECT * FROM track_points WHERE entry_id = ? ORDER BY time, id').all(entryId);

function addDistance(db, entryId, metres, now) {
  db.prepare(
    'UPDATE log_entries SET distance = MAX(0, distance + ?), updated_at = ? WHERE id = ?'
  ).run(metres, now, entryId);
}

const pick = (row, columns) => Object.fromEntries(columns.map((column) => [column, row[column]]));

// Discards the readings of `measure` taken from `from` to `to` (both included),
// only those over `above` when given: values are blanked, never replaced by
// invented ones. "position" removes the track points themselves and takes their
// detour out of the distance. With `preview`, only says what would go.
function correctReadings(db, entryId, { measure, from, to, above, preview = false }, { now }) {
  if (to < from) {
    throw badRequest('to must not be before from');
  }
  const removing = measure === 'position';
  if (removing && above !== undefined) {
    throw badRequest('above does not apply to positions');
  }
  const { key, fields } = removing ? { key: 'lat', fields: ['lat', 'lon'] } : MEASURES[measure];

  return withTransaction(db, () => {
    requireEntryRow(db, entryId);
    const select = (table) =>
      db
        .prepare(
          `SELECT * FROM ${table}
           WHERE entry_id = ? AND time >= ? AND time <= ? AND ${key} IS NOT NULL
             ${above === undefined ? '' : `AND ${key} > ?`}
           ORDER BY time, id`
        )
        .all(...[entryId, from, to, ...(above === undefined ? [] : [above])]);
    const points = select('track_points');
    const observations = select('observations');
    const corrected = [...points, ...observations];
    const values = removing ? [] : corrected.map((row) => row[key]).filter(isNumber);
    const summary = {
      measure,
      count: corrected.length,
      max: values.length > 0 ? values.reduce((a, b) => Math.max(a, b)) : null
    };
    if (preview) {
      return summary;
    }
    if (corrected.length === 0) {
      throw conflict('nothing_to_correct', 'No reading matches in this period');
    }
    if (corrected.length > MAX_CORRECTED) {
      throw conflict(
        'correction_too_large',
        `${corrected.length} readings match; at most ${MAX_CORRECTED} can be corrected at once`
      );
    }

    let distance = 0;
    if (removing) {
      const gone = new Set(points.map((point) => point.id));
      const all = allPoints(db, entryId);
      distance = trackLength(all) - trackLength(all.filter((point) => !gone.has(point.id)));
      const remove = db.prepare('DELETE FROM track_points WHERE id = ?');
      points.forEach((point) => remove.run(point.id));
    }
    const blank = (table, rows) => {
      const statement = db.prepare(
        `UPDATE ${table} SET ${fields.map((field) => `${field} = NULL`).join(', ')} WHERE id = ?`
      );
      rows.forEach((row) => statement.run(row.id));
    };
    if (!removing) {
      blank('track_points', points);
    }
    blank('observations', observations);
    addDistance(db, entryId, -distance, now);

    const payload = {
      ...summary,
      from: corrected.reduce((a, row) => (row.time < a ? row.time : a), corrected[0].time),
      to: corrected.reduce((a, row) => (row.time > a ? row.time : a), corrected[0].time),
      distance,
      trackPoints: points.map((row) => pick(row, removing ? TRACK_COLUMNS : ['time', ...fields])),
      observations: observations.map((row) => pick(row, ['id', ...fields]))
    };
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO events (entry_id, time, type, subtype, payload, source, created_at)
         VALUES (?, ?, 'manual_correction', 'readings', ?, 'auto', ?)`
      )
      .run(entryId, payload.from, JSON.stringify(payload), now);
    return { ...summary, eventId: Number(lastInsertRowid), distance };
  });
}

// Puts back what a correction discarded, and removes its line from the log.
function revertCorrection(db, eventId, { now }) {
  return withTransaction(db, () => {
    const event = db.prepare('SELECT * FROM events WHERE id = ?').get(eventId);
    if (!event) {
      throw notFound('event', eventId);
    }
    const payload = event.payload === null ? null : JSON.parse(event.payload);
    if (
      event.type !== 'manual_correction' ||
      event.subtype !== 'readings' ||
      !CORRECTABLE.includes(payload?.measure) ||
      !Array.isArray(payload.trackPoints) ||
      !Array.isArray(payload.observations)
    ) {
      throw conflict('not_revertible', `Event ${eventId} is not a correction that can be undone`);
    }
    const entryId = event.entry_id;
    const removing = payload.measure === 'position';
    const fields = removing ? ['lat', 'lon'] : MEASURES[payload.measure].fields;
    // A value is only put back where it is still blank.
    const restore = (table, match) =>
      db.prepare(
        `UPDATE ${table} SET ${fields.map((field) => `${field} = COALESCE(${field}, ?)`).join(', ')}
         WHERE entry_id = ? AND ${match} = ?`
      );

    let distance = 0;
    if (removing) {
      const before = trackLength(allPoints(db, entryId));
      const present = db.prepare('SELECT 1 FROM track_points WHERE entry_id = ? AND time = ?');
      const insert = db.prepare(
        `INSERT INTO track_points (entry_id, ${TRACK_COLUMNS.join(', ')})
         VALUES (?, ${TRACK_COLUMNS.map(() => '?').join(', ')})`
      );
      for (const point of payload.trackPoints) {
        if (!present.get(entryId, point.time)) {
          insert.run(entryId, ...TRACK_COLUMNS.map((column) => point[column] ?? null));
        }
      }
      distance = trackLength(allPoints(db, entryId)) - before;
    } else {
      const update = restore('track_points', 'time');
      for (const point of payload.trackPoints) {
        const { changes } = update.run(
          ...fields.map((field) => point[field] ?? null),
          entryId,
          point.time
        );
        if (changes === 0) {
          throw conflict(
            'revert_blocked',
            'Some of these track points have been removed since: undo that correction first'
          );
        }
      }
    }
    const update = restore('observations', 'id');
    for (const observation of payload.observations) {
      update.run(...fields.map((field) => observation[field] ?? null), entryId, observation.id);
    }
    db.prepare('DELETE FROM events WHERE id = ?').run(eventId);
    addDistance(db, entryId, distance, now);
  });
}

module.exports = { findSuspects, correctReadings, revertCorrection, CORRECTABLE, MAX_CORRECTED };
