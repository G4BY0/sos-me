// caution.men — page logic

const HOLD_MS = 1600;           // how long the button must be held
const TRACK_EVERY_MS = 15_000;  // how often live location is sent
const POS_WAIT_MS = 5_000;      // how long to wait for a location before sending anyway
const RING_LEN = 590.6;         // 2π·94

const LS = { token: 'sos.token', exp: 'sos.exp', name: 'sos.name', note: 'sos.note', alert: 'sos.alert' };
const $ = (s) => document.querySelector(s);
const store = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  del: (...ks) => ks.forEach((k) => localStorage.removeItem(k)),
};

/* ───────── utils ───────── */

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('is-active', s.id === id));
  $('#btn-menu').hidden = !['s-ready', 's-paused'].includes(id);
}

let toastT;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

async function api(path, data) {
  try {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: store.get(LS.token), ...data }),
    });
    return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: {} }; // offline
  }
}

const vibrate = (p) => navigator.vibrate?.(p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ───────── location ───────── */

let lastPos = null;
let watchId = null;

function setLoc(state, text) {
  const led = $('#chip-loc .led');
  led.className = 'led ' + state;
  $('#loc-t').textContent = text;
}

function startWatch() {
  if (!('geolocation' in navigator)) return setLoc('bad', 'No GPS');
  if (watchId !== null) return;
  setLoc('wait', 'Finding location…');
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      lastPos = p;
      setLoc('ok', `Location ready · ±${Math.round(p.coords.accuracy)} m`);
    },
    (e) => {
      if (e.code === e.PERMISSION_DENIED) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
        setLoc('bad', 'Location blocked');
      }
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 },
  );
}

async function initLocation() {
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' });
    if (perm?.state === 'granted') return startWatch();
    if (perm?.state === 'denied') return setLoc('bad', 'Location blocked');
  } catch {}
  setLoc('', 'Turn on location');
}

async function waitForPos(ms) {
  const t0 = Date.now();
  while (!lastPos && Date.now() - t0 < ms) await sleep(200);
  return lastPos;
}

const posPayload = (p) => (p ? { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy } : {});

/* ───────── boot ───────── */

async function boot() {
  const token = store.get(LS.token);
  const exp = Number(store.get(LS.exp) || 0);
  if (!token || exp < Date.now()) return toLock();

  const r = await api('/api/check');
  if (r.status === 401) return toLock('Your access expired. Ask for the new code.');
  if (r.data.paused) return show('s-paused');

  const active = JSON.parse(store.get(LS.alert) || 'null');
  if (active && active.until > Date.now()) return resumeAlert(active);
  toReady();
}

function toLock(msg = '') {
  store.del(LS.token, LS.exp, LS.alert);
  $('#lock-err').textContent = msg;
  $('#in-name').value = store.get(LS.name) || '';
  show('s-lock');
}

function toReady() {
  document.body.dataset.mode = '';
  const name = store.get(LS.name) || '';
  $('#hello').textContent = name ? `Hi, ${name}` : 'Hi';
  const note = store.get(LS.note);
  $('#note-t').textContent = note || 'Add a note';
  show('s-ready');
  initLocation();
}

/* ───────── code entry ───────── */

$('#in-code').addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
});

$('#f-lock').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('#in-code').value.trim();
  const name = $('#in-name').value.trim();
  const err = $('#lock-err');
  if (!code) return fail('Enter the code.', '#in-code');
  if (!name) return fail('Tell us your name.', '#in-name');

  const btn = $('#btn-unlock');
  btn.classList.add('loading');
  btn.disabled = true;
  const r = await api('/api/unlock', { code });
  btn.classList.remove('loading');
  btn.disabled = false;

  if (r.ok) {
    store.set(LS.token, r.data.token);
    store.set(LS.exp, String(r.data.exp));
    store.set(LS.name, name);
    err.textContent = '';
    vibrate(20);
    return r.data.paused ? show('s-paused') : toReady();
  }
  if (r.status === 401) return fail('Wrong code.', '#in-code');
  if (r.status === 429) return fail('Too many attempts. Try again in a few minutes.');
  return fail('No connection. Try again.');

  function fail(msg, focus) {
    err.textContent = msg;
    const card = $('#f-lock');
    card.classList.remove('shake');
    void card.offsetWidth;
    card.classList.add('shake');
    vibrate([30, 40, 30]);
    if (focus) $(focus).focus();
  }
});

