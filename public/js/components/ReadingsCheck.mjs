import { html, useState } from '../../vendor/preact-htm.mjs';
import { request } from '../api.mjs';
import { useLocale } from '../context.mjs';
import { MEASURES, describeSuspect } from '../readings.mjs';
import { ErrorNotice } from './common.mjs';

const whenOf = (suspect, format) =>
  `${format.shortDate(suspect.time)} ${format.time(suspect.time)}`;

// A passage's suspect readings (SPEC §4.19), each to look at on the map and
// discard, and a form for what the search did not find.
export function ReadingsCheck({ entry, suspects, onShow, onChanged }) {
  const { t, format } = useLocale();
  const end = entry.endTime ?? new Date().toISOString();
  const [measure, setMeasure] = useState('trueWind');
  const [from, setFrom] = useState(() => format.dateTimeInput(entry.startTime));
  const [to, setTo] = useState(() => format.dateTimeInput(end));
  const [above, setAbove] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const removing = measure === 'position';

  const run = async (action) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  // Always previewed first: the confirmation says how much is about to go.
  const discard = (correction) =>
    run(async () => {
      const path = `/entries/${entry.id}/corrections`;
      const found = await request('POST', path, { ...correction, preview: true });
      if (found.count === 0) {
        alert(t('readings.nothing'));
        return;
      }
      const values = { count: found.count, max: format.speed(found.max) };
      const key =
        correction.measure === 'position' ? 'readings.confirmPosition' : 'readings.confirm';
      if (!confirm(t(key, { ...values, measure: t(`readings.measure.${correction.measure}`) }))) {
        return;
      }
      await request('POST', path, correction);
      onChanged();
    });

  const submit = (event) => {
    event.preventDefault();
    const start = format.fromDateTimeInput(from);
    const stop = format.fromDateTimeInput(to);
    if (start === null || stop === null) {
      return;
    }
    const correction = {
      measure,
      from: start,
      // The fields read to the minute: the whole of the last one is meant.
      to: new Date(Date.parse(stop) + 59999).toISOString()
    };
    if (!removing && above !== '') {
      correction.above = format.fromKnots(Number(above));
    }
    discard(correction);
  };

  return html`
    <section class="card readings-check">
      <h2>${t('readings.title')}</h2>
      <p class="muted">${t('readings.hint')}</p>
      <${ErrorNotice} error=${error} />
      ${
        suspects.length === 0
          ? html`<p class="muted">${t('readings.none')}</p>`
          : html`<ul class="suspects">
              ${suspects.map(
                (suspect) => html`<li key=${`${suspect.measure} ${suspect.from}`}>
                  <span>
                    <strong>${whenOf(suspect, format)}</strong>
                    ${` ${describeSuspect(suspect, { t, format })}`}
                  </span>
                  <span class="suspect-actions">
                    <button type="button" class="link-button" onClick=${() => onShow(suspect.time)}>
                      ${t('readings.show')}
                    </button>
                    <button
                      type="button"
                      class="link-button danger"
                      disabled=${busy}
                      onClick=${() =>
                        discard({ measure: suspect.measure, from: suspect.from, to: suspect.to })}
                    >
                      ${t(suspect.measure === 'position' ? 'readings.remove' : 'readings.discard')}
                    </button>
                  </span>
                </li>`
              )}
            </ul>`
      }
      <details>
        <summary>${t('readings.manual')}</summary>
        <form class="readings-form" onSubmit=${submit}>
          <label>
            <span>${t('readings.what')}</span>
            <select value=${measure} onChange=${(event) => setMeasure(event.currentTarget.value)}>
              ${MEASURES.map((key) => html`<option key=${key} value=${key}>${t(`readings.measure.${key}`)}</option>`)}
            </select>
          </label>
          <label>
            <span>${t('readings.from')}</span>
            <input type="datetime-local" required value=${from} onInput=${(event) => setFrom(event.currentTarget.value)} />
          </label>
          <label>
            <span>${t('readings.to')}</span>
            <input type="datetime-local" required value=${to} onInput=${(event) => setTo(event.currentTarget.value)} />
          </label>
          ${
            !removing &&
            html`<label>
              <span>${t('readings.above')}</span>
              <input type="number" min="0" step="0.1" inputmode="decimal" value=${above} onInput=${(event) => setAbove(event.currentTarget.value)} />
            </label>`
          }
          <button type="submit" disabled=${busy}>${t(removing ? 'readings.remove' : 'readings.discard')}</button>
        </form>
      </details>
    </section>
  `;
}
