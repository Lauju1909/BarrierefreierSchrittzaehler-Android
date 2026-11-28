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
    currentDate: new Date().toISOString().slice(0, 10),
    hourlyData: {},           // Echte stündliche Erfassung (nur bei Schritten)
    history: [],              // Echte Tagesaufzeichnungen vergangener Tage
    lastAnnouncedStepMilestone: 0
  };

  // Audio-Kontext für barrierefreie Earcons
  let audioCtx = null;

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
      audioCtx.resume();
    }
  }

  function playTone(freq, duration, type = 'sine', volume = 0.15) {
    if (!settings.soundEnabled) return;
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
    if (!settings.vibrationEnabled) return;
    try {
      if ('vibrate' in navigator) {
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
    const durationMin = state.todayDurationMinutes;
    const percent = Math.min(100, Math.round((steps / goal) * 100));

    let speech = "";
    if (!state.isTracking) {
      speech += "Achtung: Die Schrittzählung ist aktuell abgeschaltet. ";
    }

    speech += `Du bist heute ${steps.toLocaleString('de-DE')} Schritte gelaufen. ` +
      `Das entspricht ${distanceKm.toFixed(2).replace('.', ',')} Kilometern, ` +
      `${calories} verbrannten Kalorien und ${durationMin} Minuten aktiver Gehzeit. ` +
      `Dein gewähltes Tagesziel liegt bei ${goal.toLocaleString('de-DE')} Schritten (bisher zu ${percent} Prozent erreicht). `;

    if (steps >= goal) {
      speech += `Großartig! Du hast dein Tagesziel bereits erreicht!`;
    } else {
      const remaining = goal - steps;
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
    if (window.DeviceMotionEvent) {
      window.addEventListener('devicemotion', handleMotion, false);
    }
  }

  function handleMotion(event) {
    if (!settings.shakeEnabled || !state.isTracking) return;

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
    const todayStr = new Date().toISOString().slice(0, 10);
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
    const durationMin = state.todayDurationMinutes;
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

    // Button Label für Zielwahl
    const goalBtnLabel = document.getElementById('goal-btn-label');
    if (goalBtnLabel) {
      goalBtnLabel.textContent = `${goal.toLocaleString('de-DE')} Schritte`;
    }

    // 2. Status & Start/Stopp-Button
    const statusTextEl = document.getElementById('sensor-status-text');
    const btnToggle = document.getElementById('btn-toggle-tracking');

    if (state.isTracking) {
      if (btnToggle) {
        btnToggle.innerHTML = '⏸️ Schrittzählung pausieren';
        btnToggle.setAttribute('aria-label', 'Schrittzählung pausieren');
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
      durEl.closest('.sub-card').setAttribute('aria-label', `Aktive Gehzeit heute: ${durationMin} Minuten`);
    }

    const distEl = document.getElementById('today-distance');
    if (distEl) {
      const distStr = `${distanceKm.toFixed(2).replace('.', ',')} km`;
      distEl.textContent = distStr;
      distEl.closest('.sub-card').setAttribute('aria-label', `Zurückgelegte Distanz heute: ${distStr}`);
    }

    const calEl = document.getElementById('today-calories');
    if (calEl) {
      calEl.textContent = `${calories} kcal`;
      calEl.closest('.sub-card').setAttribute('aria-label', `Verbrannte Kalorien heute: ${calories} Kilokalorien`);
    }

    const paceEl = document.getElementById('today-pace');
    if (paceEl) {
      const paceVal = durationMin > 0 ? Math.round(steps / durationMin) : 0;
      paceEl.textContent = `${paceVal} /min`;
      paceEl.closest('.sub-card').setAttribute('aria-label', `Gehtempo: ${paceVal} Schritte pro Minute`);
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

    const entries = Object.entries(state.hourlyData);
    if (entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding: 1.2rem; color: var(--text-muted);">Noch keine Schritte heute aufgezeichnet. Starte die Zählung und bewege dich!</td></tr>`;
      return;
    }

    entries.forEach(([hour, data]) => {
      const row = document.createElement('tr');
      row.innerHTML = `
        <th scope="row"><strong>${hour}</strong></th>
        <td>${data.steps.toLocaleString('de-DE')} Schritte</td>
        <td>${data.duration} Min.</td>
        <td>${data.distance.replace('.', ',')} km</td>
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
      const dateStr = d.toISOString().slice(0, 10);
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
        dayDuration = state.todayDurationMinutes;
        dayDistance = calculateDistanceKm(state.todaySteps);
        dayCalories = calculateCalories(state.todaySteps);
        hasData = daySteps > 0;
      } else {
        // Vergangene Tage aus echten gespeicherten Daten suchen
        const found = (state.history || []).find(h => h.date === dateStr);
        if (found) {
          daySteps = found.steps;
          dayDuration = found.duration;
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
      let hasRecord = false;

      if (day === currentDayNum) {
        daySteps = state.todaySteps;
        dayDuration = state.todayDurationMinutes;
        dayDistance = calculateDistanceKm(state.todaySteps);
        hasRecord = daySteps > 0;
      } else if (day < currentDayNum) {
        const found = (state.history || []).find(h => h.date === dateStr);
        if (found) {
          daySteps = found.steps;
          dayDuration = found.duration;
          dayDistance = found.distance;
          hasRecord = true;
        }
      }

      if (hasRecord) activeDaysCount++;
      totalMonthSteps += daySteps;
      totalMonthKm += dayDistance;
      totalMonthMinutes += dayDuration;
      if (daySteps >= settings.dailyGoal && daySteps > 0) {
        daysWithGoalReached++;
      }

      const row = document.createElement('tr');
      const goalBadge = daySteps >= settings.dailyGoal && daySteps > 0 ? '✅ Erreicht' : (hasRecord ? '⏳ Offen' : '—');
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
    const hours = Math.floor(totalMonthMinutes / 60);
    const mins = totalMonthMinutes % 60;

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
      const daysPassed = (idx === currentMonthIdx) ? today.getDate() : 30;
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

    if (yTotalEl) yTotalEl.textContent = `${totalYearSteps.toLocaleString('de-DE')} Schritte`;
    if (yAvgEl) yAvgEl.textContent = `${Math.round(totalYearSteps / (today.getDate() || 1)).toLocaleString('de-DE')} Schritte/Tag`;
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
  function addSteps(count) {
    if (!state.isTracking) {
      announceScreenReader('Schrittzählung ist aktuell abgeschaltet. Bitte zuerst starten.');
      return;
    }

    const previousSteps = state.todaySteps;
    state.todaySteps += count;

    // Gehzeit aktualisieren (ca. 100 Schritte = 1 Minute)
    const additionalMin = Math.max(1, Math.round(count / 100));
    state.todayDurationMinutes += additionalMin;

    // Stundenstatistik der aktuellen Stunde erweitern
    const currentH = new Date().getHours();
    const currentHourStr = `${currentH.toString().padStart(2, '0')}:00 - ${(currentH + 1).toString().padStart(2, '0')}:00`;
    if (!state.hourlyData[currentHourStr]) {
      state.hourlyData[currentHourStr] = { steps: 0, duration: 0, distance: '0.00' };
    }
    state.hourlyData[currentHourStr].steps += count;
    state.hourlyData[currentHourStr].duration += additionalMin;
    state.hourlyData[currentHourStr].distance = ((state.hourlyData[currentHourStr].steps * settings.stepLengthCm) / 100000).toFixed(2);

    soundEffects.stepTick();
    triggerVibrate(25);

    // Meilenstein-Prüfung
    if (settings.speechInterval > 0) {
      const interval = settings.speechInterval;
      const currentMilestone = Math.floor(state.todaySteps / interval) * interval;
      if (currentMilestone > state.lastAnnouncedStepMilestone) {
        state.lastAnnouncedStepMilestone = currentMilestone;
        soundEffects.milestone();
        triggerVibrate([50, 50, 50]);
        speakText(`Meilenstein erreicht: ${state.todaySteps.toLocaleString('de-DE')} Schritte gelaufen!`);
      }
    }

    // Zielerreichungs-Check
    if (previousSteps < settings.dailyGoal && state.todaySteps >= settings.dailyGoal) {
      soundEffects.goalReached();
      triggerVibrate([100, 50, 100, 50, 150]);
      speakText(`Herzlichen Glückwunsch! Du hast dein gewähltes Tagesziel von ${settings.dailyGoal.toLocaleString('de-DE')} Schritten erreicht!`);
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
    applyTheme(settings.theme);
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.warn('Could not save settings', e);
    }
    if (window.AndroidBridge && typeof window.AndroidBridge.setShakeEnabled === 'function') {
      window.AndroidBridge.setShakeEnabled(settings.shakeEnabled);
    }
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
    document.body.className = '';
    document.body.classList.add(themeName);
  }

  // ==========================================
  // 12. EVENT LISTENER & INITIALISIERUNG
  // ==========================================
  function setupEventListeners() {
    // 1. Reiter / Tab Klicks
    tabs.forEach(t => {
      const btn = document.getElementById(t.id);
      if (btn) {
        btn.addEventListener('click', () => switchTab(t.id));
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

    if (btnOpenGoal && goalDialog) {
      btnOpenGoal.addEventListener('click', () => {
        soundEffects.click();
        if (customGoalInput) customGoalInput.value = settings.dailyGoal;
        updatePresetButtons(settings.dailyGoal);
        goalDialog.showModal();
        announceScreenReader('Tagesziel auswählen geöffnet');
      });
    }

    if (btnCloseGoal && goalDialog) {
      btnCloseGoal.addEventListener('click', () => {
        soundEffects.click();
        goalDialog.close();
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
        b.classList.toggle('active-preset', val === activeGoal);
      });
    }

    if (btnSaveGoalChoice && goalDialog) {
      btnSaveGoalChoice.addEventListener('click', () => {
        let chosen = 6000;
        if (customGoalInput) {
          chosen = parseInt(customGoalInput.value, 10) || 6000;
        }
        settings.dailyGoal = chosen;
        settings.goalChosen = true;
        saveSettings();
        updateUI();
        goalDialog.close();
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

    if (btnOpenSettings && settingsDialog) {
      btnOpenSettings.addEventListener('click', () => {
        soundEffects.click();
        populateSettingsForm();
        settingsDialog.showModal();
        announceScreenReader('Einstellungen geöffnet');
      });
    }

    if (btnCloseSettings && settingsDialog) {
      btnCloseSettings.addEventListener('click', () => {
        soundEffects.click();
        settingsDialog.close();
      });
    }

    if (btnSaveSettings && settingsDialog) {
      btnSaveSettings.addEventListener('click', () => {
        readSettingsForm();
        saveSettings();
        applyTheme(settings.theme);
        updateUI();
        settingsDialog.close();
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
        a.download = `schrittzaehler_echte_daten_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        speakText('Daten wurden als Datei exportiert.');
      });
    }

    const btnReset = document.getElementById('btn-reset-data');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        if (confirm('Möchtest du wirklich alle Aufzeichnungen komplett löschen und auf 0 setzen?')) {
          state.todaySteps = 0;
          state.todayDurationMinutes = 0;
          state.hourlyData = {};
          state.history = [];
          state.isTracking = false;
          state.lastAnnouncedStepMilestone = 0;
          saveState();
          updateUI();
          soundEffects.pause();
          triggerVibrate([200]);
          speakText('Alle Aufzeichnungen wurden vollständig auf Null zurückgesetzt.');
        }
      });
    }

    // 9. Tastatur-Kürzel für blinde Nutzer (Tastatursteuerung)
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 's' || key === ' ') {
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

    if (goalInput) settings.dailyGoal = parseInt(goalInput.value, 10) || 6000;
    if (weightInput) settings.weightKg = parseInt(weightInput.value, 10) || 75;
    if (stepLengthInput) settings.stepLengthCm = parseInt(stepLengthInput.value, 10) || 75;
    if (shakeInput) settings.shakeEnabled = shakeInput.checked;
    if (speechIntervalSelect) settings.speechInterval = parseInt(speechIntervalSelect.value, 10) || 0;
    if (soundInput) settings.soundEnabled = soundInput.checked;
    if (vibrationInput) settings.vibrationEnabled = vibrationInput.checked;
    if (themeSelect) settings.theme = themeSelect.value;
  }

  // ==========================================
  // 13. NATIVE ANDROID BRIDGE INITIALISIERUNG
  // ==========================================
  function setupAndroidBridge() {
    // Schrittaktualisierung vom nativen Hintergrunddienst empfangen
    window.onNativeStepUpdate = function (hardwareSteps) {
      if (state.isTracking) {
        const diff = hardwareSteps - state.todaySteps;
        if (diff > 0 && diff < 500) {
          addSteps(diff);
        } else if (diff !== 0) {
          state.todaySteps = Math.max(0, hardwareSteps);
          saveState();
          updateUI();
        }
      }
    };

    window.onNativeStepDetected = function () {
      if (state.isTracking) {
        addSteps(1);
      }
    };

    window.onNativeShakeDetected = function () {
      if (state.isTracking) {
        readAloudCurrentStatus();
      }
    };
  }

  // ==========================================
  // INITIALER START
  // ==========================================
  document.addEventListener('DOMContentLoaded', () => {
    loadSettings();
    loadState();
    setupEventListeners();
    initShakeDetection();
    setupAndroidBridge();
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
        announceScreenReader('Schrittzähler Barrierefrei geladen. Die Schrittzählung ist aktuell abgeschaltet. Drücke Taste P oder tippe auf Schrittzählung starten, um zu beginnen.');
      }, 400);
    }
  });

})();