/* ───────── press and hold ───────── */

const sosBtn = $('#sos');
const ring = $('#ring');
const hint = $('#hint');
let holdStart = 0;
let raf = 0;

function holdBegin(e) {
  if (e.button > 0) return;
  e.preventDefault();
  try { if (e.pointerId !== undefined) sosBtn.setPointerCapture(e.pointerId); } catch {}
  startWatch(); // ask for location permission right away if needed
  holdStart = performance.now();
  sosBtn.classList.add('holding');
  hint.textContent = 'Keep holding…';
  hint.classList.add('go');
  vibrate(15);
  raf = requestAnimationFrame(tick);
}

function tick(now) {
  const t = Math.min((now - holdStart) / HOLD_MS, 1);
  ring.style.strokeDashoffset = String(RING_LEN * (1 - t));
  if (t >= 1) {
    holdEnd(true);
    trigger();
    return;
  }
  raf = requestAnimationFrame(tick);
}

function holdEnd(fired = false) {
  if (!holdStart) return;
  cancelAnimationFrame(raf);
  holdStart = 0;
  sosBtn.classList.remove('holding');
  hint.classList.remove('go');
  hint.textContent = fired ? '' : 'Press and hold';
  ring.style.transition = 'stroke-dashoffset .45s cubic-bezier(.22,1,.36,1)';
  ring.style.strokeDashoffset = String(RING_LEN);
  setTimeout(() => (ring.style.transition = ''), 460);
}

sosBtn.addEventListener('pointerdown', holdBegin);
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => sosBtn.addEventListener(ev, () => holdEnd()));
sosBtn.addEventListener('contextmenu', (e) => e.preventDefault());
sosBtn.addEventListener('keydown', (e) => {
  if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !holdStart) holdBegin(e);
});
sosBtn.addEventListener('keyup', (e) => (e.key === ' ' || e.key === 'Enter') && holdEnd());

$('#chip-loc').addEventListener('click', () => {
  if ($('#chip-loc .led').classList.contains('bad')) {
    toast('Enable location in your browser settings', 3600);
  }
  startWatch();
});
$('#chip-note').addEventListener('click', () => openSheet('#sh-note'));

/* ───────── alert ───────── */

let alert = null; // { id, until }
let trackTimer = 0;
let clockTimer = 0;
let lastSentAt = 0;
let wakeLock = null;

async function trigger() {
  vibrate([80, 60, 80, 60, 200]);
  stopTracking();
  document.body.dataset.mode = 'sent';
  setSent('sending');
  show('s-sent');
  keepAwake();

  const pos = lastPos || (await waitForPos(POS_WAIT_MS));
  let battery;
  try { battery = (await navigator.getBattery?.())?.level; } catch {}

  const payload = { name: store.get(LS.name), note: store.get(LS.note) || '', battery, ...posPayload(pos) };

  // keep retrying until it goes through (no signal)
  for (let i = 0; ; i++) {
    const r = await api('/api/sos', payload);
    if (r.ok) {
      alert = { id: r.data.id, until: Date.now() + (r.data.liveMinutes || 15) * 60_000 };
      store.set(LS.alert, JSON.stringify(alert));
      lastSentAt = pos ? Date.now() : 0;
      setSent('sent');
      startTracking();
      return;
    }
    if (r.status === 401) return toLock('Your access expired. Call 911 if it\'s urgent.');
    if (r.status === 423) return show('s-paused');
    setSent('retry', i);
    await sleep(Math.min(3000 + i * 1000, 10_000));
    if (!$('#s-sent').classList.contains('is-active')) return;
  }
}

