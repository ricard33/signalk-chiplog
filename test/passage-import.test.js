const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { describe, it, before, beforeEach, afterEach } = require('node:test');
const { at, insertEntry, startServer } = require('./helpers');

const START = { lat: 46.1466, lon: -1.1686 };
const END = { lat: 46.2044, lon: -1.3647 };

// A passage with nothing but its bounds, for the ones only their dates matter to.
const bare = (startHours, endHours) =>
  passage({
    startTime: at(startHours),
    endTime: at(endHours),
    trackPoints: [],
    observations: [],
    propulsion: []
  });

function passage(overrides = {}) {
  return {
    startTime: at(0),
    endTime: at(2),
    startPosition: START,
    endPosition: END,
    startPlaceName: 'La Rochelle',
    endPlaceName: 'Saint-Martin',
    trackPoints: [
      { time: at(0), lat: START.lat, lon: START.lon, sog: 2, cog: 1, tws: 6, twd: 2 },
      { time: at(1), lat: 46.17, lon: -1.25, sog: 3 },
      { time: at(2), lat: END.lat, lon: END.lon, sog: 0 }
    ],
    observations: [
      { time: at(0), reason: 'entry_start', position: START, sog: 2, airTemp: 295, depth: null },
      { time: at(2), reason: 'entry_end', position: END, waterTemp: 290 }
    ],
    startTanks: [{ type: 'fuel', id: '0', level: 0.95 }],
    startBatteries: [{ id: 'house', voltage: 13.3, stateOfCharge: 0.6 }],
    propulsion: [
      { type: 'engine', startTime: at(0), endTime: at(0.5) },
      { type: 'sail', startTime: at(0.5), endTime: at(2) }
    ],
    ...overrides
  };
}

