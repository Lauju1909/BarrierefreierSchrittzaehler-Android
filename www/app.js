/**
 * Barrierefreier Schrittzähler
 * Optimiert für TalkBack, Screenreader, Sprachausgabe & Haptik
 * Entwickelt für blinde und sehbehinderte Menschen
 * Autor: Laurin Schneider (Lauju1909)
 */

(function () {
  'use strict';

  // ==========================================
  // 1. ZUSTAND & EINSTELLUNGEN
  // ==========================================
  const STORAGE_KEY_STATE = 'barrierefrei_schrittzaehler_state_v2';
  const STORAGE_KEY_SETTINGS = 'barrierefrei_schrittzaehler_settings_v2';

  // ==========================================
  // 0. HILFSFUNKTIONEN (Lokales Datum & Validierung)
  // ==========================================
  function getLocalDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function clampNumber(value, min, max, fallback) {
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  }

  // Standard-Einstellungen
  let settings = {
    dailyGoal: 6000,          // Standardziel (vom Nutzer frei wählbar)
    goalChosen: false,        // Hat der Nutzer bereits bewusst ein Ziel gewählt?
    weightKg: 75,
    stepLengthCm: 75,
    shakeEnabled: true,
    speechInterval: 1000,     // Alle 1000 Schritte Ansage
    soundEnabled: true,
    vibrationEnabled: true,
    theme: 'theme-yellow-black'
  };

  // Anwendungszustand - Beginnt strikt mit ECHTEN DATEN (0 Schritte)
  // Beim Start ist die Schrittzählung erst einmal ABGESCHALTET (isTracking: false)
  let state = {
    realDataVersion: 2,
    isTracking: false,        // Beim Start erst mal abgeschaltet!
    todaySteps: 0,            // Echte Daten: Start bei 0 Schritten!
    todayDurationMinutes: 0,  // Start bei 0 Minuten
    currentDate: getLocalDateString(),
    hourlyData: {},           // Echte stündliche Erfassung (nur bei Schritten)
    history: [],              // Echte Tagesaufzeichnungen vergangener Tage
    lastAnnouncedStepMilestone: 0
  };

  // Audio-Kontext für barrierefreie Earcons
  let audioCtx = null;
  let isAppInForeground = !document.hidden;

  function isAppVisible() {
    return isAppInForeground && !document.hidden;
  }

  function stopSpeech() {
    if ('speechSynthesis' in window && typeof window.speechSynthesis.cancel === 'function') {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {
        console.warn('Could not cancel speechSynthesis', e);
      }
    }
  }

  // ==========================================
  // 2. AUDIO SYNTHESIS & EARCONS (Web Audio API)
  // ==========================================
  function initAudioContext() {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (AudioContextClass) {
        audioCtx = new AudioContextClass();
      }
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      const resumePromise = audioCtx.resume();
      if (resumePromise && typeof resumePromise.catch === 'function') {
        resumePromise.catch(() => {});
      }
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.15) {
    if (!settings.soundEnabled || !isAppVisible()) return;
    try {
      initAudioContext();
      if (!audioCtx) return;

      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

      gain.gain.setValueAtTime(volume, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (e) {
      console.warn('Audio playback error', e);
    }
  }

  // Barrierefreie Sound-Effekte (Earcons)
  const soundEffects = {
    click: () => playTone(600, 0.08, 'triangle', 0.1),
    tabSwitch: () => {
      playTone(440, 0.06, 'sine', 0.12);
      setTimeout(() => playTone(554.37, 0.08, 'sine', 0.12), 60);
    },
    stepTick: () => playTone(300, 0.04, 'sine', 0.05),
    milestone: () => {
      playTone(523.25, 0.15, 'sine', 0.15); // C5
      setTimeout(() => playTone(659.25, 0.15, 'sine', 0.15), 150); // E5
      setTimeout(() => playTone(783.99, 0.25, 'sine', 0.15), 300); // G5
    },
    goalReached: () => {
      const melody = [523.25, 659.25, 783.99, 1046.50];
      melody.forEach((freq, idx) => {
        setTimeout(() => playTone(freq, 0.2, 'triangle', 0.2), idx * 140);
      });
    },
    pause: () => playTone(250, 0.12, 'sawtooth', 0.08),
    resume: () => playTone(400, 0.12, 'sine', 0.1)
  };

  // ==========================================
  // 3. VIBRATION / HAPTIK
  // ==========================================
  function triggerVibrate(pattern) {
    if (!settings.vibrationEnabled || !isAppVisible()) return;
    try {
      if (window.AndroidBridge && typeof window.AndroidBridge.vibrate === 'function') {
        const duration = Array.isArray(pattern) ? (pattern[0] || 50) : Number(pattern) || 50;
        window.AndroidBridge.vibrate(duration);
        return;
      }
      if ('vibrate' in navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch (e) {
      console.warn('Vibration failed', e);
    }
  }

  // ==========================================
  // 4. SCREENREADER LIVE REGION & SPRACHAUSGABE (TTS)
  // ==========================================
  function announceScreenReader(message, assertive = false) {
    if (!isAppVisible()) return;
    const liveEl = document.getElementById('sr-announcements');
    if (liveEl) {
      liveEl.setAttribute('aria-live', assertive ? 'assertive' : 'polite');
      liveEl.textContent = '';
      setTimeout(() => {
        liveEl.textContent = message;
      }, 50);
    }
  }

  function speakText(text) {
    // Nur sprechen, wenn die App sichtbar im Vordergrund geöffnet ist
    if (!isAppVisible()) return;

    // 1. Native Android-Brücke
    if (window.AndroidBridge && typeof window.AndroidBridge.speakText === 'function') {
      window.AndroidBridge.speakText(text);
      return;
    }

    // 2. Web Speech API (Browser & WebView)
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'de-DE';
      utterance.rate = 1.0;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const germanVoice = voices.find(v => v.lang && v.lang.startsWith('de'));
      if (germanVoice) {
        utterance.voice = germanVoice;
      }

      window.speechSynthesis.speak(utterance);
    }

    announceScreenReader(text, true);
  }

  // Vollständige Sprachzusammenfassung erstellen
  function readAloudCurrentStatus() {
    soundEffects.click();
    triggerVibrate([40, 60, 40]);

    const steps = state.todaySteps;
    const goal = settings.dailyGoal;
    const distanceKm = calculateDistanceKm(steps);
    const calories = calculateCalories(steps);
    const durationMin = Math.round(state.todayDurationMinutes);
    const percent = goal > 0 ? Math.min(100, Math.round((steps / goal) * 100)) : 0;

    let speech = "";
    if (!state.isTracking) {
      speech += "Achtung: Die Schrittzählung ist aktuell abgeschaltet. ";
    }

    speech += `Du bist heute ${steps.toLocaleString('de-DE')} Schritte gelaufen. ` +
      `Das entspricht ${distanceKm.toFixed(2).replace('.', ',')} Kilometern, ` +
      `${calories} verbrannten Kalorien und ${durationMin} Minuten aktiver Gehzeit. ` +
      `Dein gewähltes Tagesziel liegt bei ${goal.toLocaleString('de-DE')} Schritten (bisher zu ${percent} Prozent erreicht). `;

    if (goal > 0 && steps >= goal) {
      speech += `Großartig! Du hast dein Tagesziel bereits erreicht!`;
    } else {
      const remaining = Math.max(0, goal - steps);
      speech += `Noch ${remaining.toLocaleString('de-DE')} Schritte bis zum Ziel.`;
    }

    speakText(speech);
  }

  // ==========================================
  // 5. BERECHNUNGSLOGIK (Distanz, Kalorien, Gehzeit)
  // ==========================================
  function calculateDistanceKm(steps) {
    const meters = (steps * settings.stepLengthCm) / 100;
    return meters / 1000;
  }

  function calculateCalories(steps) {
    const factor = (settings.weightKg / 75.0) * 0.045;
    return Math.round(steps * factor);
  }

  // ==========================================
  // 6. SCHÜTTEL-ERKENNUNG (Shake-to-Speak)
  // ==========================================
  let lastShakeTime = 0;
  let lastX = null, lastY = null, lastZ = null;

  function initShakeDetection() {
    // Auf nativem Android übernimmt StepTrackingService die Schüttel-Erkennung,
    // um doppelte Sprachausgaben zu vermeiden.
    if (window.AndroidBridge && typeof window.AndroidBridge.isNativeAndroid === 'function') {
      return;
    }
    if (window.DeviceMotionEvent) {
      window.addEventListener('devicemotion', handleMotion, false);
    }
  }

  function handleMotion(event) {
    if (!settings.shakeEnabled || !state.isTracking || !isAppVisible()) return;

    const acc = event.accelerationIncludingGravity;
    if (!acc || acc.x === null) return;

    const currentTime = Date.now();
    if (currentTime - lastShakeTime < 2500) return;

    if (lastX !== null) {
      const deltaX = Math.abs(acc.x - lastX);
      const deltaY = Math.abs(acc.y - lastY);
      const deltaZ = Math.abs(acc.z - lastZ);

      if ((deltaX > 15 && deltaY > 15) || (deltaX > 20 || deltaY > 20 || deltaZ > 20)) {
        lastShakeTime = currentTime;
        triggerVibrate([80, 50, 80]);
        readAloudCurrentStatus();
      }
    }

    lastX = acc.x;
    lastY = acc.y;
    lastZ = acc.z;
  }

  // ==========================================
  // 7. ECHTE DATENVERWALTUNG & TAGESWECHSEL (Keine Mock-Daten!)
  // ==========================================
  function checkDateRollover() {
    const todayStr = getLocalDateString();
    if (state.currentDate && state.currentDate !== todayStr) {
      // Datum hat gewechselt: alten Tag in der echten Historie archivieren
      if (state.todaySteps > 0 || state.todayDurationMinutes > 0) {
        state.history.push({
          date: state.currentDate,
          steps: state.todaySteps,
          duration: state.todayDurationMinutes,
          distance: calculateDistanceKm(state.todaySteps),
          calories: calculateCalories(state.todaySteps),
          goal: settings.dailyGoal,
          goalReached: state.todaySteps >= settings.dailyGoal
        });
      }
      // Heutigen Tag frisch auf 0 zurücksetzen
      state.currentDate = todayStr;
      state.todaySteps = 0;
      state.todayDurationMinutes = 0;
      state.hourlyData = {};
      state.lastAnnouncedStepMilestone = 0;
      saveState();
    }
  }

  // ==========================================
  // 8. BENUTZEROBERFLÄCHE AKTUALISIEREN
  // ==========================================
  function updateUI() {
    checkDateRollover();

    const steps = state.todaySteps;
    const goal = settings.dailyGoal;
    const distanceKm = calculateDistanceKm(steps);
    const calories = calculateCalories(steps);
    const durationMin = Math.round(state.todayDurationMinutes);
    const percent = goal > 0 ? Math.min(100, Math.round((steps / goal) * 100)) : 0;
    const remaining = Math.max(0, goal - steps);

    // 1. Hauptanzeige
    const stepsEl = document.getElementById('today-steps');
    if (stepsEl) {
      stepsEl.textContent = steps.toLocaleString('de-DE');
      stepsEl.setAttribute('aria-label', `${steps.toLocaleString('de-DE')} Schritte heute`);
    }

    // Fortschrittsbalken & Zielanzeige
    const progressTextEl = document.getElementById('today-progress-text');
    if (progressTextEl) {
      progressTextEl.textContent = `Tagesziel: ${goal.toLocaleString('de-DE')} Schritte (${percent}%)`;
    }

    const remainingTextEl = document.getElementById('today-remaining-text');
    if (remainingTextEl) {
      if (steps >= goal && goal > 0) {
        remainingTextEl.textContent = `🎉 Ziel erreicht! (+${(steps - goal).toLocaleString('de-DE')})`;
      } else {
        remainingTextEl.textContent = `Noch ${remaining.toLocaleString('de-DE')} Schritte`;
      }
    }

    const progressBar = document.getElementById('today-progress-bar');
    const progressFill = document.getElementById('today-progress-fill');
    if (progressBar && progressFill) {
      progressBar.setAttribute('aria-valuenow', percent);
      progressBar.setAttribute('aria-label', `Fortschritt zum Tagesziel: ${percent} Prozent`);
      progressFill.style.width = `${percent}%`;
    }

    // Button Label & aria-label für Zielwahl
    const goalBtnLabel = document.getElementById('goal-btn-label');
    if (goalBtnLabel) {
      goalBtnLabel.textContent = `${goal.toLocaleString('de-DE')} Schritte`;
    }
    const btnOpenGoal = document.getElementById('btn-open-goal-modal');
    if (btnOpenGoal) {
      btnOpenGoal.setAttribute('aria-label', `Tagesziel selbst auswählen oder ändern. Aktuell: ${goal.toLocaleString('de-DE')} Schritte`);
    }

    // 2. Status & Start/Stopp-Button
    const statusTextEl = document.getElementById('sensor-status-text');
    const btnToggle = document.getElementById('btn-toggle-tracking');

    if (state.isTracking) {
      if (btnToggle) {
        btnToggle.innerHTML = '⏸️ Schrittzählung pausieren';
        btnToggle.setAttribute('aria-label', 'Schrittzählung pausieren');
        btnToggle.setAttribute('aria-pressed', 'true');
        btnToggle.classList.add('is-active');
      }
      if (statusTextEl) {
        statusTextEl.className = 'status-note status-active';
        statusTextEl.innerHTML = '🟢 <strong>Schrittzählung ist aktiv:</strong> Zählt deine Schritte im Hintergrund.';
      }
    } else {
      if (btnToggle) {
        btnToggle.innerHTML = '▶️ Schrittzählung starten';
        btnToggle.setAttribute('aria-label', 'Schrittzählung jetzt starten');
        btnToggle.setAttribute('aria-pressed', 'false');
        btnToggle.classList.remove('is-active');
      }
      if (statusTextEl) {
        statusTextEl.className = 'status-note status-inactive';
        statusTextEl.innerHTML = '🔴 <strong>Schrittzählung ist abgeschaltet:</strong> Tippe auf "Schrittzählung starten", um deine Schritte aufzuzeichnen.';
      }
    }

    // 3. Nebenmetriken (Gehzeit, Distanz, Kalorien, Tempo)
    const shakeHintEl = document.getElementById('shake-hint-text');
    if (shakeHintEl) {
      if (settings.shakeEnabled) {
        shakeHintEl.innerHTML = '💡 <strong>Tipp für Blinde:</strong> Ist die Zählung aktiv, liest ein kurzes Schütteln des Handys den aktuellen Stand laut vor!';
      } else {
        shakeHintEl.innerHTML = '💡 <strong>Schüttel-Geste:</strong> In den Einstellungen ausgeschaltet.';
      }
    }

    const durEl = document.getElementById('today-duration');
    if (durEl) {
      durEl.textContent = `${durationMin} Min.`;
      const card = durEl.closest('.sub-card');
      if (card) card.setAttribute('aria-label', `Aktive Gehzeit heute: ${durationMin} Minuten`);
    }

    const distEl = document.getElementById('today-distance');
    const distSubEl = document.getElementById('today-distance-sub');
    if (distEl) {
      const distStr = `${distanceKm.toFixed(2).replace('.', ',')} km`;
      distEl.textContent = distStr;
      const card = distEl.closest('.sub-card');
      if (card) card.setAttribute('aria-label', `Zurückgelegte Distanz heute: ${distStr}`);
    }
    if (distSubEl) {
      distSubEl.textContent = `${steps.toLocaleString('de-DE')} Schritte`;
    }

    const calEl = document.getElementById('today-calories');
    if (calEl) {
      calEl.textContent = `${calories} kcal`;
      const card = calEl.closest('.sub-card');
      if (card) card.setAttribute('aria-label', `Verbrannte Kalorien heute: ${calories} Kilokalorien`);
    }

    const paceEl = document.getElementById('today-pace');
    const paceSubEl = document.getElementById('today-pace-sub');
    if (paceEl) {
      const paceVal = state.todayDurationMinutes >= 0.5
        ? Math.round(steps / state.todayDurationMinutes)
        : 0;
      paceEl.textContent = `${paceVal} /min`;
      const card = paceEl.closest('.sub-card');
      if (card) card.setAttribute('aria-label', `Gehtempo: ${paceVal} Schritte pro Minute`);
      if (paceSubEl) {
        paceSubEl.textContent = paceVal > 0 ? 'Schritte pro Minute' : 'Noch keine Bewegung';
      }
    }

    // 4. Tabellen mit ECHTEN Daten rendern
    renderHourlyTable();
    renderWeekTable();
    renderMonthTable();
    renderYearTable();
  }

  function renderHourlyTable() {
    const tbody = document.getElementById('hourly-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const entries = Object.entries(state.hourlyData).sort((a, b) => a[0].localeCompare(b[0]));
    if (entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 1.2rem; color: var(--text-muted);">Noch keine Schritte heute aufgezeichnet. Starte die Zählung und bewege dich!</td></tr>`;
      return;
    }

    entries.forEach(([hour, data]) => {
      const row = document.createElement('tr');
      const hourSteps = Number(data.steps) || 0;
      const hourDuration = Math.round(Number(data.duration) || 0);
      const hourDistanceStr = calculateDistanceKm(hourSteps).toFixed(2).replace('.', ',');
      row.innerHTML = `
        <th scope="row"><strong>${hour}</strong></th>
        <td>${hourSteps.toLocaleString('de-DE')} Schritte</td>
        <td>${hourDuration} Min.</td>
        <td>${hourDistanceStr} km</td>
      `;
      tbody.appendChild(row);
    });
  }

  function renderWeekTable() {
    const tbody = document.getElementById('week-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const weekdays = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
    const today = new Date();
    const last7Days = [];

    let totalSteps = 0;
    let totalKm = 0;
    let totalCal = 0;
    let bestDay = null;

    // Die letzten 7 Kalendertage berechnen
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = getLocalDateString(d);
      const dayName = (i === 0) ? 'Heute' : (i === 1 ? 'Gestern' : weekdays[d.getDay()]);
      const dateFormatted = `${d.getDate().toString().padStart(2, '0')}.${(d.getMonth() + 1).toString().padStart(2, '0')}.`;

      let daySteps = 0;
      let dayDuration = 0;
      let dayDistance = 0;
      let dayCalories = 0;
      let dayGoal = settings.dailyGoal;
      let hasData = false;

      if (i === 0) {
        // Heute
        daySteps = state.todaySteps;
        dayDuration = Math.round(state.todayDurationMinutes);
        dayDistance = calculateDistanceKm(state.todaySteps);
        dayCalories = calculateCalories(state.todaySteps);
        hasData = daySteps > 0;
      } else {
        // Vergangene Tage aus echten gespeicherten Daten suchen
        const found = (state.history || []).find(h => h.date === dateStr);
        if (found) {
          daySteps = found.steps;
          dayDuration = Math.round(found.duration || 0);
          dayDistance = found.distance;
          dayCalories = found.calories;
          dayGoal = found.goal || settings.dailyGoal;
          hasData = true;
        }
      }

      totalSteps += daySteps;
      totalKm += dayDistance;
      totalCal += dayCalories;

      if (daySteps > 0 && (!bestDay || daySteps > bestDay.steps)) {
        bestDay = { label: `${dayName} (${dateFormatted})`, steps: daySteps };
      }

      last7Days.push({
        label: `${dayName} (${dateFormatted})`,
        steps: daySteps,
        duration: dayDuration,
        distance: dayDistance,
        calories: dayCalories,
        hasData: hasData,
        goalReached: daySteps >= dayGoal && daySteps > 0
      });
    }

    last7Days.forEach(day => {
      const row = document.createElement('tr');
      const statusText = day.hasData 
        ? (day.goalReached ? '✅ Ziel erreicht' : '⏳ Unter Ziel') 
        : '— Keine Daten';

      row.innerHTML = `
        <th scope="row"><strong>${day.label}</strong></th>
        <td>${day.steps.toLocaleString('de-DE')}</td>
        <td>${day.duration} Min.</td>
        <td>${day.distance.toFixed(2).replace('.', ',')} km</td>
        <td>${day.calories} kcal</td>
        <td>${statusText}</td>
      `;
      tbody.appendChild(row);
    });

    const avgSteps = Math.round(totalSteps / 7);
    const avgEl = document.getElementById('week-avg');
    const totalEl = document.getElementById('week-total');
    const distEl = document.getElementById('week-distance');
    const calEl = document.getElementById('week-calories');
    const bestEl = document.getElementById('week-best-day');

    if (avgEl) avgEl.textContent = `${avgSteps.toLocaleString('de-DE')} / Tag`;
    if (totalEl) totalEl.textContent = `${totalSteps.toLocaleString('de-DE')} Schritte`;
    if (distEl) distEl.textContent = `${totalKm.toFixed(2).replace('.', ',')} km`;
    if (calEl) calEl.textContent = `${totalCal.toLocaleString('de-DE')} kcal`;
    if (bestEl) {
      if (bestDay) {
        bestEl.textContent = `🌟 Bester Tag der Woche: ${bestDay.label} mit ${bestDay.steps.toLocaleString('de-DE')} Schritten!`;
      } else {
        bestEl.textContent = `🌟 Noch keine aufgezeichneten Schritte in dieser Woche.`;
      }
    }
  }

  function renderMonthTable() {
    const tbody = document.getElementById('month-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth();
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const currentDayNum = today.getDate();

    let totalMonthSteps = 0;
    let totalMonthKm = 0;
    let totalMonthMinutes = 0;
    let daysWithGoalReached = 0;
    let activeDaysCount = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${currentYear}-${(currentMonth + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`;
      let daySteps = 0;
      let dayDuration = 0;
      let dayDistance = 0;
      let dayGoal = settings.dailyGoal;
      let hasRecord = false;

      if (day === currentDayNum) {
        daySteps = state.todaySteps;
        dayDuration = Math.round(state.todayDurationMinutes);
        dayDistance = calculateDistanceKm(state.todaySteps);
        hasRecord = daySteps > 0;
      } else if (day < currentDayNum) {
        const found = (state.history || []).find(h => h.date === dateStr);
        if (found) {
          daySteps = found.steps;
          dayDuration = Math.round(found.duration || 0);
          dayDistance = found.distance;
          dayGoal = found.goal || settings.dailyGoal;
          hasRecord = true;
        }
      }

      if (hasRecord) activeDaysCount++;
      totalMonthSteps += daySteps;
      totalMonthKm += dayDistance;
      totalMonthMinutes += dayDuration;
      if (daySteps >= dayGoal && daySteps > 0) {
        daysWithGoalReached++;
      }

      const row = document.createElement('tr');
      const goalBadge = daySteps >= dayGoal && daySteps > 0 ? '✅ Erreicht' : (hasRecord ? '⏳ Offen' : '—');
      row.innerHTML = `
        <th scope="row"><strong>${day}. ${today.toLocaleString('de-DE', { month: 'short' })}</strong></th>
        <td>${daySteps.toLocaleString('de-DE')}</td>
        <td>${dayDuration} Min.</td>
        <td>${dayDistance.toFixed(2).replace('.', ',')} km</td>
        <td>${goalBadge}</td>
      `;
      tbody.appendChild(row);
    }

    const avgSteps = activeDaysCount > 0 ? Math.round(totalMonthSteps / activeDaysCount) : 0;
    const roundedMonthMinutes = Math.round(totalMonthMinutes);
    const hours = Math.floor(roundedMonthMinutes / 60);
    const mins = roundedMonthMinutes % 60;

    const mTotalEl = document.getElementById('month-total');
    const mAvgEl = document.getElementById('month-avg');
    const mDurEl = document.getElementById('month-duration');
    const mDistEl = document.getElementById('month-distance');
    const mGoalRateEl = document.getElementById('month-goal-rate');

    if (mTotalEl) mTotalEl.textContent = `${totalMonthSteps.toLocaleString('de-DE')} Schritte`;
    if (mAvgEl) mAvgEl.textContent = `${avgSteps.toLocaleString('de-DE')} Schritte`;
    if (mDurEl) mDurEl.textContent = `${hours} Std. ${mins} Min.`;
    if (mDistEl) mDistEl.textContent = `${totalMonthKm.toFixed(1).replace('.', ',')} km`;
    if (mGoalRateEl) {
      mGoalRateEl.textContent = `🎯 Zielerreichung: An ${daysWithGoalReached} Tagen im Monat Ziel erreicht!`;
    }
  }

  function renderYearTable() {
    const tbody = document.getElementById('year-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const monthNames = [
      'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
      'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
    ];
    const today = new Date();
    const currentYear = today.getFullYear();
    const currentMonthIdx = today.getMonth();

    let totalYearSteps = 0;
    let totalYearKm = 0;
    let bestMonth = null;

    monthNames.forEach((mName, idx) => {
      let monthSteps = 0;
      let monthDurationMin = 0;

      // Schritte aus History zusammenrechnen
      const monthPrefix = `${currentYear}-${(idx + 1).toString().padStart(2, '0')}`;
      (state.history || []).forEach(h => {
        if (h.date && h.date.startsWith(monthPrefix)) {
          monthSteps += h.steps || 0;
          monthDurationMin += h.duration || 0;
        }
      });

      // Wenn aktueller Monat, heutige Schritte dazurechnen
      if (idx === currentMonthIdx) {
        monthSteps += state.todaySteps;
        monthDurationMin += state.todayDurationMinutes;
      }

      const monthKm = calculateDistanceKm(monthSteps);
      const daysPassed = idx < currentMonthIdx
        ? new Date(currentYear, idx + 1, 0).getDate()
        : (idx === currentMonthIdx ? today.getDate() : 0);
      const dailyAvg = daysPassed > 0 ? Math.round(monthSteps / daysPassed) : 0;
      const hours = Math.round(monthDurationMin / 60);

      totalYearSteps += monthSteps;
      totalYearKm += monthKm;

      if (monthSteps > 0 && (!bestMonth || monthSteps > bestMonth.steps)) {
        bestMonth = { name: mName, steps: monthSteps };
      }

      const row = document.createElement('tr');
      row.innerHTML = `
        <th scope="row"><strong>${mName}</strong></th>
        <td>${monthSteps.toLocaleString('de-DE')}</td>
        <td>${dailyAvg.toLocaleString('de-DE')} / Tag</td>
        <td>${monthKm.toFixed(0).replace('.', ',')} km</td>
        <td>${hours} Std.</td>
      `;
      tbody.appendChild(row);
    });

    const yTotalEl = document.getElementById('year-total');
    const yAvgEl = document.getElementById('year-avg');
    const yDistEl = document.getElementById('year-distance');
    const yCalEl = document.getElementById('year-calories');
    const yBestEl = document.getElementById('year-best-month');

    const totalCalYear = calculateCalories(totalYearSteps);
    const startOfYear = new Date(currentYear, 0, 1);
    const todayMidnight = new Date(currentYear, currentMonthIdx, today.getDate());
    const dayOfYear = Math.max(1, Math.round((todayMidnight - startOfYear) / 86400000) + 1);

    if (yTotalEl) yTotalEl.textContent = `${totalYearSteps.toLocaleString('de-DE')} Schritte`;
    if (yAvgEl) yAvgEl.textContent = `${Math.round(totalYearSteps / dayOfYear).toLocaleString('de-DE')} Schritte/Tag`;
    if (yDistEl) yDistEl.textContent = `${totalYearKm.toFixed(0).replace('.', ',')} km`;
    if (yCalEl) yCalEl.textContent = `${totalCalYear.toLocaleString('de-DE')} kcal`;
    if (yBestEl) {
      if (bestMonth) {
        yBestEl.textContent = `🏆 Aktivster Monat: ${bestMonth.name} mit ${bestMonth.steps.toLocaleString('de-DE')} Schritten!`;
      } else {
        yBestEl.textContent = `🏆 Noch keine Jahresdaten aufgezeichnet.`;
      }
    }
  }

  // ==========================================
  // 9. SCHRITTE HINZUFÜGEN (Echte Messung & Simulation)
  // ==========================================
  function addSteps(count, options = {}) {
    if (!Number.isFinite(count) || count <= 0) return;

    if (!state.isTracking && !options.forceSync) {
      announceScreenReader('Schrittzählung ist aktuell abgeschaltet. Bitte zuerst starten.');
      return;
    }

    checkDateRollover();

    const previousSteps = state.todaySteps;
    state.todaySteps += count;

    // Gehzeit proportional aktualisieren (ca. 100 Schritte = 1 Minute, ohne 1-Min-Aufrundung pro Einzelschritt)
    const additionalMin = count / 100;
    state.todayDurationMinutes = Number((state.todayDurationMinutes + additionalMin).toFixed(2));

    // Stundenstatistik der aktuellen Stunde erweitern
    const currentH = new Date().getHours();
    const currentHourStr = `${currentH.toString().padStart(2, '0')}:00 - ${(currentH + 1).toString().padStart(2, '0')}:00`;
    if (!state.hourlyData[currentHourStr]) {
      state.hourlyData[currentHourStr] = { steps: 0, duration: 0, distance: '0.00' };
    }
    state.hourlyData[currentHourStr].steps += count;
    state.hourlyData[currentHourStr].duration = Number(
      ((Number(state.hourlyData[currentHourStr].duration) || 0) + additionalMin).toFixed(2)
    );
    state.hourlyData[currentHourStr].distance = calculateDistanceKm(state.hourlyData[currentHourStr].steps).toFixed(2);

    const silentMode = Boolean(options.silent) || !isAppVisible();

    if (!silentMode) {
      soundEffects.stepTick();
      triggerVibrate(25);
    }

    // Meilenstein-Prüfung
    if (settings.speechInterval > 0) {
      const interval = settings.speechInterval;
      const currentMilestone = Math.floor(state.todaySteps / interval) * interval;
      if (currentMilestone > state.lastAnnouncedStepMilestone) {
        state.lastAnnouncedStepMilestone = currentMilestone;
        if (!silentMode) {
          soundEffects.milestone();
          triggerVibrate([50, 50, 50]);
          speakText(`Meilenstein erreicht: ${state.todaySteps.toLocaleString('de-DE')} Schritte gelaufen!`);
        }
      }
    }

    // Zielerreichungs-Check
    if (settings.dailyGoal > 0 && previousSteps < settings.dailyGoal && state.todaySteps >= settings.dailyGoal) {
      if (!silentMode) {
        soundEffects.goalReached();
        triggerVibrate([100, 50, 100, 50, 150]);
        speakText(`Herzlichen Glückwunsch! Du hast dein gewähltes Tagesziel von ${settings.dailyGoal.toLocaleString('de-DE')} Schritten erreicht!`);
      }
    }

    saveState();
    updateUI();
  }

  // ==========================================
  // 10. REITER / TAB-NAVIGATION
  // ==========================================
  const tabs = [
    { id: 'tab-today', panelId: 'view-today', name: 'Heute' },
    { id: 'tab-week', panelId: 'view-week', name: 'Woche' },
    { id: 'tab-month', panelId: 'view-month', name: 'Monat' },
    { id: 'tab-year', panelId: 'view-year', name: 'Jahr' }
  ];

  function switchTab(targetTabId) {
    tabs.forEach(t => {
      const tabBtn = document.getElementById(t.id);
      const panel = document.getElementById(t.panelId);
      const isSelected = (t.id === targetTabId);

      if (tabBtn) {
        tabBtn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
        tabBtn.setAttribute('tabindex', isSelected ? '0' : '-1');
        tabBtn.classList.toggle('active', isSelected);
      }

      if (panel) {
        panel.hidden = !isSelected;
        panel.classList.toggle('active', isSelected);
      }

      if (isSelected) {
        soundEffects.tabSwitch();
        triggerVibrate(30);
        announceScreenReader(`Ansicht gewechselt zu: ${t.name}`);
      }
    });
  }

  // ==========================================
  // 11. EINSTELLUNGEN & PERSISTENZ
  // ==========================================
  function loadSettings() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SETTINGS);
      if (saved) {
        settings = Object.assign(settings, JSON.parse(saved));
      }
    } catch (e) {
      console.warn('Could not load settings', e);
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.isShakeEnabled === 'function') {
      settings.shakeEnabled = window.AndroidBridge.isShakeEnabled();
    }
    settings.dailyGoal = clampNumber(settings.dailyGoal, 500, 100000, 6000);
    settings.weightKg = clampNumber(settings.weightKg, 30, 200, 75);
    settings.stepLengthCm = clampNumber(settings.stepLengthCm, 40, 120, 75);
    settings.speechInterval = clampNumber(settings.speechInterval, 0, 50000, 1000);
    applyTheme(settings.theme);
  }

  function syncSettingsToNative() {
    if (window.AndroidBridge && typeof window.AndroidBridge.syncSettings === 'function') {
      try {
        window.AndroidBridge.syncSettings(!!settings.shakeEnabled, !!settings.vibrationEnabled);
      } catch (e) {
        console.warn('Could not sync settings to native', e);
      }
    }
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.warn('Could not save settings', e);
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.setShakeEnabled === 'function') {
      window.AndroidBridge.setShakeEnabled(!!settings.shakeEnabled);
    }
    syncSettingsToNative();
  }

  function loadState() {
    try {
      localStorage.removeItem('barrierefrei_schrittzaehler_state_v1');
      const saved = localStorage.getItem(STORAGE_KEY_STATE);
      if (saved) {
        state = Object.assign(state, JSON.parse(saved));
      }
    } catch (e) {
      console.warn('Could not load state', e);
    }

    // Sicherstellen, dass keine alten Mock-Werte (wie 6250) vorhanden sind
    if (!state.realDataVersion || state.realDataVersion < 2 || state.todaySteps === 6250) {
      state.realDataVersion = 2;
      state.todaySteps = 0;
      state.todayDurationMinutes = 0;
      state.hourlyData = {};
      state.history = [];
      state.isTracking = false; // Beim Start erst mal abgeschaltet!
      saveState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not save state', e);
    }
  }

  function applyTheme(themeName) {
    const validThemes = ['theme-yellow-black', 'theme-white-black', 'theme-cyan-black', 'theme-light'];
    const safeTheme = validThemes.includes(themeName) ? themeName : 'theme-yellow-black';
    document.body.className = '';
    document.body.classList.add(safeTheme);
  }

  // ==========================================
  // 12. EVENT LISTENER & INITIALISIERUNG
  // ==========================================
  function setupEventListeners() {
    // 1. Reiter / Tab Klicks & WAI-ARIA Pfeiltasten-Navigation
    tabs.forEach((t, idx) => {
      const btn = document.getElementById(t.id);
      if (btn) {
        btn.addEventListener('click', () => switchTab(t.id));
        btn.addEventListener('keydown', (e) => {
          let nextIdx = null;
          if (e.key === 'ArrowRight') {
            nextIdx = (idx + 1) % tabs.length;
          } else if (e.key === 'ArrowLeft') {
            nextIdx = (idx - 1 + tabs.length) % tabs.length;
          } else if (e.key === 'Home') {
            nextIdx = 0;
          } else if (e.key === 'End') {
            nextIdx = tabs.length - 1;
          }
          if (nextIdx !== null) {
            e.preventDefault();
            const nextTab = tabs[nextIdx];
            switchTab(nextTab.id);
            const nextBtn = document.getElementById(nextTab.id);
            if (nextBtn) nextBtn.focus();
          }
        });
      }
    });

    // 2. Vorlesen-Button im Header
    const btnRead = document.getElementById('btn-read-aloud');
    if (btnRead) {
      btnRead.addEventListener('click', readAloudCurrentStatus);
    }

    // 3. Test-Schritte Button
    const btnSimulate = document.getElementById('btn-step-simulate');
    if (btnSimulate) {
      btnSimulate.addEventListener('click', () => {
        if (!state.isTracking) {
          speakText('Die Schrittzählung ist noch abgeschaltet. Bitte tippe zuerst auf Schrittzählung starten.');
          return;
        }
        addSteps(10);
        announceScreenReader('10 Schritte hinzugefügt');
      });
    }

    // 4. Heute zurücksetzen Button
    const btnResetToday = document.getElementById('btn-reset-today');
    if (btnResetToday) {
      btnResetToday.addEventListener('click', () => {
        if (confirm('Heutige Schritte wirklich auf 0 zurücksetzen?')) {
          if (window.AndroidBridge && typeof window.AndroidBridge.resetTodaySteps === 'function') {
            window.AndroidBridge.resetTodaySteps();
          }
          state.todaySteps = 0;
          state.todayDurationMinutes = 0;
          state.hourlyData = {};
          state.lastAnnouncedStepMilestone = 0;
          saveState();
          updateUI();
          soundEffects.pause();
          triggerVibrate([80]);
          speakText('Heutige Schritte wurden auf 0 zurückgesetzt.');
        }
      });
    }

    // 5. Tracking Starten / Pausieren (beim Start abgeschaltet!)
    const btnToggle = document.getElementById('btn-toggle-tracking');
    if (btnToggle) {
      btnToggle.addEventListener('click', () => {
        state.isTracking = !state.isTracking;

        if (state.isTracking) {
          // Native Brücke informieren
          if (window.AndroidBridge && typeof window.AndroidBridge.startNativeTracking === 'function') {
            window.AndroidBridge.startNativeTracking();
          }
          soundEffects.resume();
          triggerVibrate([50, 50]);
          speakText('Schrittzählung gestartet. Die App zählt ab jetzt deine Schritte.');
        } else {
          // Native Brücke informieren
          if (window.AndroidBridge && typeof window.AndroidBridge.stopNativeTracking === 'function') {
            window.AndroidBridge.stopNativeTracking();
          }
          soundEffects.pause();
          triggerVibrate([100]);
          speakText('Schrittzählung angehalten.');
        }

        saveState();
        updateUI();
      });
    }

    // 6. Zielauswahl-Dialog (Selber wählen)
    const goalDialog = document.getElementById('goal-dialog');
    const btnOpenGoal = document.getElementById('btn-open-goal-modal');
    const btnCloseGoal = document.getElementById('btn-close-goal-dialog');
    const btnSaveGoalChoice = document.getElementById('btn-save-goal-choice');
    const customGoalInput = document.getElementById('custom-goal-input');

    function closeGoalDialogAndRestoreFocus() {
      if (goalDialog && goalDialog.open) {
        goalDialog.close();
      }
      if (btnOpenGoal) btnOpenGoal.focus();
    }

    if (btnOpenGoal && goalDialog) {
      btnOpenGoal.addEventListener('click', () => {
        soundEffects.click();
        if (customGoalInput) customGoalInput.value = settings.dailyGoal;
        updatePresetButtons(settings.dailyGoal);
        goalDialog.showModal();
        announceScreenReader('Tagesziel auswählen geöffnet');
      });
      goalDialog.addEventListener('cancel', () => {
        announceScreenReader('Zielauswahl geschlossen');
        if (btnOpenGoal) btnOpenGoal.focus();
      });
    }

    if (btnCloseGoal && goalDialog) {
      btnCloseGoal.addEventListener('click', () => {
        soundEffects.click();
        closeGoalDialogAndRestoreFocus();
      });
    }

    // Klick auf Preset-Buttons (3000, 5000, 6000, 8000, 10000)
    const presetButtons = document.querySelectorAll('.btn-preset');
    presetButtons.forEach(pBtn => {
      pBtn.addEventListener('click', () => {
        soundEffects.click();
        const chosenVal = parseInt(pBtn.getAttribute('data-goal'), 10);
        if (customGoalInput) customGoalInput.value = chosenVal;
        updatePresetButtons(chosenVal);
        triggerVibrate(30);
      });
    });

    function updatePresetButtons(activeGoal) {
      presetButtons.forEach(b => {
        const val = parseInt(b.getAttribute('data-goal'), 10);
        const isActive = (val === activeGoal);
        b.classList.toggle('active-preset', isActive);
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      });
    }

    if (btnSaveGoalChoice && goalDialog) {
      btnSaveGoalChoice.addEventListener('click', () => {
        const chosen = customGoalInput
          ? clampNumber(customGoalInput.value, 500, 100000, 6000)
          : 6000;
        settings.dailyGoal = chosen;
        settings.goalChosen = true;
        saveSettings();
        updateUI();
        closeGoalDialogAndRestoreFocus();
        soundEffects.milestone();
        triggerVibrate([60, 60]);
        speakText(`Dein Tagesziel wurde auf ${chosen.toLocaleString('de-DE')} Schritte festgelegt.`);
      });
    }

    // 7. Einstellungen Dialog Öffnen / Schließen
    const settingsDialog = document.getElementById('settings-dialog');
    const btnOpenSettings = document.getElementById('btn-settings-toggle');
    const btnCloseSettings = document.getElementById('btn-close-settings');
    const btnSaveSettings = document.getElementById('btn-save-settings');

    function closeSettingsDialogAndRestoreFocus() {
      if (settingsDialog && settingsDialog.open) {
        settingsDialog.close();
      }
      if (btnOpenSettings) btnOpenSettings.focus();
    }

    if (btnOpenSettings && settingsDialog) {
      btnOpenSettings.addEventListener('click', () => {
        soundEffects.click();
        populateSettingsForm();
        settingsDialog.showModal();
        announceScreenReader('Einstellungen geöffnet');
      });
      settingsDialog.addEventListener('cancel', () => {
        announceScreenReader('Einstellungen geschlossen');
        if (btnOpenSettings) btnOpenSettings.focus();
      });
    }

    if (btnCloseSettings && settingsDialog) {
      btnCloseSettings.addEventListener('click', () => {
        soundEffects.click();
        closeSettingsDialogAndRestoreFocus();
      });
    }

    if (btnSaveSettings && settingsDialog) {
      btnSaveSettings.addEventListener('click', () => {
        readSettingsForm();
        saveSettings();
        applyTheme(settings.theme);
        updateUI();
        closeSettingsDialogAndRestoreFocus();
        soundEffects.milestone();
        triggerVibrate([50, 50]);
        const shakeStatus = settings.shakeEnabled ? 'Schütteln ist eingeschaltet.' : 'Schütteln ist ausgeschaltet.';
        speakText('Einstellungen erfolgreich gespeichert. ' + shakeStatus);
      });
    }

    // 8. Daten Export & Reset
    const btnExport = document.getElementById('btn-export-data');
    if (btnExport) {
      btnExport.addEventListener('click', () => {
        soundEffects.click();
        const exportData = { settings, state };
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `schrittzaehler_echte_daten_${getLocalDateString()}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        speakText('Daten wurden als Datei exportiert.');
      });
    }

    const btnReset = document.getElementById('btn-reset-data');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        if (confirm('Möchtest du wirklich alle Aufzeichnungen komplett löschen und auf 0 setzen?')) {
          if (window.AndroidBridge && typeof window.AndroidBridge.stopNativeTracking === 'function') {
            window.AndroidBridge.stopNativeTracking();
          }
          if (window.AndroidBridge && typeof window.AndroidBridge.resetTodaySteps === 'function') {
            window.AndroidBridge.resetTodaySteps();
          }
          state.todaySteps = 0;
          state.todayDurationMinutes = 0;
          state.hourlyData = {};
          state.history = [];
          state.isTracking = false;
          state.lastAnnouncedStepMilestone = 0;
          saveState();
          updateUI();
          closeSettingsDialogAndRestoreFocus();
          soundEffects.pause();
          triggerVibrate([200]);
          speakText('Alle Aufzeichnungen wurden vollständig auf Null zurückgesetzt.');
        }
      });
    }

    // 9. Tastatur-Kürzel für blinde Nutzer (Tastatursteuerung)
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Keine globalen Kürzel während ein Modal-Dialog geöffnet ist
      if ((goalDialog && goalDialog.open) || (settingsDialog && settingsDialog.open)) {
        return;
      }

      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(activeTag)) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === ' ') {
        // Leertaste niemals von fokussierten Buttons/Links/Tabs abfangen (Barrierefreiheit!)
        if (['BUTTON', 'A'].includes(activeTag) ||
            (document.activeElement && document.activeElement.getAttribute('role') === 'tab')) {
          return;
        }
        e.preventDefault();
        readAloudCurrentStatus();
      } else if (key === 's') {
        e.preventDefault();
        readAloudCurrentStatus();
      } else if (key === '1' || key === 'h') {
        e.preventDefault();
        switchTab('tab-today');
      } else if (key === '2' || key === 'w') {
        e.preventDefault();
        switchTab('tab-week');
      } else if (key === '3' || key === 'm') {
        e.preventDefault();
        switchTab('tab-month');
      } else if (key === '4' || key === 'j') {
        e.preventDefault();
        switchTab('tab-year');
      } else if (key === 'z') {
        e.preventDefault();
        if (btnOpenGoal) btnOpenGoal.click();
      } else if (key === 'p') {
        e.preventDefault();
        if (btnToggle) btnToggle.click();
      } else if (key === 'o') {
        e.preventDefault();
        if (btnOpenSettings) btnOpenSettings.click();
      }
    });
  }

  function populateSettingsForm() {
    const goalInput = document.getElementById('setting-daily-goal');
    const weightInput = document.getElementById('setting-weight');
    const stepLengthInput = document.getElementById('setting-step-length');
    const shakeInput = document.getElementById('setting-shake');
    const speechIntervalSelect = document.getElementById('setting-speech-interval');
    const soundInput = document.getElementById('setting-sound');
    const vibrationInput = document.getElementById('setting-vibration');
    const themeSelect = document.getElementById('setting-theme');

    if (goalInput) goalInput.value = settings.dailyGoal;
    if (weightInput) weightInput.value = settings.weightKg;
    if (stepLengthInput) stepLengthInput.value = settings.stepLengthCm;
    if (shakeInput) shakeInput.checked = settings.shakeEnabled;
    if (speechIntervalSelect) speechIntervalSelect.value = settings.speechInterval.toString();
    if (soundInput) soundInput.checked = settings.soundEnabled;
    if (vibrationInput) vibrationInput.checked = settings.vibrationEnabled;
    if (themeSelect) themeSelect.value = settings.theme;
  }

  function readSettingsForm() {
    const goalInput = document.getElementById('setting-daily-goal');
    const weightInput = document.getElementById('setting-weight');
    const stepLengthInput = document.getElementById('setting-step-length');
    const shakeInput = document.getElementById('setting-shake');
    const speechIntervalSelect = document.getElementById('setting-speech-interval');
    const soundInput = document.getElementById('setting-sound');
    const vibrationInput = document.getElementById('setting-vibration');
    const themeSelect = document.getElementById('setting-theme');

    if (goalInput) settings.dailyGoal = clampNumber(goalInput.value, 500, 100000, 6000);
    if (weightInput) settings.weightKg = clampNumber(weightInput.value, 30, 200, 75);
    if (stepLengthInput) settings.stepLengthCm = clampNumber(stepLengthInput.value, 40, 120, 75);
    if (shakeInput) settings.shakeEnabled = shakeInput.checked;
    if (speechIntervalSelect) settings.speechInterval = clampNumber(speechIntervalSelect.value, 0, 50000, 0);
    if (soundInput) settings.soundEnabled = soundInput.checked;
    if (vibrationInput) settings.vibrationEnabled = vibrationInput.checked;
    if (themeSelect) settings.theme = themeSelect.value;
  }

  // ==========================================
  // 13. NATIVE ANDROID BRIDGE INITIALISIERUNG
  // ==========================================
  function syncFromNativeBridge() {
    if (!window.AndroidBridge) return;
    try {
      syncSettingsToNative();
      if (typeof window.AndroidBridge.isTrackingServiceRunning === 'function') {
        const nativeRunning = !!window.AndroidBridge.isTrackingServiceRunning();
        if (nativeRunning !== state.isTracking) {
          state.isTracking = nativeRunning;
          saveState();
        }
      }
      if (typeof window.AndroidBridge.getTodaySteps === 'function') {
        const nativeSteps = Number(window.AndroidBridge.getTodaySteps()) || 0;
        if (nativeSteps > state.todaySteps) {
          addSteps(nativeSteps - state.todaySteps, { silent: true, forceSync: true });
        }
      }
    } catch (e) {
      console.warn('Could not sync from native bridge', e);
    }
  }

  function setupAndroidBridge() {
    // Schrittaktualisierung vom nativen Hintergrunddienst empfangen
    window.onNativeStepUpdate = function (hardwareSteps) {
      const stepsVal = Number(hardwareSteps);
      if (!Number.isFinite(stepsVal) || stepsVal < 0) return;

      if (state.isTracking) {
        const diff = stepsVal - state.todaySteps;
        if (diff > 0) {
          addSteps(diff, { silent: diff >= 20 || !isAppVisible() });
        }
      }
    };

    window.onNativeStepDetected = function () {
      if (state.isTracking) {
        addSteps(1, { silent: !isAppVisible() });
      }
    };

    window.onNativeShakeDetected = function () {
      if (state.isTracking && settings.shakeEnabled && isAppVisible()) {
        readAloudCurrentStatus();
      }
    };

    window.onNativeResume = function () {
      isAppInForeground = true;
      syncFromNativeBridge();
      updateUI();
    };

    window.onNativePause = function () {
      isAppInForeground = false;
      stopSpeech();
    };

    window.onNativePermissionDenied = function () {
      state.isTracking = false;
      saveState();
      updateUI();
      speakText('Berechtigung für körperliche Aktivität wurde verweigert. Bitte erlaube sie in den Android-Einstellungen, um Schritte zu zählen.');
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        isAppInForeground = false;
        stopSpeech();
      } else {
        isAppInForeground = true;
        syncFromNativeBridge();
        updateUI();
      }
    });
  }

  // Test-Hook für automatisierte Unit-Tests
  window.__stepCounterApp = {
    getLocalDateString,
    clampNumber,
    calculateDistanceKm,
    calculateCalories,
    addSteps,
    checkDateRollover,
    switchTab,
    updateUI,
    speakText,
    isAppVisible,
    getState: () => state,
    getSettings: () => settings
  };

  // ==========================================
  // INITIALER START
  // ==========================================
  document.addEventListener('DOMContentLoaded', () => {
    loadSettings();
    loadState();
    setupEventListeners();
    initShakeDetection();
    setupAndroidBridge();
    syncFromNativeBridge();
    updateUI();

    // Beim allerersten Start: Zielauswahl anbieten
    if (!settings.goalChosen) {
      setTimeout(() => {
        const goalDialog = document.getElementById('goal-dialog');
        if (goalDialog && !goalDialog.open) {
          goalDialog.showModal();
          speakText('Willkommen! Bitte wähle zuerst dein gewünschtes tägliches Schrittziel aus.');
        }
      }, 500);
    } else {
      setTimeout(() => {
        const trackingMsg = state.isTracking
          ? 'Die Schrittzählung ist aktiv und läuft im Hintergrund.'
          : 'Die Schrittzählung ist aktuell abgeschaltet. Drücke Taste P oder tippe auf Schrittzählung starten, um zu beginnen.';
        announceScreenReader(`Schrittzähler Barrierefrei geladen. ${trackingMsg}`);
      }, 400);
    }
  });

})();