function setSent(state, attempt = 0) {
  const orb = $('#orb');
  orb.classList.toggle('done', state === 'sent');
  orb.classList.remove('safe');
  $('#live').hidden = state !== 'sent';
  $('#btn-safe').hidden = state !== 'sent';
  $('#btn-again').hidden = state !== 'sent';
  const eb = $('#sent-eyebrow');
  eb.classList.toggle('ok', state === 'sent');
  if (state === 'sending') {
    eb.textContent = 'Sending…';
    $('#sent-title').textContent = 'Alerting now.';
    $('#sent-lede').textContent = 'If it\'s safe, stay where you are.';
  } else if (state === 'retry') {
    eb.textContent = 'No connection';
    $('#sent-title').textContent = 'Retrying…';
    $('#sent-lede').textContent = `Attempt ${attempt + 2}. Don't close this page. If you can, call 911.`;
  } else {
    eb.textContent = 'Alert sent';
    $('#sent-title').textContent = 'They\'ve been notified.';
    $('#sent-lede').textContent = lastPos
      ? 'They got your name and location. If it\'s safe, stay where you are.'
      : 'They got your name. Your location will be sent as soon as your phone gets it — allow it if asked.';
  }
}

function resumeAlert(a) {
  alert = a;
  document.body.dataset.mode = 'sent';
  setSent('sent');
  show('s-sent');
  keepAwake();
  startTracking();
}

function startTracking() {
  startWatch();
  const tickClock = () => {
    const left = Math.max(0, alert.until - Date.now());
    const m = Math.floor(left / 60_000);
    const s = Math.floor((left % 60_000) / 1000);
    $('#live-t').textContent = `${m}:${String(s).padStart(2, '0')}`;
    if (!left) {
      stopTracking();
      store.del(LS.alert);
      $('#live').hidden = true;
      $('#sent-lede').textContent = 'Live location ended. You can send another alert if needed.';
    }
  };
  tickClock();
  clockTimer = setInterval(tickClock, 1000);

  const sendPos = async () => {
    if (!alert || !lastPos || lastPos.timestamp <= lastSentAt) return;
    const p = lastPos;
    const r = await api('/api/track', { id: alert.id, ...posPayload(p) });
    if (r.ok) lastSentAt = p.timestamp;
  };
  sendPos();
  trackTimer = setInterval(sendPos, TRACK_EVERY_MS);
}

function stopTracking() {
  clearInterval(trackTimer);
  clearInterval(clockTimer);
  wakeLock?.release?.().catch(() => {});
  wakeLock = null;
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && alert && !wakeLock) keepAwake();
});

$('#btn-safe').addEventListener('click', async () => {
  const btn = $('#btn-safe');
  btn.disabled = true;
  const r = await api('/api/safe', { id: alert?.id });
  btn.disabled = false;
  if (!r.ok && r.status !== 401) return toast('Couldn\'t send. Try again.');
  stopTracking();
  alert = null;
  store.del(LS.alert);
  vibrate(30);
  document.body.dataset.mode = 'safe';
  $('#orb').classList.add('safe');
  $('#sent-eyebrow').textContent = 'All good';
  $('#sent-title').textContent = 'We let them know you\'re OK.';
  $('#sent-lede').textContent = 'Location sharing stopped.';
  $('#live').hidden = true;
  $('#btn-safe').hidden = true;
  setTimeout(toReady, 2600);
});

$('#btn-again').addEventListener('click', trigger);
$('#btn-retry').addEventListener('click', () => { show('s-loading'); boot(); });

/* ───────── settings sheet ───────── */

const sheet = $('#sheet');
function openSheet(focus) {
  $('#sh-name').value = store.get(LS.name) || '';
  $('#sh-note').value = store.get(LS.note) || '';
  const exp = Number(store.get(LS.exp) || 0);
  $('#sh-exp').textContent = exp
    ? `This phone is activated until ${new Date(exp).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.`
    : '';
  sheet.showModal();
  if (focus) setTimeout(() => $(focus).focus(), 80);
}
$('#btn-menu').addEventListener('click', () => openSheet());
sheet.addEventListener('click', (e) => e.target === sheet && sheet.close());
sheet.addEventListener('close', () => {
  if (sheet.returnValue === 'logout') {
    if (confirm('Deactivate this phone? You\'ll need the code again.')) {
      store.del(LS.token, LS.exp, LS.alert, LS.note);
      return toLock();
    }
    return;
  }
  if (sheet.returnValue === 'save') {
    const name = $('#sh-name').value.trim();
    if (name) store.set(LS.name, name);
    const note = $('#sh-note').value.trim();
    note ? store.set(LS.note, note) : store.del(LS.note);
    toReady();
    toast('Saved');
  }
  sheet.returnValue = '';
});

/* ───────── PWA ───────── */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

boot();