describe('POST /entries', () => {
  let ctx;

  beforeEach(async () => {
    ctx = await startServer();
  });

  afterEach(() => ctx.close());

  it('adds a closed passage with its track, readings and engine/sail periods', async () => {
    const { status, body } = await ctx.request('POST', '/entries', passage());

    assert.equal(status, 201);
    assert.equal(body.state, 'closed');
    assert.equal(body.startTime, at(0));
    assert.equal(body.endTime, at(2));
    assert.equal(body.startPlaceName, 'La Rochelle');
    assert.equal(body.endPlaceName, 'Saint-Martin');
    assert.equal(body.startPlacePending, false);
    assert.equal(body.engineDuration, 1800);
    assert.equal(body.sailDuration, 5400);
    assert.equal(body.maxSpeed, 3);
    assert.deepEqual(body.startTanks, [{ type: 'fuel', id: '0', level: 0.95 }]);
    assert.deepEqual(body.startBatteries, [{ id: 'house', voltage: 13.3, stateOfCharge: 0.6 }]);
    assert.deepEqual(body.counts, { trackPoints: 3, observations: 2, events: 0 });
    // Sum over the track, as for a passage logged live: about 16 km here.
    assert.ok(body.distance > 16000 && body.distance < 17000, `distance ${body.distance}`);

    const { body: observations } = await ctx.request('GET', `/entries/${body.id}/observations`);
    assert.equal(observations.items[0].airTemp, 295);
    assert.equal(observations.items[1].waterTemp, 290);
    assert.equal(observations.items[1].reason, 'entry_end');
    assert.deepEqual(observations.items[0].position, START);
  });

  it('uses the distance it is given', async () => {
    const { body } = await ctx.request('POST', '/entries', passage({ distance: 12345 }));

    assert.equal(body.distance, 12345);
  });

  it('turns the names into places, and reuses them for the next passage', async () => {
    await ctx.request('POST', '/entries', passage());
    const { body: second } = await ctx.request('POST', '/entries', {
      ...bare(3, 5),
      startPlaceName: 'Marina'
    });

    const { body: places } = await ctx.request('GET', '/places');
    assert.deepEqual(places.items.map((place) => place.name).sort(), [
      'La Rochelle',
      'Saint-Martin'
    ]);
    assert.ok(places.items.every((place) => place.source === 'manual'));
    // Named as the source says, but tied to the place already there.
    assert.equal(second.startPlaceName, 'Marina');
    assert.equal(second.startPlaceId, places.items.find((p) => p.name === 'La Rochelle').id);
  });

  it('takes a place of the same name a little further off for the same place', async () => {
    await ctx.request('POST', '/entries', passage());

    // About 400 m from La Rochelle, past the 200 m radius: same name, same place.
    const { body } = await ctx.request('POST', '/entries', {
      ...bare(3, 5),
      startPosition: { lat: START.lat + 0.0036, lon: START.lon },
      startPlaceName: 'la rochelle'
    });

    const { body: places } = await ctx.request('GET', '/places');
    assert.equal(places.total, 2);
    assert.equal(body.startPlaceId, places.items.find((p) => p.name === 'La Rochelle').id);
  });

  it('does not take a place of the same name further than 500 m for the same place', async () => {
    await ctx.request('POST', '/entries', passage());

    // About 600 m off.
    await ctx.request('POST', '/entries', {
      ...bare(3, 5),
      startPosition: { lat: START.lat + 0.0054, lon: START.lon },
      startPlaceName: 'La Rochelle'
    });

    const { body: places } = await ctx.request('GET', '/places');
    assert.equal(places.total, 3);
  });

  it('names a passage with no place name from its position, pending geocoding', async () => {
    const { body } = await ctx.request('POST', '/entries', {
      startTime: at(0),
      endTime: at(1),
      startPosition: START,
      endPosition: END
    });

    assert.equal(body.startPlaceName, '46.1466N 1.1686W');
    assert.equal(body.startPlacePending, true);
    assert.deepEqual(body.counts, { trackPoints: 0, observations: 0, events: 0 });
  });

  it('leaves a passage that detection would not reopen', async () => {
    const { body } = await ctx.request('POST', '/entries', passage());

    const row = ctx.db.prepare('SELECT closed_by, landmarks_pending FROM log_entries').get();
    assert.equal(body.state, 'closed');
    assert.equal(row.closed_by, null);
    assert.equal(row.landmarks_pending, 1);
  });

  it('refuses a passage overlapping one on record, and stores nothing of it', async () => {
    await ctx.request('POST', '/entries', passage());

    const { status, body } = await ctx.request('POST', '/entries', bare(1, 3));

    assert.equal(status, 409);
    assert.equal(body.error.code, 'entry_overlaps');
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM log_entries').get().n, 1);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM track_points').get().n, 3);
  });

  it('accepts a passage that starts where another ends', async () => {
    await ctx.request('POST', '/entries', passage());

    const { status } = await ctx.request('POST', '/entries', bare(2, 4));

    assert.equal(status, 201);
  });

  it('refuses a passage overlapping the one in progress', async () => {
    insertEntry(ctx.db, { state: 'active', start_time: at(1) });

    const { status, body } = await ctx.request('POST', '/entries', passage());

    assert.equal(status, 409);
    assert.equal(body.error.code, 'entry_overlaps');
  });

  it('rejects readings outside the passage', async () => {
    const outside = [{ time: at(3), lat: 46, lon: -1 }];

    for (const [field, value] of [
      ['trackPoints', outside],
      ['observations', [{ time: at(-1), reason: 'periodic' }]],
      ['propulsion', [{ type: 'sail', startTime: at(1), endTime: at(3) }]]
    ]) {
      const { status, body } = await ctx.request('POST', '/entries', passage({ [field]: value }));
      assert.equal(status, 400, field);
      assert.equal(body.error.code, 'invalid_request');
    }
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM log_entries').get().n, 0);
  });

  it('rejects a malformed request', async () => {
    const bad = [
      { ...passage(), endTime: at(-1) },
      { ...passage(), extra: 1 },
      { ...passage(), startTanks: [{ type: 'fuel', id: '0' }] },
      { ...passage(), startTanks: [{ type: 'fuel', level: 0.5 }] },
      { ...passage(), startTanks: [{ type: 'fuel', id: '0', level: -1 }] },
      { ...passage(), startBatteries: [{ id: 'house' }] },
      { ...passage(), startBatteries: [{ voltage: 12 }] },
      { ...passage(), trackPoints: 'no' },
      { ...passage(), trackPoints: [{ time: at(0), lat: 91, lon: 0 }] },
      { ...passage(), trackPoints: [{ time: at(0), lat: 1, lon: 1, sog: 'fast' }] },
      { ...passage(), observations: [{ time: at(0), reason: 'whenever' }] },
      { ...passage(), propulsion: [{ type: 'steam', startTime: at(0), endTime: at(1) }] },
      { ...passage(), propulsion: [{ type: 'sail', startTime: at(1), endTime: at(0) }] },
      { endTime: at(1) }
    ];
    for (const body of bad) {
      const response = await ctx.request('POST', '/entries', body);
      assert.equal(response.status, 400, JSON.stringify(body).slice(0, 80));
    }
  });

  it('needs an administrator', () => {
    assert.ok(
      !ctx.permissions.some((route) => route.path === '/api/entries' && route.method === 'POST')
    );
  });
});

