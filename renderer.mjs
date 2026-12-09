import { mergeFixtures, fixtureKey, fixtureName, scanKey, stateOf, age, filterRows, reportHours, routeFor, onRoute, braceletName } from './model.mjs';
import { registry } from './registry.mjs';

const $ = id => document.getElementById(id);
let route = document.querySelector('input[name="route"]:checked').value;
const labels = { recent: 'Reported', overdue: 'Overdue', unseen: 'Not scanned', clock: 'Check clock' };
let snapshot = null, fetchedAt = null, view = 'overview', statusFilter = 'all', busy = false, pollTimer, online = false;
let newKeys = new Set();
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const now = () => snapshot ? snapshot.now + (Date.now() - fetchedAt) / 1000 : Date.now() / 1000;
const element = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
const paths = {
  toilet: 'M4 3h5v6H4z M3 11h15c0 4-3 6-7 6v3H7v-5c-2-1-4-2-4-4Z',
  urinal: 'M6 3h12v8c0 5-2 8-6 8s-6-3-6-8V3Z M9 3v7h6V3 M12 19v2',
  sink: 'M3 11h18c0 5-4 8-9 8s-9-3-9-8Z M12 11V5c0-3 5-3 5 0 M12 19v3',
  garbage: 'M5 6h14l-1 15H6L5 6Z M3 6h18 M9 6V3h6v3 M9 10v7 M15 10v7',
  floor: 'M3 3h18v18H3z M3 12h18 M12 3v18',
  point: 'M12 22s7-8 7-13a7 7 0 0 0-14 0c0 5 7 13 7 13Z M14 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  start: 'M5 21V3h13v18 M11 12h3 M3 21h18',
  finish: 'M5 21V3 M5 4h13l-3 4 3 4H5',
};
function icon(kind) {
  const wrap = element('span', 'fixture-icon');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.3'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path'); path.setAttribute('d', paths[kind]); svg.append(path); wrap.append(svg); return wrap;
}
function filtered(rows) { return filterRows(rows, $('search').value, $('kind').value); }
const reportDateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit' });
let followToday = true;
const reportDate = $('report-date');
reportDate.value = reportDateFormat.format(new Date());
const hourText = hour => String(hour).padStart(2, '0') + ':00';
for (const title of ['Fixture', ...reportHours.map(hourText)]) {
  const heading = element('th', '', title);
  heading.scope = 'col';
  $('day-hours').append(heading);
}

function dailyRowOrder(fixture) {
  if (fixture.fixture_type === 'start') return -1;
  if (fixture.fixture_type === 'floor') return 1;
  if (fixture.fixture_type === 'finish') return 2;
  return 0;
}

function renderDay() {
  const day = snapshot?.day;
  const ready = day && day.date === reportDate.value;
  $('day-wrap').hidden = !ready;
  if (!ready) {
    $('day-rows').replaceChildren();
    $('day-status').textContent = reportDate.value
      ? (online || busy ? 'Loading daily scans…' : 'Daily scans unavailable.')
      : 'Choose a date to see its scans.';
    return;
  }
  const fixtures = onRoute(mergeFixtures(snapshot.fixtures, registry), route)
    .sort((a, b) => dailyRowOrder(a) - dailyRowOrder(b));
  const times = new Map(day.cells.map(cell => [fixtureKey(cell) + ':' + cell.hour, cell.scan_times]));
  const cleaned = new Set(onRoute(day.cells, route).map(fixtureKey)).size;
  $('day-status').textContent = cleaned + ' of ' + fixtures.length + ' fixtures recorded a scan during these hours.';
  const rows = fixtures.map(fixture => {
    const row = element('tr');
    const heading = element('th', '', fixtureName(fixture));
    heading.scope = 'row';
    heading.append(element('small', '', fixture.location || 'Network ' + fixture.network));
    row.append(heading);
    for (const hour of reportHours) {
      const stamps = times.get(fixtureKey(fixture) + ':' + hour) || [];
      const cell = element('td', stamps.length ? 'recorded' : 'no-scan', stamps.length ? '' : '—');
      const labels = stamps.map(epoch => timeFormat.format(epoch * 1000));
      for (const label of labels) cell.append(element('span', 'scan-time', label.slice(0, 5)));
      const description = labels.length ? labels.join(', ') + ' · Almaty' : 'No scans during ' + hourText(hour);
      cell.title = description;
      cell.setAttribute('aria-label', description);
      row.append(cell);
    }
    return row;
  });
  $('day-rows').replaceChildren(...rows);
}

