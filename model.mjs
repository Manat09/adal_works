export const kinds = ['toilet', 'urinal', 'sink', 'garbage', 'floor', 'start', 'point', 'finish'];
export const titles = { toilet: 'Кабинка', urinal: 'Писсуары', sink: 'Раковины', garbage: 'Мусор', floor: 'Пол', start: 'Старт', point: 'Точка', finish: 'Финиш' };
export function routeFor(kind) {
  return kind === 'point' ? 'hall' : 'restroom';
}
export function onRoute(rows, route) {
  return route === 'all' ? rows : rows.filter(row => routeFor(row.fixture_type) === route);
}
export function braceletName(id) {
  if (id === '00009CB16C8FEE68') return 'Санузел · браслет 1';
  if (id === '000044EF6C8FEE68') return 'Холл · браслет 2';
  return id;
}
const hex = (value, size) => typeof value === 'string' && new RegExp(`^[0-9A-F]{${size}}$`).test(value);
const timestamp = value => Number.isSafeInteger(value) && value >= 1704067200 && value < 4102444800;
export function validFixture(row) {
  return row && hex(row.network, 8) && hex(row.bracelet, 16) && /^(?:[0-9A-F]{8}|[0-9A-F]{14})$/.test(row.uid)
    && kinds.includes(row.fixture_type) && Number.isInteger(row.fixture_id) && row.fixture_id > 0 && row.fixture_id <= 65535
    && timestamp(row.received_at_utc);
}
export function validateSnapshot(data) {
  return data && timestamp(data.now) && Number.isSafeInteger(data.total) && data.total >= 0
    && Number.isSafeInteger(data.today) && data.today >= 0
    && Array.isArray(data.fixtures) && data.fixtures.every(row => validFixture(row) && Number.isSafeInteger(row.today) && row.today >= 0)
    && Array.isArray(data.scans) && data.scans.length <= 500 && data.scans.every(row => validFixture(row) && hex(row.event, 16));
}
export const fixtureKey = row => `${row.network}:${row.fixture_type}:${row.fixture_id}`;
export const scanKey = row => `${row.network}:${row.bracelet}:${row.event}`;
export const fixtureName = row => row.fixture_type === 'point' && row.fixture_id <= 26
  ? `Точка ${String.fromCharCode(64 + row.fixture_id)}`
  : row.fixture_type === 'toilet' || row.fixture_id > 1 ? `${titles[row.fixture_type]} ${row.fixture_id}` : titles[row.fixture_type];
export function stateOf(row, now, overdueMinutes = 60) {
  if (row.received_at_utc == null) return 'unseen';
  if (row.received_at_utc > now + 60) return 'clock';
  return now - row.received_at_utc >= overdueMinutes * 60 ? 'overdue' : 'recent';
}
export function mergeFixtures(latest, registry) {
  const rows = new Map(latest.map(row => [fixtureKey(row), { ...row }]));
  for (const asset of registry) {
    const key = fixtureKey(asset);
    if (rows.has(key)) rows.set(key, { ...rows.get(key), location: asset.location });
    else rows.set(key, { ...asset, received_at_utc: null, bracelet: null, today: 0 });
  }
  return [...rows.values()].sort((a, b) => a.network.localeCompare(b.network)
    || kinds.indexOf(a.fixture_type) - kinds.indexOf(b.fixture_type) || a.fixture_id - b.fixture_id);
}
export function age(epoch, now) {
  if (epoch == null) return 'Сканов ещё не было';
  if (epoch > now + 60) return 'Проверьте часы устройства';
  const seconds = Math.max(0, now - epoch);
  if (seconds < 60) return 'Только что';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} мин назад`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds % 3600 / 60)} мин назад`;
  return `${Math.floor(seconds / 86400)} дн назад`;
}
export function filterRows(rows, search = '', kind = 'all') {
  const query = search.trim().toLowerCase();
  return rows.filter(row => (kind === 'all' || row.fixture_type === kind) &&
    (!query || [fixtureName(row), row.location, row.uid, row.bracelet, braceletName(row.bracelet), row.network, row.event].some(value => String(value ?? '').toLowerCase().includes(query))));
}
export function toCsv(scans) {
  const fields = ['network', 'bracelet', 'event', 'uid', 'fixture_type', 'fixture_id', 'received_at_utc'];
  const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
  return [fields.join(','), ...scans.map(row => fields.map(field => quote(row[field])).join(','))].join('\r\n') + '\r\n';
}

export const reportHours = Array.from({ length: 21 - 8 + 1 }, (_, index) => index + 8);

export function validDay(day, requestedDate) {
  return day?.date === requestedDate && Array.isArray(day.cells) && day.cells.every(cell =>
    cell && hex(cell.network, 8) && kinds.includes(cell.fixture_type)
    && Number.isInteger(cell.fixture_id) && cell.fixture_id > 0 && cell.fixture_id <= 65535
    && reportHours.includes(cell.hour) && Number.isSafeInteger(cell.scans) && cell.scans > 0
    && Array.isArray(cell.scan_times) && cell.scan_times.length === cell.scans && cell.scan_times.every(timestamp));
}
