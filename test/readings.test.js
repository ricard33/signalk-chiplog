const assert = require('node:assert/strict');
const { describe, it, beforeEach, afterEach } = require('node:test');
const { distanceBetween } = require('../lib/places');
const { at, startServer, insert, insertEntry } = require('./helpers');

const KNOT = 1852 / 3600;
const minute = (n) => at(n / 60);

describe('erroneous readings', () => {
  let ctx;
  let entryId;

  // An hour heading north at 6 kn in 12 kn of wind, a point a minute, with a
  // 62 kn gust at minute 30 and a fix thrown 20 km east at minute 45.
  const track = (n) => ({
    lat: 46 + (n * 6 * KNOT * 60) / 111195,
    lon: n === 45 ? -0.74 : -1
  });

  beforeEach(async () => {
    ctx = await startServer();
    let distance = 0;
    for (let n = 1; n <= 60; n += 1) {
      distance += distanceBetween(track(n - 1), track(n));
    }
    entryId = insertEntry(ctx.db, { end_time: at(1), distance });
    for (let n = 0; n <= 60; n += 1) {
      insert(ctx.db, 'track_points', {
        entry_id: entryId,
        time: minute(n),
        ...track(n),
        sog: 6 * KNOT,
        tws: n === 30 ? 62 * KNOT : 12 * KNOT,
        twd: 1,
        aws: 14 * KNOT
      });
    }
    insert(ctx.db, 'observations', {
      entry_id: entryId,
      time: minute(30),
      reason: 'periodic',
      tws: 62 * KNOT,
      twd: 1
    });
  });

  afterEach(() => ctx.close());

  const suspects = async (query = `entryId=${entryId}`) =>
    (await ctx.request('GET', `/readings/suspects?${query}`)).body.items;
  const entry = async () => (await ctx.request('GET', `/entries/${entryId}`)).body;
  const correct = (body) => ctx.request('POST', `/entries/${entryId}/corrections`, body);
  const gust = { measure: 'trueWind', from: minute(30), to: minute(30) };
  const jump = { measure: 'position', from: minute(45), to: minute(45) };

  it('finds the gust and the jump, and nothing else', async () => {
    const items = await suspects();
    assert.deepEqual(
      items.map(({ measure, from, count }) => ({ measure, from, count })),
      [
        { measure: 'trueWind', from: minute(30), count: 2 },
        { measure: 'position', from: minute(45), count: 1 }
      ]
    );
    assert.equal(items[0].value, 62 * KNOT);
    assert.equal(items[0].typical, 12 * KNOT);
  });

  it('does not take a lasting change for a glitch', async () => {
    ctx.db
      .prepare('UPDATE track_points SET aws = ? WHERE time >= ? AND time <= ?')
      .run(45 * KNOT, minute(5), minute(20));
    assert.ok((await suspects()).every((item) => item.measure !== 'apparentWind'));
  });

  it('leaves gusty weather alone, even far above the rest of the passage', async () => {
    const gusts = [26, 25, 22, 26, 20, 19, 21];
    gusts.forEach((knots, n) => {
      ctx.db
        .prepare('UPDATE track_points SET aws = ? WHERE time = ?')
        .run(knots * KNOT, minute(10 + n));
    });
    assert.ok((await suspects()).every((item) => item.measure !== 'apparentWind'));
  });

  it('finds a glitch in the first reading', async () => {
    ctx.db.prepare('UPDATE track_points SET aws = ? WHERE time = ?').run(60 * KNOT, minute(0));
    const items = (await suspects()).filter((item) => item.measure === 'apparentWind');
    assert.deepEqual(
      items.map(({ from, count, typical }) => ({ from, count, typical })),
      [{ from: minute(0), count: 1, typical: 14 * KNOT }]
    );
  });

  it('searches the passages of a date range', async () => {
    assert.equal((await suspects(`from=${at(-1)}`)).length, 2);
    assert.equal((await suspects(`from=${at(2)}`)).length, 0);
  });

  it('previews a correction without writing', async () => {
    const { body } = await correct({ ...gust, preview: true });
    assert.deepEqual(body, { measure: 'trueWind', count: 2, max: 62 * KNOT });
    assert.equal((await entry()).maxWindSpeed, 62 * KNOT);
  });

  it('discards a wind reading from the track and the snapshots, and puts it back', async () => {
    const { body } = await correct(gust);
    assert.equal(body.count, 2);
    assert.equal((await entry()).maxWindSpeed, 12 * KNOT);
    const statistics = (await ctx.request('GET', '/statistics')).body;
    assert.equal(statistics.maxWindSpeed, 12 * KNOT);
    const events = (await ctx.request('GET', `/entries/${entryId}/events`)).body.items;
    assert.equal(events[0].type, 'manual_correction');
    assert.equal(events[0].subtype, 'readings');
    assert.equal(events[0].payload.max, 62 * KNOT);

    assert.equal((await ctx.request('POST', `/events/${body.eventId}/revert`)).status, 204);
    assert.equal((await entry()).maxWindSpeed, 62 * KNOT);
    assert.equal((await ctx.request('GET', `/entries/${entryId}/events`)).body.total, 0);
    const observation = ctx.db.prepare('SELECT tws, twd FROM observations').get();
    assert.deepEqual({ ...observation }, { tws: 62 * KNOT, twd: 1 });
  });

  it('discards only what is over a threshold', async () => {
    const { body } = await correct({
      measure: 'trueWind',
      from: at(0),
      to: at(1),
      above: 30 * KNOT
    });
    assert.equal(body.count, 2);
    assert.equal((await suspects()).length, 1);
  });

  it('removes a bad fix with its detour, and puts it back', async () => {
    const before = (await entry()).distance;
    const { body } = await correct(jump);
    const after = await entry();
    assert.equal(after.counts.trackPoints, 60);
    assert.ok(before - after.distance > 30000);
    assert.ok(Math.abs(after.distance - 6 * 1852) < 5);

    await ctx.request('POST', `/events/${body.eventId}/revert`);
    const restored = await entry();
    assert.equal(restored.counts.trackPoints, 61);
    assert.ok(Math.abs(restored.distance - before) < 0.001);
  });

  it('will not undo a value whose point has been removed since', async () => {
    const wind = (await correct({ ...jump, measure: 'trueWind' })).body;
    const removal = (await correct(jump)).body;
    const refused = await ctx.request('POST', `/events/${wind.eventId}/revert`);
    assert.equal(refused.body.error.code, 'revert_blocked');
    await ctx.request('POST', `/events/${removal.eventId}/revert`);
    assert.equal((await ctx.request('POST', `/events/${wind.eventId}/revert`)).status, 204);
  });

  it('refuses what it cannot do', async () => {
    const nothing = await correct({ ...gust, above: 100 });
    assert.equal(nothing.body.error.code, 'nothing_to_correct');
    assert.equal((await correct({ ...jump, above: 1 })).status, 400);
    assert.equal((await correct({ ...gust, measure: 'depth' })).status, 400);
    assert.equal((await correct({ ...gust, to: minute(1) })).status, 400);
    const other = insert(ctx.db, 'events', {
      entry_id: entryId,
      time: minute(1),
      type: 'text_annotation',
      comment: 'x',
      created_at: at(0)
    });
    const refused = await ctx.request('POST', `/events/${other}/revert`);
    assert.equal(refused.body.error.code, 'not_revertible');
  });

  it('keeps corrections for administrators', () => {
    for (const path of ['/api/entries/:id/corrections', '/api/events/:id/revert']) {
      assert.ok(!ctx.permissions.some((route) => route.path === path));
    }
  });
});
