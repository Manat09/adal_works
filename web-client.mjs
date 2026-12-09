// Browser replacement for the desktop app's preload bridge (window.koktem).
// The site is open to anyone with the link: it carries its own read-only,
// revocable monitor code (label 'Koktem web monitor (GitHub Pages)' in
// koktem_monitor_clients). Revoking it shows a sign-in form for a personal code.
import { toCsv, onRoute, validateSnapshot, validDay } from './model.mjs';

const ENDPOINT = 'https://rxkrjxmdlfiyksaaeeyr.supabase.co/functions/v1/koktem-monitor';
const KEY = 'koktem-monitor-access';
const SITE_CODE = 'YCsyPd9hg9j3xLeUwovcDcJk0bY1NaIRsIJq05Yay7c';
const valid = code => /^[A-Za-z0-9_-]{43}$/.test(code);
const $ = id => document.getElementById(id);
let waiting = null; // resolves once the viewer signs in

const stored = () => sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || SITE_CODE;
function forget() { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); }
function askForCode(message) {
  $('signin').hidden = false;
  $('signin-error').hidden = !message; $('signin-error').textContent = message || '';
  $('access-code').value = ''; $('access-code').focus();
  return waiting ||= new Promise(resolve => {
    $('signin-form').onsubmit = event => {
      event.preventDefault();
      const code = $('access-code').value.trim();
      if (!valid(code)) { $('signin-error').hidden = false; $('signin-error').textContent = 'This is not a valid access code. Check it and try again.'; return; }
      forget();
      ($('remember').checked ? localStorage : sessionStorage).setItem(KEY, code);
      $('signin').hidden = true; waiting = null; resolve();
    };
  });
}

async function readSnapshot(day) {
  if (day !== undefined && (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day))) return { ok: false, message: 'Choose a valid date.' };
  if (!valid(stored())) { forget(); await askForCode(); }
  try {
    const url = new URL(ENDPOINT);
    if (day) { url.searchParams.set('day', day); url.searchParams.set('through', '21'); }
    const response = await fetch(url, { headers: { 'x-koktem-monitor-token': stored() }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: AbortSignal.timeout(25000) });
    if ([401, 403].includes(response.status)) {
      if (stored() === SITE_CODE) sessionStorage.setItem(KEY, 'revoked');
      else forget();
      askForCode('This access code is not valid or has been revoked. Ask your administrator for a new one.');
      return { ok: false, blocked: true, message: 'Sign in with a valid access code to see scans.' };
    }
    if (!response.ok) throw new Error('unavailable');
    const data = await response.json();
    if (!validateSnapshot(data) || (day && !validDay(data.day, day))) {
      return { ok: false, outdated: true, message: 'The cloud sent data this version of the monitor cannot read. Reload the page.' };
    }
    return { ok: true, data, fetchedAt: Date.now() };
  } catch { return { ok: false, message: 'Unable to reach the cloud. Check your internet connection; retrying automatically.' }; }
}

window.koktem = {
  snapshot: readSnapshot,
  async exportCsv(route = 'all') {
    const snapshot = await readSnapshot();
    if (!snapshot.ok) return { ok: false, message: snapshot.message };
    const scans = onRoute(snapshot.data.scans, route);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\ufeff' + toCsv(scans)], { type: 'text/csv' }));
    link.download = `koktem-scans-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return { ok: true, count: scans.length };
  },
};
$('sign-out').hidden = stored() === SITE_CODE;
$('sign-out').onclick = () => { forget(); location.reload(); };
