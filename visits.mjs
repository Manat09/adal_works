// Turns the raw scans of one Almaty day into cleaning visits, hourly schedule
// slots and day metrics, following the customer's MVP spec (sections 11, 13, 14).
// Pure functions: shared by the web/desktop monitor and the Telegram bot.

export const ALMATY_OFFSET = 5 * 3600; // Asia/Almaty is UTC+5 all year.
export const MANDATORY = ['garbage:1', 'toilet:1', 'toilet:2', 'toilet:3', 'urinal:1', 'sink:1', 'floor:1'];
export const ZONE_CODES = {
  'garbage:1': 'М', 'toilet:1': 'К1', 'toilet:2': 'К2', 'toilet:3': 'К3',
  'urinal:1': 'П', 'sink:1': 'Р', 'floor:1': 'ПОЛ',
};
// Starting thresholds from the spec's video timing (section 13 C), in seconds.
const LIMITS = {
  toilet: [25, 240], urinal: [15, 180], sink: [50, 360], floor: [70, 480], garbage: [15, 240],
};
export const VISIT_LIMITS = [6 * 60, 25 * 60];
export const SETTINGS = {
  firstSlot: 10, lastSlot: 21,      // planned visits every hour, 10:00 … 21:00
  yellowAfter: 10 * 60, redAfter: 30 * 60, // Δ1 and Δ2
  autoClose: 30 * 60,               // a visit closes 30 min after its last mark
  slotWindow: 30 * 60,              // a visit belongs to a slot if it starts within ±30 min
};

const zoneKey = scan => `${scan.fixture_type}:${scan.fixture_id}`;
export const dayStart = date => Date.parse(date + 'T00:00:00Z') / 1000 - ALMATY_OFFSET;

/** Flattens the daily snapshot's hourly cells into time-ordered restroom marks. */
export function marksFromDay(day) {
  const marks = [];
  for (const cell of day?.cells || []) {
    if (cell.fixture_type === 'point') continue;
    for (const t of cell.scan_times) marks.push({ t, type: cell.fixture_type, id: cell.fixture_id, key: `${cell.fixture_type}:${cell.fixture_id}` });
  }
  return marks.sort((a, b) => a.t - b.t);
}

/** Groups marks into visits (spec section 11, "how marks become a visit"). */
export function buildVisits(marks, now, settings = SETTINGS) {
  const visits = [];
  let open = null;
  const close = (visit, end, closedBy) => { visit.end = end; visit.closedBy = closedBy; open = null; };
  for (const mark of marks) {
    if (open && mark.t - open.last > settings.autoClose) close(open, open.last, 'timeout');
    if (mark.type === 'start') {
      if (open && open.zones.size) close(open, open.last, 'restart');
      if (!open) { open = { start: mark.t, last: mark.t, zones: new Map(), order: [], flags: new Set() }; visits.push(open); }
      continue;
    }
    if (mark.type === 'finish') {
      if (open) { open.last = mark.t; close(open, mark.t, 'finish'); }
      continue;
    }
    if (!open) {
      open = { start: mark.t, last: mark.t, zones: new Map(), order: [], flags: new Set(['no_start']) };
      visits.push(open);
    }
    const duration = open.zones.size || !open.flags.has('no_start') ? mark.t - open.last : null;
    if (open.zones.has(mark.key)) open.flags.add('repeat');
    open.zones.set(mark.key, { t: mark.t, duration, type: mark.type });
    open.order.push(mark.key);
    open.last = mark.t;
  }
  if (open) {
    if (now - open.last > settings.autoClose) close(open, open.last, 'timeout');
    else { open.end = null; open.closedBy = null; }
  }
  return visits.map(v => finishVisit(v));
}

