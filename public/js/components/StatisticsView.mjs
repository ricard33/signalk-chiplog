import { html, useEffect, useState } from '../../vendor/preact-htm.mjs';
import { get } from '../api.mjs';
import { useLocale } from '../context.mjs';
import { describeSuspect } from '../readings.mjs';
import {
  activePreset,
  countryName,
  flagEmoji,
  presetRange,
  RANGE_PRESETS,
  rangeQuery
} from '../statistics.mjs';
import { DateRangePicker } from './DateRangePicker.mjs';
import { ErrorNotice, Loading, passageTitle } from './common.mjs';

// The two years whose numbers label their own shortcuts; the months are words.
function presetLabel(preset, t, today) {
  if (preset === 'thisYear') {
    return String(today.getFullYear());
  }
  if (preset === 'lastYear') {
    return String(today.getFullYear() - 1);
  }
  return t(`statistics.range.${preset}`);
}

function PeriodPicker({ from, to, onChange }) {
  const { t } = useLocale();
  const today = new Date();
  const active = activePreset(from, to, today);

  return html`
    <section class="card" aria-label=${t('range.period')}>
      <div class="presets" role="group" aria-label=${t('range.period')}>
        ${RANGE_PRESETS.map(
          (preset) => html`
            <button
              type="button"
              key=${preset}
              class=${active === preset ? 'preset preset-on' : 'preset'}
              aria-pressed=${active === preset}
              onClick=${() => onChange(presetRange(preset, today))}
            >
              ${presetLabel(preset, t, today)}
            </button>
          `
        )}
      </div>
      <${DateRangePicker} from=${from} to=${to} onChange=${onChange} label=${t('range.period')} />
    </section>
  `;
}

function Summary({ stats }) {
  const { t, format } = useLocale();
  const wind = format.speed(stats.maxWindSpeed);
  const propelled = stats.engineDuration + stats.sailDuration;
  const engineTime = format.duration(stats.engineDuration);
  const tiles = [
    [t('statistics.count'), stats.count],
    [t('statistics.first'), format.date(stats.firstTime)],
    [t('statistics.last'), format.date(stats.lastTime)],
    [t('statistics.distance'), format.distance(stats.distance)],
    [t('statistics.duration'), format.duration(stats.duration)],
    [
      t('statistics.engine'),
      propelled > 0
        ? `${engineTime} (${format.percent(stats.engineDuration / propelled)})`
        : engineTime
    ],
    [t('statistics.sail'), format.duration(stats.sailDuration)],
    [
      t('statistics.fuel'),
      stats.fuelConsumption === null ? '—' : `≈ ${format.volume(stats.fuelConsumption)}`
    ],
    [t('statistics.maxSpeed'), format.speed(stats.maxSpeed) || '—'],
    [
      t('statistics.maxWind'),
      wind ? (stats.maxWindApparent ? t('statistics.apparent', { speed: wind }) : wind) : '—'
    ]
  ];
  return html`
    <dl class="facts">
      ${tiles.map(
        ([label, value]) => html`
          <div key=${label}>
            <dt>${label}</dt>
            <dd>${value}</dd>
          </div>
        `
      )}
    </dl>
    ${stats.fuelConsumption === null && html`<p class="muted">${t('statistics.fuelUnset')}</p>`}
  `;
}

function LongestNonStop({ leg }) {
  const { t, format } = useLocale();
  return html`
    <section class="card">
      <h2>${t('statistics.longest')}</h2>
      ${
        leg
          ? html`
              <p class="longest-facts">
                ${t('statistics.longestFacts', {
                  distance: format.distance(leg.distance),
                  duration: format.duration(leg.duration)
                })}
              </p>
              <p>
                <a href=${`#/passages/${leg.entryId}`}>${passageTitle(leg, t)}</a>
                <span class="muted"> · ${format.date(leg.startTime)}</span>
              </p>
            `
          : html`<p class="muted">${t('statistics.noData')}</p>`
      }
    </section>
  `;
}

function Countries({ countries }) {
  const { t, language } = useLocale();
  return html`
    <section class="card">
      <h2>${t('statistics.countries')}</h2>
      ${
        countries.length > 0
          ? html`
              <ul class="countries">
                ${countries.map(({ code }) => {
                  const name = countryName(code, language);
                  return html`
                    <li key=${code} title=${name}>
                      <span class="flag" aria-hidden="true">${flagEmoji(code) || code}</span>
                      <span>${name}</span>
                    </li>
                  `;
                })}
              </ul>
            `
          : html`<p class="muted">${t('statistics.noCountries')}</p>`
      }
    </section>
  `;
}