describe('Chiplog export import', () => {
  let source;
  let target;
  let convertPassageFile;

  before(async () => {
    ({ convertPassageFile } = await import(
      pathToFileURL(path.join(__dirname, '../public/js/passage-files.mjs')).href
    ));
  });

  beforeEach(async () => {
    source = await startServer();
    target = await startServer();
  });

  afterEach(() => {
    source.close();
    target.close();
  });

  it('carries a passage from one logbook to another through its JSON export', async () => {
    await source.request(
      'POST',
      '/entries',
      passage({
        events: [
          { time: at(0.2), type: 'manoeuvre', subtype: 'tack', position: START },
          { time: at(0.4), type: 'text_annotation', comment: 'Dolphins', clientRef: 'ref-1' },
          {
            time: at(0.6),
            type: 'handwritten_annotation',
            payload: { strokes: [{ points: [{ x: 1, y: 2, t: 0 }] }] }
          },
          { time: at(1), type: 'sk_alarm', subtype: 'notifications.depth', source: 'auto' }
        ],
        crew: [{ name: 'Anne', role: 'skipper' }, { name: 'Paul' }]
      })
    );
    const { body: exported } = await source.request('GET', '/export?format=json');

    const { passages, skipped } = convertPassageFile(exported);
    assert.equal(skipped, 0);
    assert.equal(passages.length, 1);
    assert.equal(passages[0].label, `La Rochelle → Saint-Martin (${at(0)})`);

    const imported = await target.request('POST', '/entries', passages[0].body);
    assert.equal(imported.status, 201);
    const again = await target.request('POST', '/entries', passages[0].body);
    assert.equal(again.body.error.code, 'entry_overlaps');

    const { body: original } = await source.request('GET', '/entries/1');
    const { body: copy } = await target.request('GET', '/entries/1');
    for (const field of [
      'startTime',
      'endTime',
      'startPosition',
      'endPosition',
      'startPlaceName',
      'endPlaceName',
      'distance',
      'engineDuration',
      'sailDuration',
      'startTanks',
      'startBatteries'
    ]) {
      assert.deepEqual(copy[field], original[field], field);
    }
    const track = async (ctx) => (await ctx.request('GET', '/entries/1/track')).body;
    assert.deepEqual(await track(target), await track(source));
    const events = async (ctx) =>
      (await ctx.request('GET', '/entries/1/events')).body.items.map(
        ({ time, type, subtype, position, comment, payload, source: origin, clientRef }) => ({
          time,
          type,
          subtype,
          position,
          comment,
          payload,
          origin,
          clientRef
        })
      );
    assert.equal((await events(target)).length, 4);
    assert.deepEqual(await events(target), await events(source));
    const crew = async (ctx) =>
      (await ctx.request('GET', '/entries/1')).body.crew.map(({ name, role }) => ({ name, role }));
    assert.deepEqual(await crew(target), [
      { name: 'Anne', role: 'skipper' },
      { name: 'Paul', role: null }
    ]);
  });

  it('leaves out a passage still under way, and an unnamed place stays unnamed', async () => {
    const data = {
      entries: [
        { entry: { startTime: at(0), endTime: null } },
        {
          entry: {
            startTime: at(1),
            endTime: at(2),
            startPosition: START,
            startPlaceName: '46°08.8′N 1°10.1′W',
            startPlacePending: true,
            endPosition: { lat: null, lon: null },
            startTanks: null
          },
          trackPoints: [{ time: at(1), lat: null, lon: null, sog: 1 }],
          observations: [
            { id: 4, time: at(1), reason: 'periodic', position: null, engineRuntimes: null }
          ],
          propulsion: [{ id: 2, type: 'engine', startTime: at(1), endTime: at(2), source: 'auto' }],
          events: [
            {
              id: 7,
              entryId: 3,
              time: at(1.5),
              type: 'text_annotation',
              subtype: null,
              position: null,
              comment: 'Reef taken',
              payload: null,
              source: 'manual',
              clientRef: 'abc',
              createdAt: at(1.5)
            },
            { id: 8, time: at(1.6), type: 'manual_correction', payload: { measure: 'tws' } }
          ],
          crew: [{ id: 1, crewMemberId: 4, name: 'Anne', role: 'skipper' }]
        }
      ]
    };

    const { passages, skipped } = convertPassageFile(data);

    assert.equal(skipped, 1);
    assert.deepEqual(passages[0].body, {
      startTime: at(1),
      endTime: at(2),
      startPosition: START,
      startTanks: [],
      endTanks: [],
      startBatteries: [],
      trackPoints: [],
      observations: [{ time: at(1), reason: 'periodic' }],
      propulsion: [{ type: 'engine', startTime: at(1), endTime: at(2) }],
      events: [
        {
          time: at(1.5),
          type: 'text_annotation',
          comment: 'Reef taken',
          source: 'manual',
          clientRef: 'abc'
        }
      ],
      crew: [{ name: 'Anne', role: 'skipper' }]
    });
  });

  it('leaves out what falls outside the passage, and cuts a period running past it', async () => {
    const data = {
      entries: [
        {
          entry: { startTime: at(1), endTime: at(2) },
          trackPoints: [
            { time: at(0.99), lat: 46, lon: -1 },
            { time: at(1.5), lat: 46.1, lon: -1.1 },
            { time: at(2.01), lat: 46.2, lon: -1.2 }
          ],
          observations: [{ time: at(2.5), reason: 'periodic' }],
          events: [{ time: at(1.5), type: 'text_annotation', comment: 'in' }],
          propulsion: [
            { type: 'engine', startTime: at(0.5), endTime: at(1.5) },
            { type: 'sail', startTime: at(2.1), endTime: at(2.5) }
          ]
        }
      ]
    };

    const [{ body, discarded }] = convertPassageFile(data).passages;

    assert.deepEqual(discarded, { trackPoints: 2, observations: 1, propulsion: 1 });
    assert.deepEqual(
      body.trackPoints.map((point) => point.time),
      [at(1.5)]
    );
    assert.deepEqual(body.propulsion, [{ type: 'engine', startTime: at(1), endTime: at(1.5) }]);
    assert.equal(body.events.length, 1);
    const { status } = await target.request('POST', '/entries', body);
    assert.equal(status, 201);
  });

  it('refuses a file that is not a Chiplog export', () => {
    assert.throws(() => convertPassageFile({ type: 'FeatureCollection' }), /Chiplog/);
  });
});