function finishVisit(v) {
  const zones = MANDATORY.map(key => {
    const zone = v.zones.get(key);
    if (!zone) return { key, code: ZONE_CODES[key], done: false };
    const [fast, slow] = LIMITS[zone.type] || [0, Infinity];
    const flag = zone.duration == null ? null : zone.duration < fast ? 'fast' : zone.duration > slow ? 'slow' : null;
    return { key, code: ZONE_CODES[key], done: true, t: zone.t, duration: zone.duration, flag };
  });
  const missing = zones.filter(z => !z.done).length;
  const flags = new Set(v.flags);
  if (zones.some(z => z.flag === 'fast')) flags.add('fast');
  if (zones.some(z => z.flag === 'slow')) flags.add('slow');
  if (v.closedBy && v.closedBy !== 'finish') flags.add('no_finish');
  const length = (v.end ?? v.last) - v.start;
  if (v.end != null && missing === 0 && length < VISIT_LIMITS[0]) flags.add('fast');
  if (length > VISIT_LIMITS[1]) flags.add('slow');
  return { start: v.start, end: v.end, last: v.last, open: v.end == null, zones, missing, complete: missing === 0, flags: [...flags], order: v.order.map(k => ZONE_CODES[k] || k) };
}

/** Matches visits to hourly plan slots and gives each slot a colour (spec section 14). */
export function scheduleDay(date, visits, now, settings = SETTINGS) {
  const midnight = dayStart(date);
  const used = new Set();
  const slots = [];
  for (let hour = settings.firstSlot; hour <= settings.lastSlot; hour++) {
    const plan = midnight + hour * 3600;
    const index = visits.findIndex((v, i) => !used.has(i) && Math.abs(v.start - plan) <= settings.slotWindow);
    const visit = index >= 0 ? visits[index] : null;
    if (visit) used.add(index);
    slots.push({ hour, plan, visit, ...slotStatus(plan, visit, now, settings) });
  }
  const extra = visits.filter((_, i) => !used.has(i));
  return { slots, extra };
}

function slotStatus(plan, visit, now, s) {
  if (!visit) {
    if (now < plan) return { status: 'planned', reason: 'Запланирована' };
    if (now < plan + s.yellowAfter) return { status: 'waiting', reason: 'Ожидается' };
    if (now < plan + s.redAfter) return { status: 'yellow', reason: 'Уборка не начата' };
    return { status: 'red', reason: 'Уборка пропущена' };
  }
  const late = visit.start - plan;
  if (visit.missing >= 3 && !visit.open) return { status: 'red', reason: `Пропущено зон: ${visit.missing}` };
  if (visit.open) return { status: 'progress', reason: 'Идёт уборка' };
  const reasons = [];
  if (late > s.yellowAfter) reasons.push(`опоздание ${Math.round(late / 60)} мин`);
  if (visit.missing) reasons.push(`пропущено зон: ${visit.missing}`);
  if (visit.flags.includes('fast')) reasons.push('слишком быстро');
  return reasons.length ? { status: 'yellow', reason: cap(reasons.join(', ')) } : { status: 'green', reason: 'Вовремя и полностью' };
}
const cap = text => text[0].toUpperCase() + text.slice(1);

/** Day metrics (spec section 13 A–C) over slots whose time has come. */
export function dayMetrics(schedule, visits, now, settings = SETTINGS) {
  const due = schedule.slots.filter(s => now >= s.plan + settings.redAfter || (s.visit && !s.visit.open));
  const onTime = due.filter(s => s.visit && s.visit.start - s.plan <= settings.yellowAfter).length;
  const missed = due.filter(s => !s.visit).length;
  const closed = visits.filter(v => !v.open);
  const complete = closed.filter(v => v.complete).length;
  let maxGap = 0;
  const sorted = [...visits].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) maxGap = Math.max(maxGap, sorted[i].start - (sorted[i - 1].end ?? sorted[i - 1].last));
  const pct = (a, b) => b ? Math.round(a / b * 100) : null;
  return {
    planned: schedule.slots.length, due: due.length, onTime, missed, visits: visits.length, extra: schedule.extra.length,
    onTimePct: pct(onTime, due.length), completePct: pct(complete, closed.length), maxGap,
  };
}

/** Everything the "Визиты" screen and the bot need, from one daily snapshot. */
export function analyseDay(day, now) {
  const visits = buildVisits(marksFromDay(day), now);
  const schedule = scheduleDay(day.date, visits, now);
  return { visits, schedule, metrics: dayMetrics(schedule, visits, now) };
}