function Ranking({ title, passages, value }) {
  const { t, format } = useLocale();
  return html`
    <section class="card">
      <h2>${title}</h2>
      ${
        passages.length > 0
          ? html`
              <ol class="ranking">
                ${passages.map(
                  (passage) => html`
                    <li key=${passage.id}>
                      <a href=${`#/passages/${passage.id}`}>
                        <span class="ranking-what">
                          <span class="ranking-route">${passageTitle(passage, t)}</span>
                          <span class="muted">${format.date(passage.startTime)}</span>
                        </span>
                        <strong class="ranking-value">${value(passage)}</strong>
                      </a>
                    </li>
                  `
                )}
              </ol>
            `
          : html`<p class="muted">${t('statistics.noData')}</p>`
      }
    </section>
  `;
}

function Rankings({ top }) {
  const { t, format } = useLocale();
  const wind = (passage) => {
    const speed = format.speed(passage.maxWindSpeed);
    return passage.maxWindApparent ? t('statistics.apparent', { speed }) : speed;
  };
  return html`
    <div class="card-row">
      <${Ranking}
        title=${t('statistics.topDuration')}
        passages=${top.duration}
        value=${(passage) => format.duration(passage.duration)}
      />
      <${Ranking}
        title=${t('statistics.topDistance')}
        passages=${top.distance}
        value=${(passage) => format.distance(passage.distance)}
      />
      <${Ranking}
        title=${t('statistics.topAverageSpeed')}
        passages=${top.averageSpeed}
        value=${(passage) => format.speed(passage.averageSpeed)}
      />
      <${Ranking}
        title=${t('statistics.topMaxSpeed')}
        passages=${top.maxSpeed}
        value=${(passage) => format.speed(passage.maxSpeed)}
      />
      <${Ranking} title=${t('statistics.topMaxWind')} passages=${top.maxWindSpeed} value=${wind} />
    </div>
  `;
}

// What could be wrong with the figures above (SPEC §4.19), searched on demand:
// it reads every track of the period.
function SuspectSearch({ query }) {
  const { t, format } = useLocale();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await get(`/readings/suspects${query ? `?${query}` : ''}`));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return html`
    <section class="card readings-check">
      <h2>${t('readings.title')}</h2>
      <p class="muted">${t('readings.searchHint')}</p>
      <${ErrorNotice} error=${error} />
      <button type="button" disabled=${busy} onClick=${search}>${t('readings.search')}</button>
      ${busy && html`<${Loading} />`}
      ${
        result &&
        !busy &&
        (result.items.length === 0
          ? html`<p class="muted">${t('readings.none')}</p>`
          : html`<ul class="suspects">
                ${result.items.map(
                  (
                    suspect
                  ) => html`<li key=${`${suspect.entryId} ${suspect.measure} ${suspect.from}`}>
                    <span>
                      <a href=${`#/passages/${suspect.entryId}`}>${passageTitle(suspect, t)}</a>
                      <span class="muted">${` · ${format.date(suspect.time)} ${format.time(suspect.time)}`}</span>
                    </span>
                    <span>${describeSuspect(suspect, { t, format })}</span>
                  </li>`
                )}
              </ul>
              ${result.truncated && html`<p class="muted">${t('readings.truncated')}</p>`}`)
      }
    </section>
  `;
}

export function StatisticsView() {
  const { t } = useLocale();
  const [range, setRange] = useState({ from: '', to: '' });
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const { from, to } = range;

  useEffect(() => {
    let current = true;
    const query = rangeQuery(from, to);
    setLoading(true);
    get(`/statistics${query ? `?${query}` : ''}`)
      .then((next) => {
        if (current) {
          setStats(next);
          setError(null);
        }
      })
      .catch((failure) => current && setError(failure))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [from, to, attempt]);

  return html`
    <h1 class="page-title">${t('statistics.title')}</h1>
    <${PeriodPicker} from=${from} to=${to} onChange=${setRange} />
    <${ErrorNotice} error=${error} onRetry=${() => setAttempt(attempt + 1)} />
    ${!stats && !error && html`<${Loading} />`}
    ${
      stats &&
      html`
        <div class=${loading ? 'statistics statistics-loading' : 'statistics'} aria-busy=${loading}>
          ${
            stats.count === 0
              ? html`<p class="empty">${t('statistics.empty')}</p>`
              : html`
                  <${Summary} stats=${stats} />
                  <div class="card-row">
                    <${LongestNonStop} leg=${stats.longestNonStop} />
                    <${Countries} countries=${stats.countries} />
                  </div>
                  <${Rankings} top=${stats.top} />
                  <${SuspectSearch} key=${`${from}/${to}`} query=${rangeQuery(from, to)} />
                `
          }
        </div>
      `
    }
  `;
}