describe('POST /entries and the summary mail', () => {
  let ctx;

  beforeEach(async () => {
    ctx = await startServer();
  });

  afterEach(() => ctx.close());

  it('never mails a summary of an imported passage, however recent', async () => {
    const hour = 60 * 60 * 1000;
    const { body: entry } = await ctx.request('POST', '/entries', {
      startTime: new Date(Date.now() - 2 * hour).toISOString(),
      endTime: new Date(Date.now() - hour).toISOString()
    });

    const row = ctx.db
      .prepare('SELECT * FROM passage_summary_mails WHERE entry_id = ?')
      .get(entry.id);
    assert.equal(row.sent_at, null);
    assert.equal(row.error, 'imported from another logbook');
  });
});

describe('POST /entries with log entries and crew', () => {
  let ctx;

  beforeEach(async () => {
    ctx = await startServer();
  });

  afterEach(() => ctx.close());

  it('keeps a manoeuvre this logbook does not know, and ties the crew to the roster', async () => {
    const { status } = await ctx.request(
      'POST',
      '/entries',
      passage({
        events: [{ time: at(1), type: 'manoeuvre', subtype: 'spinnaker_peel' }],
        crew: [{ name: 'Anne' }, { name: 'anne', role: 'skipper' }]
      })
    );

    assert.equal(status, 201);
    const { body: events } = await ctx.request('GET', '/entries/1/events');
    assert.equal(events.items[0].subtype, 'spinnaker_peel');
    assert.equal(events.items[0].source, 'manual');
    const { body: entry } = await ctx.request('GET', '/entries/1');
    assert.equal(entry.crew.length, 1);
    const { body: roster } = await ctx.request('GET', '/crew');
    assert.equal(roster.total, 1);
  });

  it('drops a client reference already used in this logbook', async () => {
    await ctx.request('POST', '/entries', {
      ...bare(0, 1),
      events: [{ time: at(0.5), type: 'text_annotation', comment: 'a', clientRef: 'x' }]
    });
    const { status } = await ctx.request('POST', '/entries', {
      ...bare(2, 3),
      events: [{ time: at(2.5), type: 'text_annotation', comment: 'b', clientRef: 'x' }]
    });

    assert.equal(status, 201);
    const { body } = await ctx.request('GET', '/entries/2/events');
    assert.equal(body.items[0].clientRef, null);
  });

  it('refuses a correction, an entry out of the passage, and an empty note', async () => {
    const attempts = [
      [{ time: at(1), type: 'manual_correction', payload: {} }, /events\[0\]\.type/],
      [{ time: at(3), type: 'text_annotation', comment: 'late' }, /events\[0\]\.time/],
      [{ time: at(1), type: 'text_annotation' }, /events\[0\]: .*comment/]
    ];
    for (const [event, message] of attempts) {
      const { status, body } = await ctx.request('POST', '/entries', passage({ events: [event] }));
      assert.equal(status, 400);
      assert.match(body.error.message, message);
    }
    const { body } = await ctx.request('GET', '/entries');
    assert.equal(body.total, 0);
  });
});
