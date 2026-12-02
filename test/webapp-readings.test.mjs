import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFormatter } from '../public/js/format.mjs';
import { createTranslator } from '../public/js/i18n.mjs';
import { describeEvent } from '../public/js/log-lines.mjs';
import { describeSuspect, nearestPoint, peakPoint } from '../public/js/readings.mjs';

const t = createTranslator('en');
const format = createFormatter({
  locale: 'en',
  units: { knots: 'kn', nauticalMiles: 'nm' },
  timeZone: 'UTC'
});
const points = [
  { time: '2026-09-13T08:00:00.000Z', tws: 4 },
  { time: '2026-09-13T08:01:00.000Z', tws: 32 },
  { time: '2026-09-13T08:02:00.000Z', tws: null }
];

describe('erroneous readings in the webapp', () => {
  it('finds the point to show', () => {
    assert.equal(nearestPoint(points, '2026-09-13T08:01:20.000Z'), 1);
    assert.equal(peakPoint(points, 'tws'), 1);
    assert.equal(peakPoint(points, 'aws'), null);
    assert.equal(nearestPoint([], points[0].time), null);
  });

  it('words a suspect and a correction', () => {
    const suspect = { measure: 'trueWind', value: 32, typical: 6, count: 2 };
    assert.match(describeSuspect(suspect, { t, format }), /True wind 62\.2 kn.*11\.7 kn/);
    const line = (payload) =>
      describeEvent({ type: 'manual_correction', subtype: 'readings', payload }, { t, format })
        .detail;
    assert.match(line({ measure: 'trueWind', count: 2, max: 32 }), /62\.2 kn/);
    assert.match(line({ measure: 'position', count: 1, max: null }), /1/);
  });

  it('reads a threshold typed in knots', () => {
    assert.equal(format.speed(format.fromKnots(30)), '30.0 kn');
  });
});
