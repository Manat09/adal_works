import { mergeFixtures, fixtureKey, fixtureName, scanKey, stateOf, age, filterRows, reportHours, routeFor, onRoute, braceletName } from './model.mjs';
import { registry } from './registry.mjs';
import { analyseDay } from './visits.mjs';

const $ = id => document.getElementById(id);
let route = document.querySelector('input[name="route"]:checked').value;
const labels = { recent: 'Убрано', overdue: 'Давно не убирали', unseen: 'Не убирали', clock: 'Проверьте часы' };
let snapshot = null, fetchedAt = null, view = 'visits', statusFilter = 'all', busy = false, pollTimer, online = false;
let newKeys = new Set(), openVisit = null;
const tz = { timeZone: 'Asia/Almaty', hour12: false };
const timeFormat = new Intl.DateTimeFormat('ru-RU', { ...tz, hour: '2-digit', minute: '2-digit', second: '2-digit' });
const hm = new Intl.DateTimeFormat('ru-RU', { ...tz, hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat('ru-RU', { ...tz, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const clock = epoch => hm.format(epoch * 1000);
const now = () => snapshot ? snapshot.now + (Date.now() - fetchedAt) / 1000 : Date.now() / 1000;
const element = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
const minutes = s => s < 60 ? `${Math.round(s)} с` : s < 3600 ? `${Math.floor(s / 60)} мин${s % 60 && s < 600 ? ' ' + Math.round(s % 60) + ' с' : ''}` : `${Math.floor(s / 3600)} ч ${Math.floor(s % 3600 / 60)} мин`;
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
for (const title of ['Место', ...reportHours.map(hourText)]) {
  const heading = element('th', '', title);
  heading.scope = 'col';
  $('day-hours').append(heading);
}
const usesDay = () => view === 'daily' || view === 'visits';
const dayReady = () => snapshot?.day && snapshot.day.date === reportDate.value;
const isToday = () => reportDate.value === reportDateFormat.format(now() * 1000);

function dailyRowOrder(fixture) {
  if (fixture.fixture_type === 'start') return -1;
  if (fixture.fixture_type === 'floor') return 1;
  if (fixture.fixture_type === 'finish') return 2;
  return 0;
}

function renderDay() {
  const day = snapshot?.day;
  const ready = dayReady();
  $('day-wrap').hidden = !ready;
  if (!ready) {
    $('day-rows').replaceChildren();
    $('day-status').textContent = reportDate.value ? (online || busy ? 'Загружаем данные…' : 'Нет связи, данные не загрузились.') : 'Выберите дату.';
    return;
  }
  const fixtures = onRoute(mergeFixtures(snapshot.fixtures, registry), route).sort((a, b) => dailyRowOrder(a) - dailyRowOrder(b));
  const times = new Map(day.cells.map(cell => [fixtureKey(cell) + ':' + cell.hour, cell.scan_times]));
  const cleaned = new Set(onRoute(day.cells, route).map(fixtureKey)).size;
  $('day-status').textContent = `В этот день убирали ${cleaned} из ${fixtures.length} мест.`;
  const rows = fixtures.map(fixture => {
    const row = element('tr');
    const heading = element('th', '', fixtureName(fixture));
    heading.scope = 'row';
    heading.append(element('small', '', fixture.location || 'Сеть ' + fixture.network));
    row.append(heading);
    for (const hour of reportHours) {
      const stamps = times.get(fixtureKey(fixture) + ':' + hour) || [];
      const cell = element('td', stamps.length ? 'recorded' : 'no-scan', stamps.length ? '' : '—');
      const texts = stamps.map(epoch => timeFormat.format(epoch * 1000));
      for (const text of texts) cell.append(element('span', 'scan-time', text.slice(0, 5)));
      const description = texts.length ? texts.join(', ') + '' : 'Не убирали в ' + hourText(hour);
      cell.title = description;
      cell.setAttribute('aria-label', description);
      row.append(cell);
    }
    return row;
  });
  $('day-rows').replaceChildren(...rows);
}

const flagText = { fast: 'слишком быстро', slow: 'слишком долго', no_start: 'без отметки старта', no_finish: 'без отметки финиша', repeat: 'повторная отметка' };
const statusText = { green: 'Норма', yellow: 'Отклонение', red: 'Пропуск', progress: 'Идёт уборка', waiting: 'Ожидается', planned: 'Впереди' };

function visitCard(visit, slot) {
  const card = element('article', 'visit-card ' + (slot?.status || 'extra'));
  const head = element('div', 'visit-head');
  const range = `${clock(visit.start)}–${visit.open ? 'сейчас' : clock(visit.end)}`;
  head.append(element('strong', '', range), element('span', 'visit-dur', minutes((visit.end ?? now()) - visit.start)),
    element('span', 'badge ' + (slot?.status || 'extra'), slot ? `${hourText(slot.hour)} · ${statusText[slot.status]}` : 'Вне графика'));
  card.append(head);
  if (slot?.reason && slot.status !== 'green') card.append(element('p', 'visit-reason', slot.reason));
  const zones = element('div', 'zone-chips');
  for (const zone of visit.zones) {
    const chip = element('span', 'zone-chip ' + (zone.done ? (zone.flag || 'ok') : 'missing'));
    chip.append(element('b', '', zoneNames[zone.key] || zone.code), element('small', '', zone.done ? clock(zone.t) : 'не убрано'));
    chip.title = zone.done ? (zone.flag ? flagText[zone.flag] : 'отмечено') : 'зона не отмечена';
    zones.append(chip);
  }
  card.append(zones);
  const flags = visit.flags.filter(f => f !== 'fast' && f !== 'slow').map(f => flagText[f]);
  if (flags.length) card.append(element('p', 'visit-flags', 'Замечания: ' + flags.join(', ')));
  return card;
}

function renderVisits() {
  const ready = dayReady();
  $('visits-body').hidden = !ready || route !== 'restroom';
  if (route !== 'restroom') { $('visits-status').textContent = 'График уборок есть только для санузла. Для холла откройте «Места» или «По часам».'; return; }
  if (!ready) { $('visits-status').textContent = online || busy ? 'Загружаем уборки за день…' : 'Данные за день недоступны.'; return; }
  const current = now();
  const { visits, schedule, metrics } = analyseDay(snapshot.day, current);
  $('visits-status').textContent = '';
  // Status card: the newest slot that has started, or a visit in progress.
  const today = isToday();
  const live = visits.find(v => v.open);
  const started = schedule.slots.filter(s => s.status !== 'planned');
  const latest = started[started.length - 1];
  const last = [...visits].reverse().find(v => !v.open);
  const next = schedule.slots.find(s => s.status === 'planned');
  let status = latest?.status || 'planned', title, detail = [];
  if (!today) { status = metrics.missed ? 'red' : metrics.onTimePct === 100 ? 'green' : 'yellow'; title = `Итог дня: уборок ${metrics.visits}, пропущено ${metrics.missed}`; }
  else if (live) { status = 'progress'; title = `Идёт уборка с ${clock(live.start)}`; detail.push(`Отмечено зон: ${7 - live.missing} из 7`); }
  else if (latest) title = `${hourText(latest.hour)} — ${latest.reason}`;
  else title = `Первая уборка в ${hourText(schedule.slots[0].hour)}`;
  if (last) detail.push(`Последняя уборка ${clock(last.start)}–${clock(last.end)}${today ? ' (' + age(last.end, current) + ')' : ''}`);
  if (today && next) detail.push(`Следующая по графику ${hourText(next.hour)}`);
  $('now-card').className = 'now-card ' + status;
  $('now-label').textContent = today ? 'Санузел, сейчас' : 'Санузел, ' + reportDate.value.split('-').reverse().join('.');
  $('now-title').textContent = title;
  $('now-detail').textContent = detail.join(' · ');
  $('m-ontime').textContent = metrics.onTimePct == null ? '—' : metrics.onTimePct + '%';
  $('m-ontime-detail').textContent = `${metrics.onTime} из ${metrics.due} уборок`;
  const closed = visits.filter(v => !v.open);
  $('m-complete').textContent = metrics.completePct == null ? '—' : metrics.completePct + '%';
  $('m-complete-detail').textContent = `${closed.filter(v => v.complete).length} из ${closed.length} визитов, все 7 зон`;
  $('m-missed').textContent = metrics.missed;
  $('m-missed-detail').textContent = `из ${metrics.planned} по графику`;
  $('m-gap').textContent = metrics.maxGap ? minutes(metrics.maxGap) : '—';
  $('slots').replaceChildren(...schedule.slots.map(slot => {
    const chip = element('button', 'slot ' + slot.status);
    chip.type = 'button'; chip.setAttribute('role', 'listitem');
    chip.append(element('b', '', hourText(slot.hour)), element('small', '', slot.visit ? clock(slot.visit.start) : statusText[slot.status]));
    chip.title = slot.reason;
    chip.disabled = !slot.visit;
    if (slot.visit) chip.onclick = () => { openVisit = slot.visit.start; render(); document.querySelector(`[data-visit="${slot.visit.start}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    return chip;
  }));
  const slotOf = new Map(schedule.slots.filter(s => s.visit).map(s => [s.visit, s]));
  $('visit-count').textContent = visits.length;
  const cards = [...visits].reverse().map(v => { const card = visitCard(v, slotOf.get(v)); card.dataset.visit = v.start; if (openVisit === v.start) card.classList.add('focus'); return card; });
  $('visit-list').replaceChildren(...(cards.length ? cards : [element('div', 'empty', 'В этот день уборок не было.')]));
}

// Simple view: one screen for cleaners. Big words, colours and icons only.
const zoneNames = { 'garbage:1': 'Мусор', 'toilet:1': 'Кабинка 1', 'toilet:2': 'Кабинка 2', 'toilet:3': 'Кабинка 3', 'urinal:1': 'Писсуар', 'sink:1': 'Раковина', 'floor:1': 'Пол' };
let simple = true; // the site always opens on the simple view
function slotWords(slot) {
  const v = slot.visit;
  if (slot.status === 'planned') return ['later', '·', 'Позже'];
  if (slot.status === 'progress') return ['progress', '↻', 'Убирают сейчас'];
  if (!v) return slot.status === 'red' ? ['red', '✗', 'Не убрано'] : slot.status === 'yellow' ? ['yellow', '!', 'Опаздывает'] : ['waiting', '!', 'Пора убирать'];
  if (slot.status === 'green') return ['green', '✓', 'Убрано'];
  if (v.missing) return [slot.status === 'red' ? 'red' : 'yellow', '!', 'Убрано не всё'];
  if (v.flags.includes('fast')) return ['yellow', '!', 'Слишком быстро'];
  return ['yellow', '!', 'С опозданием'];
}
function renderSimple() {
  const set = (cls, iconText, title, detail) => { $('s-now').className = 's-now ' + cls; $('s-icon').textContent = iconText; $('s-title').textContent = title; $('s-detail').textContent = detail; };
  $('s-update').textContent = online ? `Обновлено в ${hm.format(fetchedAt)}. Страница обновляется сама.` : (fetchedAt ? 'Нет связи. Показаны данные на ' + hm.format(fetchedAt) + '.' : '');
  $('s-update').classList.toggle('bad', !online && !!fetchedAt);
  if (!dayReady()) { set('waiting', '…', online || busy ? 'Загружаем данные…' : 'Нет связи с сервером', online || busy ? '' : 'Пробуем снова. Проверьте интернет.'); $('s-zones').replaceChildren(); $('s-slots').replaceChildren(); return; }
  const current = now();
  const { visits, schedule } = analyseDay(snapshot.day, current);
  const slots = schedule.slots;
  const live = visits.find(v => v.open);
  const last = [...visits].reverse().find(v => !v.open);
  const started = slots.filter(s => s.status !== 'planned');
  const latest = started[started.length - 1];
  const next = slots.find(s => s.status === 'planned');
  const nextText = next ? `Следующая уборка в ${hourText(next.hour)}.` : 'На сегодня уборок по графику больше нет.';
  const missingNames = v => v.zones.filter(z => !z.done).map(z => zoneNames[z.key]).join(', ');
  if (live) set('progress', '↻', 'Идёт уборка', `Начали в ${clock(live.start)}. Отмечено ${7 - live.missing} из 7 мест.`);
  else if (!latest) set('later', '☀', `Первая уборка в ${hourText(slots[0].hour)}`, 'Пока рано. Всё в порядке.');
  else if (!latest.visit && latest.status === 'waiting') set('waiting', '!', `Пора убирать: ${hourText(latest.hour)}`, 'Начните уборку с метки «Старт».');
  else if (!latest.visit && latest.status === 'yellow') set('yellow', '!', `Уборка ${hourText(latest.hour)} опаздывает`, 'Начните уборку как можно скорее.');
  else if (!latest.visit) set('red', '✗', `Уборка ${hourText(latest.hour)} пропущена`, nextText);
  else if (latest.status === 'green') set('green', '✓', 'Всё хорошо', `Убрано в ${clock(latest.visit.start)}. ${nextText}`);
  else set('yellow', '!', `${hourText(latest.hour)}: ${slotWords(latest)[2].toLowerCase()}`, (latest.visit.missing ? `Не отмечено: ${missingNames(latest.visit)}. ` : '') + nextText);
  const shown = live || last;
  $('s-zones-title').textContent = live ? 'Сейчас убирают' : shown ? `Последняя уборка, ${clock(shown.start)}` : 'Последняя уборка';
  $('s-zones').replaceChildren(...(shown ? shown.zones.map(z => {
    const tile = element('div', 's-zone ' + (z.done ? 'done' : live ? 'todo' : 'miss'));
    tile.append(element('span', 's-zone-mark', z.done ? '✓' : live ? '○' : '✗'), element('span', '', zoneNames[z.key]));
    return tile;
  }) : [element('p', 's-empty', 'Сегодня уборок ещё не было.')]));
  const slotRow = (slot, past) => {
    const [cls, mark, words] = slotWords(slot);
    const row = element('li', 's-slot ' + cls + (slot === latest ? ' current' : '') + (past ? ' past' : ''));
    row.append(element('b', '', hourText(slot.hour)), element('span', 's-mark', mark), element('span', 's-words', words),
      element('span', 's-at', slot.visit ? 'в ' + clock(slot.visit.start) : ''));
    return row;
  };
  // Hours before the current one fold into one line, so the screen starts at "now".
  const past = latest ? slots.filter(s => s.hour < latest.hour) : [];
  const rest = slots.filter(s => !past.includes(s));
  const rows = [];
  if (past.length) {
    const done = past.filter(s => slotWords(s)[0] === 'green').length;
    const missed = past.filter(s => slotWords(s)[0] === 'red').length;
    const other = past.length - done - missed;
    const summary = element('li', 's-past-toggle');
    const button = element('button', '', `Раньше (${hourText(past[0].hour)}–${hourText(past[past.length - 1].hour)}): ` +
      [done && `убрано ${done}`, other && `не всё ${other}`, missed && `не убрано ${missed}`].filter(Boolean).join(', ') +
      (pastOpen ? '  ▴ скрыть' : '  ▾ показать'));
    button.type = 'button';
    button.setAttribute('aria-expanded', String(pastOpen));
    button.onclick = () => { pastOpen = !pastOpen; renderSimple(); };
    summary.append(button);
    rows.push(summary);
    if (pastOpen) rows.push(...past.map(s => slotRow(s, true)));
  }
  rows.push(...rest.map(s => slotRow(s, false)));
  $('s-slots').replaceChildren(...rows);
}
let pastOpen = false;
// Station heartbeat: the central reports once an hour, so 70 min of silence means no Wi-Fi.
const STATION_OFFLINE_AFTER = 70 * 60;
function renderStation() {
  const st = snapshot?.station;
  for (const id of ['s-station', 'station']) $(id).hidden = !st;
  if (!st) return;
  const silent = now() - st.seen_at;
  const ok = silent <= STATION_OFFLINE_AFTER;
  const text = ok ? 'Станция на связи' + (st.pending ? `, ждут отправки: ${st.pending}` : '')
    : `Станция без связи с ${clock(st.seen_at)} (${age(st.seen_at, now())})`;
  $('s-station').textContent = (ok ? '● ' : '✗ ') + text;
  $('s-station').className = 's-station ' + (ok ? 'ok' : 'bad');
  $('station-text').textContent = text;
  $('station').className = 'connection' + (ok ? '' : ' offline');
}
function setSimple(on) {
  simple = on; if (on) followToday = true;
  document.body.classList.toggle('simple', on);
  window.scrollTo(0, 0);
  setView(on ? 'visits' : 'daily');
}

function render() {
  renderStation();
  if (simple) { renderSimple(); return; }
  if (view === 'daily') { renderDay(); return; }
  if (view === 'visits') { renderVisits(); return; }
  if (!snapshot) {
    for (const id of ['today', 'recent', 'attention']) $(id).textContent = '—';
    $('total').textContent = 'Ждём данные'; $('fixture-count').textContent = '0';
    $('latest-name').textContent = 'Ждём сканы'; $('latest-time').textContent = 'Новые появятся сами';
    $('fixture-grid').replaceChildren(); $('history-body').replaceChildren();
    $('history-note').textContent = ''; $('grid-empty').hidden = true;
    $('history-empty').hidden = false; $('history-empty').textContent = 'Данные ещё не загрузились.';
    return;
  }
  const current = now(), threshold = Number($('overdue').value);
  const fixtures = onRoute(mergeFixtures(snapshot.fixtures, registry), route);
  const recent = fixtures.filter(f => stateOf(f, current, threshold) === 'recent').length;
  const today = fixtures.reduce((sum, fixture) => sum + fixture.today, 0);
  $('today').textContent = today.toLocaleString('ru-RU');
  $('total').textContent = 'С полуночи по Алматы';
  $('recent').textContent = `${recent} / ${fixtures.length}`; $('recent-detail').textContent = `Убраны за последние ${threshold} мин`;
  $('attention').textContent = fixtures.length - recent; $('fixture-count').textContent = fixtures.length;
  const latest = fixtures.reduce((last, fixture) => fixture.received_at_utc > (last?.received_at_utc ?? 0) ? fixture : last, null);
  $('latest-name').textContent = latest ? fixtureName(latest) : 'Ждём сканы';
  $('latest-time').textContent = latest ? `${age(latest.received_at_utc, current)} · ${timeFormat.format(latest.received_at_utc * 1000)}` : 'Новые появятся сами';
  const visible = filtered(fixtures).filter(f => statusFilter === 'all' || (statusFilter === 'recent' ? stateOf(f, current, threshold) === 'recent' : stateOf(f, current, threshold) !== 'recent'));
  $('fixture-grid').replaceChildren(...visible.map(f => {
    const state = stateOf(f, current, threshold), card = element('article', 'fixture');
    const top = element('div', 'fixture-top'); top.append(icon(f.fixture_type), element('span', `badge ${state}`, labels[state]));
    const location = element('div', 'fixture-location', f.location || `Сеть ${f.network}`);
    const bottom = element('div', 'fixture-bottom'); bottom.append(element('span', 'fixture-age', age(f.received_at_utc, current)), element('span', 'fixture-today', `сегодня: ${f.today}`));
    card.append(top, element('h3', '', fixtureName(f)), location, bottom);
    card.title = `Метка: ${f.uid}\nСеть: ${f.network}\nПоследний скан: ${f.received_at_utc ? dateFormat.format(f.received_at_utc * 1000) : 'нет'}\nБраслет: ${f.bracelet || 'нет'}`;
    return card;
  }));
  $('grid-empty').hidden = visible.length > 0 || view !== 'overview';
  const locations = new Map(registry.map(f => [fixtureKey(f), f.location]));
  const scans = filtered(onRoute(snapshot.scans, route).map(s => ({ ...s, location: locations.get(fixtureKey(s)) || '' })));
  $('history-body').replaceChildren(...scans.map(s => {
    const tr = element('tr', newKeys.has(scanKey(s)) ? 'new' : '');
    const name = braceletName(s.bracelet);
    const device = element('td', '', name);
    tr.append(element('td', '', dateFormat.format(s.received_at_utc * 1000)),
      element('td', '', fixtureName(s)), element('td', '', s.location || '—'),
      device);
    return tr;
  }));
  $('history-empty').hidden = scans.length > 0;
  $('history-empty').textContent = 'Отметок пока нет.';
  $('history-note').textContent = `Отметок: ${scans.length}.`;
}
const titlesByView = { visits: 'День', overview: 'Места', history: 'Все отметки', daily: 'По часам' };
const subtitles = { visits: 'Уборки по графику, статусы и отчёт за день.', overview: 'Последняя отмеченная уборка каждой зоны.', history: 'Все полученные сканы.', daily: 'Сканы по часам.' };
function setView(next) {
  view = next;
  for (const name of ['visits', 'overview', 'daily', 'history']) { const button = $(`nav-${name}`); button.classList.toggle('selected', name === view); name === view ? button.setAttribute('aria-current', 'page') : button.removeAttribute('aria-current'); }
  $('page-title').firstChild.textContent = titlesByView[view];
  document.querySelector('.subtitle').textContent = subtitles[view];
  $('visits-panel').hidden = view !== 'visits';
  $('daily-panel').hidden = view !== 'daily';
  $('zones-view').hidden = view !== 'overview' && view !== 'history';
  $('day-controls').hidden = !usesDay();
  $('export').hidden = !(view === 'overview' || view === 'history');
  $('section-title').firstChild.textContent = view === 'overview' ? 'Когда убирали каждое место ' : 'Новые сверху ';
  $('section-caption').textContent = view === 'overview' ? 'Красным отмечено то, что давно не убирали.' : '';
  $('fixture-grid').hidden = view !== 'overview'; $('history-panel').hidden = view !== 'history';
  document.querySelector('.filters').hidden = view !== 'overview'; document.querySelector('.interval').hidden = true; $('fixture-count').hidden = view !== 'overview';
  render();
  if (usesDay() && !dayReady()) poll();
}
async function poll() {
  if (busy) return;
  if (followToday) reportDate.value = reportDateFormat.format(now() * 1000);
  // The daily snapshot carries the live fixtures and scans too, so request it whenever a day view is open.
  const requestedDay = usesDay() ? reportDate.value : undefined;
  busy = true; clearTimeout(pollTimer); $('refresh').disabled = true;
  try {
    const result = await window.koktem.snapshot(requestedDay || undefined);
    if (result?.ok) {
      const oldKeys = new Set(snapshot?.scans.map(scanKey) || []);
      newKeys = new Set(snapshot ? result.data.scans.filter(s => !oldKeys.has(scanKey(s))).map(scanKey) : []);
      const keepDay = !result.data.day && snapshot?.day;
      snapshot = result.data; if (keepDay) snapshot.day = keepDay;
      fetchedAt = result.fetchedAt; online = true;
      $('connection').className = 'connection'; $('connection-text').textContent = 'На связи'; $('banner').hidden = true;
      $('last-sync').textContent = `Обновлено ${timeFormat.format(fetchedAt)}`;
    } else {
      online = false;
      if (result?.blocked) { snapshot = null; fetchedAt = null; }
      $('connection').className = 'connection offline'; $('connection-text').textContent = result?.blocked ? 'Нет доступа' : result?.outdated ? 'Нужно обновление' : 'Нет связи';
      $('banner').hidden = false; $('banner').textContent = (result?.message || 'Связь прервалась. Повторяем автоматически.') + (snapshot ? ' Показаны последние полученные данные.' : '');
      $('last-sync').textContent = fetchedAt ? `Последнее обновление ${timeFormat.format(fetchedAt)}` : 'Данные не загружены';
    }
  } catch {
    online = false; $('connection').className = 'connection offline'; $('connection-text').textContent = 'Нет связи';
    $('banner').hidden = false; $('banner').textContent = 'Связь прервалась. Повторяем автоматически.';
  } finally {
    busy = false;
    document.body.classList.toggle('stale', !online); $('export').disabled = !online; render();
    $('refresh').disabled = false; const selectedDay = usesDay() ? reportDate.value : undefined;
    pollTimer = setTimeout(poll, selectedDay === requestedDay ? 5000 : 0);
  }
}
$('nav-visits').onclick = () => setView('visits');
$('nav-overview').onclick = () => setView('overview'); $('nav-history').onclick = () => setView('history');
$('nav-daily').onclick = () => setView('daily');
reportDate.onchange = () => { followToday = false; openVisit = null; render(); poll(); };
$('report-today').onclick = () => { followToday = true; openVisit = null; reportDate.value = reportDateFormat.format(now() * 1000); render(); poll(); };
function selectRoute(selection) {
  route = selection.value;
  document.querySelector('.eyebrow').textContent = route === 'hall' ? 'ХОЛЛ · БРАСЛЕТ 2' : 'САНУЗЕЛ · БРАСЛЕТ 1';
  for (const option of $('kind').options) option.hidden = option.value !== 'all' && routeFor(option.value) !== route;
  if ($('kind').selectedOptions[0].hidden) $('kind').value = 'all';
  render();
}
for (const input of document.querySelectorAll('input[name="route"]')) input.onchange = () => selectRoute(input);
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
    if (!result?.canceled) { $('toast').textContent = result?.ok ? `Выгружено сканов: ${result.count}.` : result?.message || 'Выгрузка не удалась.'; $('toast').hidden = false; setTimeout(() => $('toast').hidden = true, 5000); }
  } finally { $('export').disabled = !online; }
};
window.addEventListener('online', poll);
$('to-detail').onclick = () => setSimple(false); $('to-simple').onclick = () => setSimple(true);
document.body.classList.toggle('simple', simple);
selectRoute(document.querySelector('input[name="route"]:checked'));
setView(simple ? 'visits' : 'daily');
poll();
