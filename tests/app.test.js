const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const appJsSource = fs.readFileSync(path.join(ROOT, 'www', 'app.js'), 'utf8');
const styleCssSource = fs.readFileSync(path.join(ROOT, 'www', 'style.css'), 'utf8');
const indexHtmlSource = fs.readFileSync(path.join(ROOT, 'www', 'index.html'), 'utf8');

function createMockElement(tagName, id = '') {
  const listeners = {};
  const attrs = {};
  const classSet = new Set();
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    textContent: '',
    innerHTML: '',
    value: '',
    checked: false,
    hidden: false,
    open: false,
    style: {},
    children: [],
    className: '',
    focused: false,
    classList: {
      add: (...cls) => cls.forEach(c => classSet.add(c)),
      remove: (...cls) => cls.forEach(c => classSet.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classSet.has(c)) classSet.delete(c);
          else classSet.add(c);
        } else if (force) {
          classSet.add(c);
        } else {
          classSet.delete(c);
        }
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    addEventListener(type, fn) {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    dispatchEvent(evt) {
      (listeners[evt.type] || []).forEach(fn => fn(evt));
    },
    click() {
      this.dispatchEvent({ type: 'click', preventDefault() {} });
    },
    focus() { this.focused = true; },
    appendChild(child) { this.children.push(child); return child; },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      return child;
    },
    closest() { return createMockElement('div'); },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
  return el;
}

function loadAppInSandbox({ nativeBridge = null, storedState = null, storedSettings = null } = {}) {
  const storage = new Map();
  if (storedState) storage.set('barrierefrei_schrittzaehler_state_v2', JSON.stringify(storedState));
  if (storedSettings) storage.set('barrierefrei_schrittzaehler_settings_v2', JSON.stringify(storedSettings));

  const elements = new Map();
  const ids = [
    'sr-announcements', 'btn-read-aloud', 'btn-settings-toggle',
    'tab-today', 'tab-week', 'tab-month', 'tab-year',
    'view-today', 'view-week', 'view-month', 'view-year',
    'today-steps', 'today-progress-text', 'today-remaining-text',
    'today-progress-bar', 'today-progress-fill', 'goal-btn-label',
    'btn-open-goal-modal', 'sensor-status-text', 'btn-toggle-tracking',
    'btn-step-simulate', 'btn-reset-today',
    'today-duration', 'today-distance', 'today-distance-sub',
    'today-calories', 'today-pace', 'today-pace-sub',
    'hourly-tbody', 'week-tbody', 'week-avg', 'week-total', 'week-distance', 'week-calories', 'week-best-day',
    'month-tbody', 'month-total', 'month-avg', 'month-duration', 'month-distance', 'month-goal-rate',
    'year-tbody', 'year-total', 'year-avg', 'year-distance', 'year-calories', 'year-best-month',
    'goal-dialog', 'btn-close-goal-dialog', 'btn-save-goal-choice', 'custom-goal-input',
    'settings-dialog', 'btn-close-settings', 'btn-save-settings',
    'setting-daily-goal', 'setting-weight', 'setting-step-length',
    'setting-shake', 'setting-speech-interval', 'setting-sound', 'setting-vibration', 'setting-theme',
    'btn-export-data', 'btn-reset-data'
  ];
  ids.forEach(id => {
    const tag = id.includes('dialog') ? 'dialog' : (id.startsWith('btn-') || id.startsWith('tab-') ? 'button' : 'div');
    elements.set(id, createMockElement(tag, id));
  });

  const presetButtons = [3000, 5000, 6000, 8000, 10000].map(val => {
    const btn = createMockElement('button');
    btn.setAttribute('data-goal', String(val));
    return btn;
  });

  const docListeners = {};
  const winListeners = {};
  const body = createMockElement('body');

  const document = {
    body,
    hidden: false,
    activeElement: body,
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: (sel) => (sel === '.btn-preset' ? presetButtons : []),
    createElement: (tag) => createMockElement(tag),
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    }
  };

  const spoken = [];
  const vibrated = [];

  const windowObj = {
    document,
    AndroidBridge: nativeBridge,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    navigator: {
      vibrate: (p) => vibrated.push(p)
    },
    speechSynthesis: {
      cancel() {},
      getVoices: () => [],
      speak: (u) => spoken.push(u.text)
    },
    SpeechSynthesisUtterance: function (text) { this.text = text; },
    confirm: () => true,
    URL: {
      createObjectURL: () => 'blob:mock',
      revokeObjectURL: () => {}
    },
    Blob: function (parts) { this.parts = parts; },
    addEventListener: (type, fn) => {
      winListeners[type] = winListeners[type] || [];
      winListeners[type].push(fn);
    },
    dispatchKeydown(key, overrides = {}) {
      let defaultPrevented = false;
      const evt = {
        key,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        preventDefault() { defaultPrevented = true; },
        ...overrides
      };
      (winListeners.keydown || []).forEach(fn => fn(evt));
      return { defaultPrevented };
    }
  };
  windowObj.window = windowObj;

  const sandbox = {
    window: windowObj,
    document,
    localStorage: windowObj.localStorage,
    navigator: windowObj.navigator,
    SpeechSynthesisUtterance: windowObj.SpeechSynthesisUtterance,
    confirm: windowObj.confirm,
    URL: windowObj.URL,
    Blob: windowObj.Blob,
    console,
    setTimeout: (fn) => { fn(); return 0; },
    clearTimeout: () => {}
  };

  vm.createContext(sandbox);
  vm.runInContext(appJsSource, sandbox);
  (docListeners.DOMContentLoaded || []).forEach(fn => fn());

  return {
    app: windowObj.__stepCounterApp,
    window: windowObj,
    document,
    elements,
    presetButtons,
    spoken,
    vibrated
  };
}

