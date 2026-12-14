import { html, useRef, useState } from '../../vendor/preact-htm.mjs';
import { request } from '../api.mjs';
import { useLocale } from '../context.mjs';
import { convertPassageFile } from '../passage-files.mjs';
import { ReplaySection } from './ReplayView.mjs';
import { ErrorNotice } from './common.mjs';

// Failures no other passage would escape: the server out of reach, the
// plugin stopped, or no right to write to it.
const stopsTheRun = (err) =>
  err.code === 'network' || err.code === 'forbidden' || err.status === 503;

// What a set of files holds: the passages of all of them, oldest first, and a
// word on each file.
async function readFiles(files) {
  const read = await Promise.all(
    [...files].map(async (file) => {
      try {
        const { passages, skipped } = convertPassageFile(JSON.parse(await file.text()));
        const events = passages.reduce(
          (sum, passage) => sum + (passage.body.events?.length ?? 0),
          0
        );
        return { name: file.name, passages, skipped, events };
      } catch (err) {
        return { name: file.name, error: err.message, passages: [] };
      }
    })
  );
  const passages = read
    .flatMap((file) => file.passages)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  return { files: read, passages };
}

function FileList({ files }) {
  const { t, format } = useLocale();
  return html`
    <ul class="import-files">
      ${files.map(
        (file) => html`
          <li class=${file.error ? 'notice-error' : ''}>
            <strong>${file.name}</strong>${' — '}
            ${
              file.error
                ? t('import.unreadable', { message: file.error })
                : t('import.found', {
                    count: format.count(file.passages.length),
                    events: format.count(file.events)
                  })
            }
            ${
              file.skipped > 0 &&
              html` <span class="muted">${t('import.skipped', { count: format.count(file.skipped) })}</span>`
            }
          </li>
        `
      )}
    </ul>
  `;
}

// The lists a passage may lose items from, in the order they are named.
const DISCARDED_KEYS = ['trackPoints', 'observations', 'events', 'propulsion'];

function Discarded({ passages }) {
  const { t, format } = useLocale();
  return html`
    <div class="notice">
      <p>${t('import.discardedTitle')}</p>
      <ul class="import-files">
        ${passages.map(
          ({ label, discarded }) => html`
            <li>
              <strong>${label}</strong>${' — '}
              ${DISCARDED_KEYS.filter((key) => discarded[key] > 0)
                .map((key) => t(`import.discarded.${key}`, { count: format.count(discarded[key]) }))
                .join(', ')}
            </li>
          `
        )}
      </ul>
    </div>
  `;
}

function Failures({ failures }) {
  const { t } = useLocale();
  return html`
    <div class="notice notice-error">
      <p>${t('import.failedTitle')}</p>
      <ul class="import-files">
        ${failures.map(
          ({ label, error }) => html`
            <li><strong>${label}</strong>${' — '}${error.message}</li>
          `
        )}
      </ul>
    </div>
  `;
}

function Outcome({ outcome }) {
  const { t, format } = useLocale();
  const counts = {
    imported: format.count(outcome.imported),
    already: format.count(outcome.alreadyThere),
    failed: format.count(outcome.failures.length)
  };
  const clean = outcome.failures.length === 0 && !outcome.stopped && !outcome.cancelled;
  return html`
    <p class=${`notice ${clean ? 'notice-ok' : ''}`}>
      ${t(outcome.cancelled ? 'import.cancelled' : 'import.done', counts)}
    </p>
    ${
      outcome.stopped &&
      html`<p class="notice notice-error">
          ${t('import.stoppedAt', { passage: outcome.stopped.label })}
        </p>
        <${ErrorNotice} error=${outcome.stopped.error} />`
    }
    ${outcome.failures.length > 0 && html`<${Failures} failures=${outcome.failures} />`}
    ${outcome.discarded.length > 0 && html`<${Discarded} passages=${outcome.discarded} />`}
  `;
}

function FileImport() {
  const { t, format } = useLocale();
  const [found, setFound] = useState(null);
  const [progress, setProgress] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const cancelled = useRef(false);
  const input = useRef(null);

  const choose = async (event) => {
    setOutcome(null);
    setFound(event.target.files.length > 0 ? await readFiles(event.target.files) : null);
  };

  // One passage at a time, oldest first. One already on record is refused as
  // overlapping and counted as there; one the logbook refuses for itself is
  // noted and the run goes on with the next. Only losing the server, or the
  // right to write to it, stops the run: every passage after would fail alike.
  const run = async () => {
    const { passages } = found;
    const result = {
      imported: 0,
      alreadyThere: 0,
      failures: [],
      discarded: [],
      stopped: null,
      cancelled: false
    };
    cancelled.current = false;
    for (const [index, passage] of passages.entries()) {
      if (cancelled.current) {
        result.cancelled = true;
        break;
      }
      setProgress({ done: index, total: passages.length });
      try {
        await request('POST', '/entries', passage.body);
        result.imported += 1;
        if (Object.keys(passage.discarded ?? {}).length > 0) {
          result.discarded.push(passage);
        }
      } catch (err) {
        if (err.code === 'entry_overlaps') {
          result.alreadyThere += 1;
        } else if (stopsTheRun(err)) {
          result.stopped = { label: passage.label, error: err };
          break;
        } else {
          result.failures.push({ label: passage.label, error: err });
        }
      }
    }
    setProgress(null);
    setOutcome(result);
    setFound(null);
    if (input.current) {
      input.current.value = '';
    }
  };

  const running = progress !== null;

  return html`
    <section class="card">
      <h2>${t('import.filesTitle')}</h2>
      <p>${t('import.filesIntro')}</p>
      <input
        ref=${input}
        type="file"
        accept=".json,application/json"
        multiple
        disabled=${running}
        onChange=${choose}
      />
      ${found && html`<${FileList} files=${found.files} />`}
      ${
        found &&
        html`<div class="replay-actions">
          <button type="button" disabled=${running || found.passages.length === 0} onClick=${run}>
            ${t('import.start', { count: format.count(found.passages.length) })}
          </button>
          ${
            running &&
            html`<button
              type="button"
              class="danger"
              onClick=${() => {
                cancelled.current = true;
              }}
            >
              ${t('replay.cancel')}
            </button>`
          }
        </div>`
      }
      ${
        running &&
        html`<div class="replay-progress">
          <progress value=${progress.done} max=${progress.total}></progress>
          <p class="muted">
            ${t('import.progress', {
              done: format.count(progress.done),
              total: format.count(progress.total)
            })}
          </p>
        </div>`
      }
      ${outcome && html`<${Outcome} outcome=${outcome} />`}
    </section>
  `;
}

export function ImportView() {
  const { t } = useLocale();
  return html`
    <h1 class="page-title">${t('import.title')}</h1>
    <${FileImport} />
    <${ReplaySection} />
  `;
}
