import { html, render } from '../vendor/preact-htm.mjs';
import { connection } from './api.mjs';
import { watchConnection } from './connection.mjs';
import { createLocale, LocaleProvider, useLocale, useRoute } from './context.mjs';
import { pickLanguage } from './i18n.mjs';
import { AnimationView } from './components/AnimationView.mjs';
import { ExportView } from './components/ExportView.mjs';
import { ImportView } from './components/ImportView.mjs';
import { LogView } from './components/LogView.mjs';
import { PassageView } from './components/PassageView.mjs';
import { StatisticsView } from './components/StatisticsView.mjs';
import { StatusBar } from './components/StatusBar.mjs';
import { ConnectionToast } from './components/common.mjs';

function Page({ route }) {
  if (route.name === 'passage') {
    return html`<${PassageView} id=${route.id} />`;
  }
  if (route.name === 'export') {
    return html`<${ExportView} />`;
  }
  if (route.name === 'statistics') {
    return html`<${StatisticsView} />`;
  }
  if (route.name === 'animation') {
    // Keyed on the range, so arriving from a passage page with dates in the
    // hash starts on those dates rather than keeping the previous ones.
    return html`<${AnimationView} key=${`${route.from}/${route.to}`} from=${route.from} to=${route.to} />`;
  }
  return route.name === 'import' ? html`<${ImportView} />` : html`<${LogView} />`;
}

function Shell() {
  const { t } = useLocale();
  const route = useRoute();
  const current = (name) => (route.name === name ? 'page' : undefined);

  return html`
    <header class="topbar">
      <a class="brand" href="#/">
        <img src="icon-small.svg" alt="" width="28" height="28" />
        ${t('app.title')}
      </a>
      <nav>
        <a href="#/" aria-current=${current('log')}>${t('nav.log')}</a>
        <a href="#/statistics" aria-current=${current('statistics')}>${t('nav.statistics')}</a>
        <a href="#/animation" aria-current=${current('animation')}>${t('nav.animation')}</a>
        <a href="#/export" aria-current=${current('export')}>${t('nav.export')}</a>
        <a href="#/import" aria-current=${current('import')}>${t('nav.import')}</a>
        <a href="entry/">${t('nav.entry')}</a>
      </nav>
    </header>
    <${StatusBar} />
    <main><${Page} route=${route} /></main>
    <footer class="attribution">${t('footer.attribution')}</footer>
    <${ConnectionToast} />
  `;
}

const locale = createLocale(pickLanguage(navigator.languages, location.search));
document.documentElement.lang = locale.language;
document.title = locale.t('app.title');

watchConnection(connection, { window, document });

render(
  html`<${LocaleProvider} value=${locale}><${Shell} /></${LocaleProvider}>`,
  document.getElementById('app')
);