test('app.js has valid JavaScript syntax', () => {
  assert.doesNotThrow(() => new vm.Script(appJsSource));
});

test('getLocalDateString formats local calendar date as YYYY-MM-DD', () => {
  const { app } = loadAppInSandbox({ storedSettings: { goalChosen: true } });
  const d = new Date(2026, 2, 5, 0, 30, 0); // March 5, 2026 00:30 local
  assert.equal(app.getLocalDateString(d), '2026-03-05');
});

test('clampNumber clamps out-of-range and invalid values safely', () => {
  const { app } = loadAppInSandbox({ storedSettings: { goalChosen: true } });
  assert.equal(app.clampNumber('-500', 500, 100000, 6000), 500);
  assert.equal(app.clampNumber('250000', 500, 100000, 6000), 100000);
  assert.equal(app.clampNumber('abc', 500, 100000, 6000), 6000);
  assert.equal(app.clampNumber('8000', 500, 100000, 6000), 8000);
});

test('addSteps accumulates duration proportionally instead of 1 minute per single step', () => {
  const { app, elements } = loadAppInSandbox({ storedSettings: { goalChosen: true } });
  app.getState().isTracking = true;

  for (let i = 0; i < 100; i++) {
    app.addSteps(1, { silent: true });
  }

  assert.equal(app.getState().todaySteps, 100);
  assert.equal(app.getState().todayDurationMinutes, 1);
  assert.equal(elements.get('today-duration').textContent, '1 Min.');
  assert.equal(elements.get('today-pace').textContent, '100 /min');
});

test('date rollover archives previous day and resets today counters', () => {
  const { app } = loadAppInSandbox({
    storedSettings: { goalChosen: true, dailyGoal: 5000 },
    storedState: {
      realDataVersion: 2,
      isTracking: false,
      todaySteps: 5200,
      todayDurationMinutes: 52,
      currentDate: '2020-01-01',
      hourlyData: { '10:00 - 11:00': { steps: 5200, duration: 52, distance: '3.90' } },
      history: [],
      lastAnnouncedStepMilestone: 5000
    }
  });

  assert.equal(app.getState().todaySteps, 0);
  assert.equal(app.getState().history.length, 1);
  assert.equal(app.getState().history[0].date, '2020-01-01');
  assert.equal(app.getState().history[0].steps, 5200);
  assert.equal(app.getState().history[0].goalReached, true);
});

