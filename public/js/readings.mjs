// Pure helpers for the erroneous readings (SPEC §4.19): no vendor imports, so
// plain Node can test them.

export const MEASURES = ['trueWind', 'apparentWind', 'speed', 'waterSpeed', 'position'];

// "True wind 62.0 kn, around 12.0 kn usually (2 readings)".
export function describeSuspect(suspect, { t, format }) {
  const measure = t(`readings.measure.${suspect.measure}`);
  const value = format.speed(suspect.value);
  const count = format.count(suspect.count);
  return suspect.measure === 'position'
    ? t('readings.suspectPosition', { speed: value, count })
    : t('readings.suspect', { measure, value, typical: format.speed(suspect.typical), count });
}

// The index of the track point closest in time to `time`, or null without any.
export function nearestPoint(points, time) {
  const target = Date.parse(time);
  let best = null;
  let gap = Infinity;
  points.forEach((point, index) => {
    const distance = Math.abs(Date.parse(point.time) - target);
    if (distance < gap) {
      best = index;
      gap = distance;
    }
  });
  return best;
}

// The index of the track point with the highest reading of `key`, or null.
export function peakPoint(points, key) {
  let best = null;
  points.forEach((point, index) => {
    const value = point[key];
    if (typeof value === 'number' && (best === null || value > points[best][key])) {
      best = index;
    }
  });
  return best;
}