function render() {
  if (view === 'daily') { renderDay(); return; }
  if (!snapshot) {
    for (const id of ['today', 'recent', 'attention']) $(id).textContent = '—';
    $('total').textContent = 'Waiting for cloud data'; $('fixture-count').textContent = '0';
    $('latest-name').textContent = 'Waiting for scans'; $('latest-time').textContent = 'New receipts appear automatically';
    $('fixture-grid').replaceChildren(); $('history-body').replaceChildren();
    $('history-note').textContent = ''; $('grid-empty').hidden = true;
    $('history-empty').hidden = false; $('history-empty').textContent = 'No cloud data loaded.';
    return;
  }
  const current = now(), threshold = Number($('overdue').value);
  const fixtures = onRoute(mergeFixtures(snapshot.fixtures, registry), route);
  const recent = fixtures.filter(f => stateOf(f, current, threshold) === 'recent').length;
  const today = fixtures.reduce((sum, fixture) => sum + fixture.today, 0);
  $('today').textContent = today.toLocaleString();
  $('total').textContent = 'Since midnight in Almaty';
  $('recent').textContent = `${recent} / ${fixtures.length}`; $('recent-detail').textContent = `Reported within ${threshold} minutes`;
  $('attention').textContent = fixtures.length - recent; $('fixture-count').textContent = fixtures.length;
  const latest = fixtures.reduce((last, fixture) =>
    fixture.received_at_utc > (last?.received_at_utc ?? 0) ? fixture : last, null);
  $('latest-name').textContent = latest ? fixtureName(latest) : 'Waiting for scans';
  $('latest-time').textContent = latest ? `${age(latest.received_at_utc, current)} · ${timeFormat.format(latest.received_at_utc * 1000)}` : 'New receipts appear automatically';
  const visible = filtered(fixtures).filter(f => statusFilter === 'all' || (statusFilter === 'recent' ? stateOf(f, current, threshold) === 'recent' : stateOf(f, current, threshold) !== 'recent'));
  $('fixture-grid').replaceChildren(...visible.map(f => {
    const state = stateOf(f, current, threshold), card = element('article', 'fixture');
    const top = element('div', 'fixture-top'); top.append(icon(f.fixture_type), element('span', `badge ${state}`, labels[state]));
    const location = element('div', 'fixture-location', f.location || `Network ${f.network}`);
    const bottom = element('div', 'fixture-bottom'); bottom.append(element('span', 'fixture-age', age(f.received_at_utc, current)), element('span', 'fixture-today', `${f.today} today`));
    card.append(top, element('h3', '', fixtureName(f)), location, bottom);
    card.title = `Tag: ${f.uid}\nNetwork: ${f.network}\nLast receipt: ${f.received_at_utc ? dateFormat.format(f.received_at_utc * 1000) : 'None'}\nBracelet: ${f.bracelet || 'None'}`;
    return card;
  }));
  $('grid-empty').hidden = visible.length > 0 || view !== 'overview';
  const locations = new Map(registry.map(f => [fixtureKey(f), f.location]));
  const scans = filtered(onRoute(snapshot.scans, route).map(s => ({ ...s, location: locations.get(fixtureKey(s)) || '' })));
  $('history-body').replaceChildren(...scans.map(s => {
    const tr = element('tr', newKeys.has(scanKey(s)) ? 'new' : '');
    const name = braceletName(s.bracelet);
    const device = element('td', '', name);
    if (name !== s.bracelet) device.append(element('small', 'bracelet-id mono', s.bracelet));
    tr.append(element('td', '', dateFormat.format(s.received_at_utc * 1000)),
      element('td', '', fixtureName(s)), element('td', '', s.location || '—'),
      device, element('td', 'mono', s.uid), element('td', 'mono', s.event));
    return tr;
  }));
  $('history-empty').hidden = scans.length > 0;
  $('history-empty').textContent = 'No scans match these filters.';
  $('history-note').textContent = `${scans.length} matching scans · Showing up to the latest 500 receipts. CSV includes all receipts for the selected route within this window.`;

}
function setView(next) {
  view = next;
  for (const name of ['overview', 'daily', 'history']) { const button = $(`nav-${name}`); button.classList.toggle('selected', name === view); name === view ? button.setAttribute('aria-current', 'page') : button.removeAttribute('aria-current'); }
  $('page-title').firstChild.textContent = { overview: 'Scan overview', history: 'Scan history', daily: 'Daily cleaning table' }[view];
  $('daily-panel').hidden = view !== 'daily';
  document.querySelector('.workspace').hidden = view === 'daily';
  document.querySelector('.metrics').hidden = view === 'daily';
  document.querySelector('.subtitle').hidden = view === 'daily';
  $('export').hidden = view === 'daily';
  $('section-title').firstChild.textContent = view === 'overview' ? 'Fixture status ' : 'Scan receipts ';
  $('section-caption').textContent = view === 'overview' ? 'Last reported cleaning for each registered fixture.' : 'Confirmed receipts, newest first. Identifiers are preserved in full.';
  $('fixture-grid').hidden = view !== 'overview'; $('history-panel').hidden = view !== 'history';
  document.querySelector('.filters').hidden = view !== 'overview'; document.querySelector('.interval').hidden = view !== 'overview'; $('fixture-count').hidden = view !== 'overview';
  render();
  if (view === 'daily') poll();
}
async function poll() {
  if (busy) return;
  if (followToday) reportDate.value = reportDateFormat.format(now() * 1000);
  const requestedDay = view === 'daily' ? reportDate.value : undefined;
  busy = true; clearTimeout(pollTimer); $('refresh').disabled = true;
  try {
    const result = await window.koktem.snapshot(requestedDay || undefined);
    if (result?.ok) {
      const oldKeys = new Set(snapshot?.scans.map(scanKey) || []);
      newKeys = new Set(snapshot ? result.data.scans.filter(s => !oldKeys.has(scanKey(s))).map(scanKey) : []);
      snapshot = result.data; fetchedAt = result.fetchedAt; online = true;
      $('connection').className = 'connection'; $('connection-text').textContent = 'Cloud connected'; $('banner').hidden = true;
      $('last-sync').textContent = `Last synced ${timeFormat.format(fetchedAt)}`;
    } else {
      online = false;
      if (result?.blocked) { snapshot = null; fetchedAt = null; }
      $('connection').className = 'connection offline'; $('connection-text').textContent = result?.blocked ? 'Access unavailable' : result?.outdated ? 'Update needed' : 'Cloud offline';
      $('banner').hidden = false; $('banner').textContent = (result?.message || 'Connection interrupted. Retrying automatically.') + (snapshot ? ' Showing the last successful sync.' : '');
      $('last-sync').textContent = fetchedAt ? `Last successful sync ${timeFormat.format(fetchedAt)}` : 'No cloud data loaded';
    }
  } catch {
    online = false; $('connection').className = 'connection offline'; $('connection-text').textContent = 'Cloud offline';
    $('banner').hidden = false; $('banner').textContent = 'Connection interrupted. Retrying automatically.';
  } finally {
    busy = false;
    document.body.classList.toggle('stale', !online); $('export').disabled = !online; render();
    $('refresh').disabled = false; const selectedDay = view === 'daily' ? reportDate.value : undefined;
    pollTimer = setTimeout(poll, selectedDay === requestedDay ? 5000 : 0);
  }
}
$('nav-overview').onclick = () => setView('overview'); $('nav-history').onclick = () => setView('history');
$('nav-daily').onclick = () => setView('daily');
reportDate.onchange = () => {
  followToday = false;
  renderDay();
  poll();
};
$('report-today').onclick = () => {
  followToday = true;
  reportDate.value = reportDateFormat.format(now() * 1000);
  renderDay();
  poll();
};
function selectRoute(selection) {
  route = selection.value;
  document.querySelector('.eyebrow').textContent = route === 'hall' ? 'HALL · BRACELET 2' : 'TOILET · BRACELET 1';
  for (const option of $('kind').options) {
    option.hidden = option.value !== 'all' && routeFor(option.value) !== route;
  }
  if ($('kind').selectedOptions[0].hidden) $('kind').value = 'all';
  render();
}
for (const input of document.querySelectorAll('input[name="route"]')) {
  input.onchange = () => selectRoute(input);
}
$('refresh').onclick = poll; $('search').oninput = render; $('kind').onchange = render; $('overdue').onchange = render;
for (const button of document.querySelectorAll('[data-status]')) button.onclick = () => {
  statusFilter = button.dataset.status;
  for (const b of document.querySelectorAll('[data-status]')) { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); }
  render();
};
$('export').onclick = async () => {
  $('export').disabled = true;
  try {
    const result = await window.koktem.exportCsv(route);
    if (!result?.canceled) { $('toast').textContent = result?.ok ? `Exported ${result.count} scans to CSV.` : result?.message || 'Export failed.'; $('toast').hidden = false; setTimeout(() => $('toast').hidden = true, 5000); }
  } finally { $('export').disabled = !online; }
};
window.addEventListener('online', poll);
selectRoute(document.querySelector('input[name="route"]:checked'));
poll();
