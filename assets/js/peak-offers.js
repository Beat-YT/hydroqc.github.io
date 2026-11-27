// Renders the peak event offers published on Hydro-Québec's open data portal.
// Markup: layouts/_shortcodes/peak-offers.html. Strings: i18n/*.yaml.
(() => {
  'use strict';

  const OFFERS_URL =
    'https://donnees.hydroquebec.com/api/explore/v2.1/catalog/datasets/evenements-de-pointe-offres-disponibles/records';
  const PORTAL = 'https://donnees.hydroquebec.com/explore/dataset';
  const PORTAL_URL = `${PORTAL}/evenements-de-pointe-offres-disponibles/`;
  const EVENTS_URL = `${PORTAL}/evenements-pointe/table/?disjunctive.offre&disjunctive.plagehoraire&disjunctive.secteurclient&sort=datefin`;
  const PAGE_SIZE = 100;
  const ALL_SEASONS = 'all';

  const configEl = document.getElementById('peak-offers-config');
  const seasonSelect = document.getElementById('peak-offers-season');
  const filterInput = document.getElementById('peak-offers-filter');
  const status = document.getElementById('peak-offers-status');
  const lists = [...document.querySelectorAll('[data-peak-offers]')];
  if (!configEl || !seasonSelect || !lists.length) return;

  const { lang, strings } = JSON.parse(configEl.textContent);
  const locale = lang === 'fr' ? 'fr-CA' : 'en-CA';

  const plural = new Intl.PluralRules(locale);
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' });
  const timeFormat = new Intl.DateTimeFormat(locale, { timeStyle: 'short' });
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  let offers = [];
  let seasons = [];
  let defaultSeason = ALL_SEASONS;
  const state = { season: ALL_SEASONS, filter: '' };

  const t = (key, values = {}) =>
    (strings[key] || key).replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);

  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };

  const externalLink = (href, ...children) =>
    el('a', { href, target: '_blank', rel: 'noopener' }, ...children);

  const icon = (name) => el('i', { class: `fa-solid ${name}`, 'aria-hidden': 'true' });

  const hostname = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const pageName = (url) => new URL(url).pathname.split('/').filter(Boolean).pop() || '';

  const fold = (text) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const isoDate = (value) => (/^\d{4}-\d{2}-\d{2}/.test(value || '') ? value.slice(0, 10) : '');

  const httpUrls = (value) =>
    (value || '').split(/\s+/).filter((url) => /^https?:\/\//i.test(url) && hostname(url));

  const normalize = (row) => {
    const code = (row.offresdisponibles || '').trim();
    const description = (row.description_fr || '').replace(/\s*\n\s*/g, '\n').trim();
    const start = isoDate(row.debut);
    const end = isoDate(row.fin);
    const docs = httpUrls(lang === 'fr' ? row.doc_fr : row.doc_eng);
    return {
      code,
      description,
      start,
      end,
      clientele: row.type_clientele,
      season: [...new Set([start.slice(0, 4), end.slice(0, 4)])].filter(Boolean).join('-'),
      docs: docs.length ? docs : httpUrls(row.doc_fr || row.doc_eng),
      haystack: fold(`${code} ${description}`),
    };
  };

  const fetchOffers = async () => {
    const rows = [];
    let total = Infinity;
    while (rows.length < total) {
      const params = new URLSearchParams({
        limit: PAGE_SIZE,
        offset: rows.length,
        order_by: 'fin desc, offresdisponibles',
      });
      const response = await fetch(`${OFFERS_URL}?${params}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const page = await response.json();
      if (!page.results.length) break;
      total = page.total_count;
      rows.push(...page.results);
    }
    return rows.map(normalize).filter((offer) => offer.code);
  };

  const buildSeasons = () => {
    const byKey = new Map();
    for (const { season, start, end } of offers) {
      if (!season) continue;
      const entry = byKey.get(season) || { key: season, start, end };
      if (start && start < entry.start) entry.start = start;
      if (end > entry.end) entry.end = end;
      byKey.set(season, entry);
    }
    return [...byKey.values()].sort((a, b) => b.key.localeCompare(a.key));
  };

  const seasonStatus = ({ start, end }) => {
    if (end < today) return 'status_ended';
    if (start > today) return 'status_upcoming';
    return 'status_active';
  };

  // Current season, else the next one to start, else the most recent.
  const pickDefaultSeason = () => {
    const open = seasons.filter((season) => season.end >= today);
    const season = open.length ? open[open.length - 1] : seasons[0];
    return season ? season.key : ALL_SEASONS;
  };

  const formatPeriod = ({ start, end }) => {
    const dates = [start, end].filter(Boolean).map((date) => new Date(`${date}T00:00:00Z`));
    if (dates.length === 2) return dateFormat.formatRange(dates[0], dates[1]);
    return dates.length ? dateFormat.format(dates[0]) : '';
  };

  const formatCount = (count) => t(`count_${plural.select(count)}`, { count });

  const eventsUrl = (code) => `${EVENTS_URL}&refine.offre=${encodeURIComponent(code)}`;

  const message = (text) => el('p', { class: 'peak-offers__message' }, text);

  const renderRow = (offer, withSeason) => {
    const code = el('div', { class: 'peak-offers__code' }, el('code', {}, offer.code));
    if (navigator.clipboard) {
      code.append(
        el(
          'button',
          {
            type: 'button',
            class: 'peak-offers__copy btn btn-link btn-sm',
            title: t('copy'),
            'aria-label': t('copy'),
            'data-copy': offer.code,
          },
          icon('fa-copy'),
        ),
      );
    }

    const links = offer.docs.map((url, index) => {
      const label = t('link_docs', { host: hostname(url) });
      const numbered = offer.docs.length > 1 ? `${label} (${index + 1})` : label;
      const link = externalLink(url, icon('fa-circle-info'), numbered);
      link.title = pageName(url);
      return link;
    });
    const events = eventsUrl(offer.code);
    links.push(
      externalLink(events, icon('fa-calendar-days'), t('link_events', { host: hostname(events) })),
    );

    const cells = [
      el('td', {}, code),
      el(
        'td',
        { class: 'peak-offers__details' },
        el('div', { class: 'peak-offers__description', lang: 'fr' }, offer.description),
        el('div', { class: 'peak-offers__links' }, ...links),
      ),
    ];
    if (withSeason) {
      const period = { class: 'peak-offers__season', title: formatPeriod(offer) };
      cells.push(el('td', period, offer.season));
    }
    return el('tr', {}, ...cells);
  };

  const renderList = (list) => {
    const season = seasons.find(({ key }) => key === state.season);
    const inSeason = offers.filter(
      (offer) =>
        offer.clientele === list.dataset.peakOffers && (!season || offer.season === season.key),
    );
    if (!inSeason.length) return list.replaceChildren(message(t('empty')));

    const query = fold(state.filter.trim());
    const shown = query ? inSeason.filter((offer) => offer.haystack.includes(query)) : inSeason;
    if (!shown.length) return list.replaceChildren(message(t('empty_filter')));

    const total = formatCount(inSeason.length);
    const summary = [query ? t('count_filtered', { shown: shown.length, total }) : total];
    if (season) summary.push(formatPeriod(season));
    const columns = ['col_offer', 'col_description'];
    if (!season) columns.push('col_season');
    list.replaceChildren(
      el('p', { class: 'peak-offers__summary' }, summary.join(' · ')),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ...columns.map((key) => el('th', { scope: 'col' }, t(key))))),
        el('tbody', {}, ...shown.map((offer) => renderRow(offer, !season))),
      ),
    );
  };

  const render = () => lists.forEach(renderList);

  const renderSeasonSelect = () => {
    seasonSelect.replaceChildren(
      ...seasons.map((season) =>
        el('option', { value: season.key }, `${season.key} (${t(seasonStatus(season))})`),
      ),
      el('option', { value: ALL_SEASONS }, t('all_seasons')),
    );
    seasonSelect.value = state.season;
  };

  const readUrl = () => {
    const params = new URLSearchParams(location.search);
    const season = params.get('season');
    const known = season === ALL_SEASONS || seasons.some(({ key }) => key === season);
    state.season = known ? season : defaultSeason;
    state.filter = params.get('filter') || '';
  };

  const writeUrl = () => {
    const url = new URL(location.href);
    const set = (name, value, fallback) =>
      value === fallback ? url.searchParams.delete(name) : url.searchParams.set(name, value);
    set('season', state.season, defaultSeason);
    set('filter', state.filter.trim(), '');
    history.replaceState(history.state, '', url);
  };

  const setControlsDisabled = (disabled) => {
    seasonSelect.disabled = disabled;
    filterInput.disabled = disabled;
  };

  const showError = () => {
    const retry = el('button', { type: 'button', class: 'btn btn-sm btn-outline-secondary' }, t('retry'));
    retry.addEventListener('click', load);
    status.replaceChildren(
      el(
        'div',
        { class: 'alert alert-warning d-flex flex-wrap align-items-center gap-3' },
        el('span', {}, t('error')),
        externalLink(PORTAL_URL, t('source')),
        retry,
      ),
    );
    lists.forEach((list) => list.replaceChildren(message(t('unavailable'))));
  };

  async function load() {
    setControlsDisabled(true);
    status.replaceChildren();
    lists.forEach((list) =>
      list.replaceChildren(
        el(
          'p',
          { class: 'peak-offers__message' },
          el('span', { class: 'spinner-border spinner-border-sm me-2', 'aria-hidden': 'true' }),
          t('loading'),
        ),
      ),
    );

    try {
      offers = (await fetchOffers()).sort(
        (a, b) => b.start.localeCompare(a.start) || collator.compare(a.code, b.code),
      );
    } catch (error) {
      console.error('[peak-offers]', error);
      showError();
      return;
    }

    seasons = buildSeasons();
    defaultSeason = pickDefaultSeason();
    readUrl();
    renderSeasonSelect();
    filterInput.value = state.filter;
    setControlsDisabled(false);
    status.replaceChildren(
      externalLink(PORTAL_URL, t('source')),
      `, ${t('retrieved', { time: timeFormat.format(new Date()) })}`,
    );
    render();
  }

  seasonSelect.addEventListener('change', () => {
    state.season = seasonSelect.value;
    writeUrl();
    render();
  });

  filterInput.addEventListener('input', () => {
    state.filter = filterInput.value;
    writeUrl();
    render();
  });

  document.addEventListener('click', async (event) => {
    const button = event.target.closest('.peak-offers__copy');
    if (!button) return;
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
    } catch {
      return;
    }
    button.replaceChildren(icon('fa-check'));
    button.title = t('copied');
    setTimeout(() => {
      button.replaceChildren(icon('fa-copy'));
      button.title = t('copy');
    }, 1500);
  });

  load();
})();