test('Space shortcut does not hijack focused buttons and shortcuts pause when dialog is open', () => {
  const { window, document, elements, spoken } = loadAppInSandbox({
    storedSettings: { goalChosen: true }
  });
  spoken.length = 0;

  // Focus is on a button -> Space must NOT call preventDefault or speak
  document.activeElement = elements.get('btn-toggle-tracking');
  const resBtn = window.dispatchKeydown(' ');
  assert.equal(resBtn.defaultPrevented, false);
  assert.equal(spoken.length, 0);

  // Focus is on body, dialog is open -> 's' must NOT trigger background speech
  document.activeElement = document.body;
  elements.get('settings-dialog').open = true;
  const resDialog = window.dispatchKeydown('s');
  assert.equal(resDialog.defaultPrevented, false);
  assert.equal(spoken.length, 0);

  // Dialog closed, focus on body -> 's' speaks status
  elements.get('settings-dialog').open = false;
  const resBody = window.dispatchKeydown('s');
  assert.equal(resBody.defaultPrevented, true);
  assert.equal(spoken.length, 1);
});

test('AndroidBridge syncs running service, steps, settings, and reset-all stops native tracking', () => {
  const calls = [];
  const mockBridge = {
    isNativeAndroid: () => true,
    isTrackingServiceRunning: () => true,
    getTodaySteps: () => 250,
    syncSettings: (shake, vib) => calls.push(['syncSettings', shake, vib]),
    startNativeTracking: () => calls.push(['startNativeTracking']),
    stopNativeTracking: () => calls.push(['stopNativeTracking']),
    resetTodaySteps: () => calls.push(['resetTodaySteps']),
    speakText: (t) => calls.push(['speakText', t]),
    vibrate: (ms) => calls.push(['vibrate', ms])
  };

  const { app, elements } = loadAppInSandbox({
    nativeBridge: mockBridge,
    storedSettings: { goalChosen: true }
  });

  // On load, should sync native tracking=true and 250 steps
  assert.equal(app.getState().isTracking, true);
  assert.equal(app.getState().todaySteps, 250);
  assert.ok(calls.some(c => c[0] === 'syncSettings'));

  // Clicking reset-all must stop native tracking and reset native steps
  elements.get('btn-reset-data').click();
  assert.equal(app.getState().isTracking, false);
  assert.equal(app.getState().todaySteps, 0);
  assert.ok(calls.some(c => c[0] === 'stopNativeTracking'));
  assert.ok(calls.some(c => c[0] === 'resetTodaySteps'));
});

test('CSS meets 52px minimum touch target guideline and HTML has required ARIA attributes', () => {
  assert.match(styleCssSource, /--min-touch-target:\s*52px/);
  assert.doesNotMatch(styleCssSource, /\.btn-header\s*\{[^}]*min-height:\s*48px/);
  assert.doesNotMatch(styleCssSource, /\.btn-close\s*\{[^}]*min-height:\s*44px/);
  assert.match(indexHtmlSource, /id="sr-announcements"[^>]*aria-live="assertive"/);
  assert.match(indexHtmlSource, /id="btn-toggle-tracking"[^>]*aria-pressed="false"/);
});

test('App only speaks while open/visible and counts silently in background', () => {
  const bridgeSpeeches = [];
  const mockBridge = {
    isNativeAndroid: () => true,
    isTrackingServiceRunning: () => true,
    getTodaySteps: () => 0,
    syncSettings: () => {},
    speakText: (t) => bridgeSpeeches.push(t),
    vibrate: () => {}
  };

  const { app, window, document } = loadAppInSandbox({
    nativeBridge: mockBridge,
    storedSettings: { goalChosen: true, dailyGoal: 1000, speechInterval: 500, shakeEnabled: true }
  });
  bridgeSpeeches.length = 0;

  // App geht in den Hintergrund -> darf nur noch zählen, nicht sprechen
  window.onNativePause();
  document.hidden = true;
  assert.equal(app.isAppVisible(), false);

  window.onNativeStepUpdate(500);
  window.onNativeStepUpdate(1000);
  window.onNativeShakeDetected();
  app.speakText('Darf im Hintergrund nicht gesprochen werden');

  assert.equal(app.getState().todaySteps, 1000);
  assert.equal(bridgeSpeeches.length, 0);

  // App wird wieder geöffnet -> darf wieder sprechen
  document.hidden = false;
  window.onNativeResume();
  assert.equal(app.isAppVisible(), true);

  window.onNativeShakeDetected();
  assert.equal(bridgeSpeeches.length, 1);
});
