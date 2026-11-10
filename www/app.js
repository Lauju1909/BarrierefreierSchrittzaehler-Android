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
  const STORAGE_KEY_STATE = 'barrierefrei_schrittzaehler_state_v1';
  const STORAGE_KEY_SETTINGS = 'barrierefrei_schrittzaehler_settings_v1';

  // Standard-Einstellungen
  let settings = {
    dailyGoal: 8000,
    weightKg: 75,
    stepLengthCm: 75,
    shakeEnabled: true,
    speechInterval: 1000, // Alle 1000 Schritte Ansage
    soundEnabled: true,
    vibrationEnabled: true,
    theme: 'theme-yellow-black'
  };

  // Anwendungszustand
  let state = {
    isTracking: true,
    todaySteps: 6250,
    todayDurationMinutes: 52,
    hourlyData: {},
    weekData: [],
    monthData: [],
    yearData: [],
    lastAnnouncedStepMilestone: 6000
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
      // Zweiklang bei Meilenstein
      playTone(523.25, 0.15, 'sine', 0.15); // C5
      setTimeout(() => playTone(659.25, 0.15, 'sine', 0.15), 150); // E5
      setTimeout(() => playTone(783.99, 0.25, 'sine', 0.15), 300); // G5
    },
    goalReached: () => {
      // Fanfare bei Zielerreichung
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
    // 1. Prüfen, ob eine native Android-Brücke existiert
    if (window.AndroidBridge && typeof window.AndroidBridge.speakText === 'function') {
      window.AndroidBridge.speakText(text);
      return;
    }

    // 2. Web Speech API (Browser & WebView)
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel(); // Vorherige Ansagen stoppen

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'de-DE';
      utterance.rate = 1.0;
      utterance.pitch = 1.0;

      // Deutsche Stimme bevorzugen
      const voices = window.speechSynthesis.getVoices();
      const germanVoice = voices.find(v => v.lang && v.lang.startsWith('de'));
      if (germanVoice) {
        utterance.voice = germanVoice;
      }

      window.speechSynthesis.speak(utterance);
    }

    // Parallel in die Screenreader-Live-Region für TalkBack schreiben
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

    let speech = `Du bist heute ${steps.toLocaleString('de-DE')} Schritte gelaufen. ` +
      `Das entspricht ${distanceKm.toFixed(2).replace('.', ',')} Kilometern, ` +
      `${calories} verbrannten Kalorien und ${durationMin} Minuten Gehzeit. ` +
      `Du hast dein Tagesziel von ${goal.toLocaleString('de-DE')} Schritten zu ${percent} Prozent erreicht. `;

    if (steps >= goal) {
      speech += `Herzlichen Glückwunsch! Du hast dein Tagesziel für heute bereits übertroffen!`;
    } else {
      const remaining = goal - steps;
      speech += `Noch ${remaining.toLocaleString('de-DE')} Schritte bis zum Ziel. Weiter so!`;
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
    // Standardformel nach MET-Verfahren für mäßiges Gehen (~0.04 - 0.05 kcal pro Schritt bei 70-80 kg)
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
    if (currentTime - lastShakeTime < 2500) {
      // 2,5 Sekunden Mindestabstand zwischen Schüttel-Ansagen
      return;
    }

    if (lastX !== null) {
      const deltaX = Math.abs(acc.x - lastX);
      const deltaY = Math.abs(acc.y - lastY);
      const deltaZ = Math.abs(acc.z - lastZ);

      // Schwellenwert für kräftiges Schütteln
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
  // 7. BEISPIELDATEN-GENERATOR (Statistiken)
  // ==========================================
  function generateHistoricalData() {
    // 1. Stunden-Verteilung für heute
    const hourly = {};
    const currentHour = new Date().getHours();
    for (let h = 6; h <= currentHour; h++) {
      const hourStr = `${h.toString().padStart(2, '0')}:00 - ${(h + 1).toString().padStart(2, '0')}:00`;
      const stepsInHour = Math.floor(400 + Math.random() * 850);
      const durMin = Math.round(stepsInHour / 100);
      hourly[hourStr] = {
        steps: stepsInHour,
        duration: durMin,
        distance: ((stepsInHour * settings.stepLengthCm) / 100000).toFixed(2)
      };
    }
    state.hourlyData = hourly;

    // 2. Wochen-Daten (Letzte 7 Tage)
    const weekdays = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
    const week = [];
    const today = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dayName = (i === 0) ? 'Heute' : (i === 1 ? 'Gestern' : weekdays[d.getDay()]);
      const dateFormatted = `${d.getDate().toString().padStart(2, '0')}.${(d.getMonth() + 1).toString().padStart(2, '0')}.`;
      
      const steps = (i === 0) ? state.todaySteps : Math.floor(6500 + Math.sin(i * 1.5) * 2800 + Math.random() * 1000);
      const durMin = (i === 0) ? state.todayDurationMinutes : Math.round(steps / 95);
      const km = calculateDistanceKm(steps);
      const kcal = calculateCalories(steps);
      const reached = steps >= settings.dailyGoal;

      week.push({
        label: `${dayName} (${dateFormatted})`,
        dayName: dayName,
        date: dateFormatted,
        steps: steps,
        duration: durMin,
        distance: km,
        calories: kcal,
        goalReached: reached
      });
    }
    state.weekData = week;

    // 3. Monats-Daten (30 Tage)
    const month = [];
    for (let day = 1; day <= 30; day++) {
      const steps = Math.floor(5800 + Math.cos(day * 0.4) * 2200 + Math.random() * 1400);
      month.push({
        day: `${day}. des Monats`,
        steps: steps,
        duration: Math.round(steps / 92),
        distance: calculateDistanceKm(steps),
        goalReached: steps >= settings.dailyGoal
      });
    }
    state.monthData = month;

    // 4. Jahres-Daten (12 Monate)
    const monthNames = [
      'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
      'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
    ];
    const year = [];
    monthNames.forEach((mName, idx) => {
      const daysInMonth = (idx === 1) ? 28 : (idx % 2 === 0 ? 31 : 30);
      const avgSteps = Math.floor(6800 + (idx >= 4 && idx <= 8 ? 2000 : 0) + Math.random() * 600);
      const totalSteps = avgSteps * daysInMonth;
      const totalKm = calculateDistanceKm(totalSteps);
      const totalHours = Math.round((totalSteps / 95) / 60);

      year.push({
        monthName: mName,
        totalSteps: totalSteps,
        dailyAvg: avgSteps,
        distanceKm: totalKm,
        durationHours: totalHours
      });
    });
    state.yearData = year;
  }

  // ==========================================
  // 8. BENUTZEROBERFLÄCHE AKTUALISIEREN
  // ==========================================
  function updateUI() {
    const steps = state.todaySteps;
    const goal = settings.dailyGoal;
    const distanceKm = calculateDistanceKm(steps);
    const calories = calculateCalories(steps);
    const durationMin = state.todayDurationMinutes;
    const percent = Math.min(100, Math.round((steps / goal) * 100));
    const remaining = Math.max(0, goal - steps);

    // 1. Hauptanzeige
    const stepsEl = document.getElementById('today-steps');
    if (stepsEl) {
      stepsEl.textContent = steps.toLocaleString('de-DE');
      stepsEl.setAttribute('aria-label', `${steps.toLocaleString('de-DE')} Schritte`);
    }

    // Fortschrittsbalken & Text
    const progressTextEl = document.getElementById('today-progress-text');
    if (progressTextEl) {
      progressTextEl.textContent = `Ziel: ${goal.toLocaleString('de-DE')} Schritte (${percent}%)`;
    }

    const remainingTextEl = document.getElementById('today-remaining-text');
    if (remainingTextEl) {
      if (steps >= goal) {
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

    // 2. Nebenmetriken (Gehzeit, Distanz, Kalorien, Tempo)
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
      const paceVal = durationMin > 0 ? Math.round(steps / durationMin) : 95;
      paceEl.textContent = `${paceVal} /min`;
      paceEl.closest('.sub-card').setAttribute('aria-label', `Durchschnittliches Gehtempo: ${paceVal} Schritte pro Minute`);
    }

    // 3. Tabellen aktualisieren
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
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;">Noch keine Aufzeichnungen für heute vorhanden.</td></tr>`;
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
    if (!tbody || !state.weekData) return;
    tbody.innerHTML = '';

    let totalSteps = 0;
    let totalKm = 0;
    let totalCal = 0;
    let bestDay = null;

    state.weekData.forEach(day => {
      totalSteps += day.steps;
      totalKm += day.distance;
      totalCal += day.calories;

      if (!bestDay || day.steps > bestDay.steps) {
        bestDay = day;
      }

      const row = document.createElement('tr');
      const statusIcon = day.goalReached ? '✅ Erreicht' : '⏳ Offen';
      row.innerHTML = `
        <th scope="row"><strong>${day.label}</strong></th>
        <td>${day.steps.toLocaleString('de-DE')}</td>
        <td>${day.duration} Min.</td>
        <td>${day.distance.toFixed(2).replace('.', ',')} km</td>
        <td>${day.calories} kcal</td>
        <td>${statusIcon}</td>
      `;
      tbody.appendChild(row);
    });

    // Wochen-Zusammenfassungskarte
    const avgSteps = Math.round(totalSteps / state.weekData.length);
    const avgEl = document.getElementById('week-avg');
    const totalEl = document.getElementById('week-total');
    const distEl = document.getElementById('week-distance');
    const calEl = document.getElementById('week-calories');
    const bestEl = document.getElementById('week-best-day');

    if (avgEl) avgEl.textContent = `${avgSteps.toLocaleString('de-DE')} / Tag`;
    if (totalEl) totalEl.textContent = `${totalSteps.toLocaleString('de-DE')} Schritte`;
    if (distEl) distEl.textContent = `${totalKm.toFixed(2).replace('.', ',')} km`;
    if (calEl) calEl.textContent = `${totalCal.toLocaleString('de-DE')} kcal`;
    if (bestEl && bestDay) {
      bestEl.textContent = `🌟 Bester Tag: ${bestDay.label} mit ${bestDay.steps.toLocaleString('de-DE')} Schritten!`;
    }
  }

  function renderMonthTable() {
    const tbody = document.getElementById('month-tbody');
    if (!tbody || !state.monthData) return;
    tbody.innerHTML = '';

    let totalSteps = 0;
    let totalKm = 0;
    let totalDurationMin = 0;
    let goalsMet = 0;

    state.monthData.forEach(day => {
      totalSteps += day.steps;
      totalKm += day.distance;
      totalDurationMin += day.duration;
      if (day.goalReached) goalsMet++;

      const row = document.createElement('tr');
      row.innerHTML = `
        <th scope="row"><strong>${day.day}</strong></th>
        <td>${day.steps.toLocaleString('de-DE')}</td>
        <td>${day.duration} Min.</td>
        <td>${day.distance.toFixed(2).replace('.', ',')} km</td>
        <td>${day.goalReached ? '✅' : '—'}</td>
      `;
      tbody.appendChild(row);
    });

    const totalDays = state.monthData.length;
    const avgSteps = Math.round(totalSteps / totalDays);
    const hours = Math.floor(totalDurationMin / 60);
    const mins = totalDurationMin % 60;
    const goalRatePercent = Math.round((goalsMet / totalDays) * 100);

    const mTotalEl = document.getElementById('month-total');
    const mAvgEl = document.getElementById('month-avg');
    const mDurEl = document.getElementById('month-duration');
    const mDistEl = document.getElementById('month-distance');
    const mGoalRateEl = document.getElementById('month-goal-rate');

    if (mTotalEl) mTotalEl.textContent = `${totalSteps.toLocaleString('de-DE')} Schritte`;
    if (mAvgEl) mAvgEl.textContent = `${avgSteps.toLocaleString('de-DE')} Schritte`;
    if (mDurEl) mDurEl.textContent = `${hours} Std. ${mins} Min.`;
    if (mDistEl) mDistEl.textContent = `${totalKm.toFixed(1).replace('.', ',')} km`;
    if (mGoalRateEl) {
      mGoalRateEl.textContent = `🎯 Zielerreichung: An ${goalsMet} von ${totalDays} Tagen Ziel erreicht (${goalRatePercent}%)`;
    }
  }

  function renderYearTable() {
    const tbody = document.getElementById('year-tbody');
    if (!tbody || !state.yearData) return;
    tbody.innerHTML = '';

    let totalYearSteps = 0;
    let totalYearKm = 0;
    let bestMonth = null;

    state.yearData.forEach(m => {
      totalYearSteps += m.totalSteps;
      totalYearKm += m.distanceKm;

      if (!bestMonth || m.totalSteps > bestMonth.totalSteps) {
        bestMonth = m;
      }

      const row = document.createElement('tr');
      row.innerHTML = `
        <th scope="row"><strong>${m.monthName}</strong></th>
        <td>${m.totalSteps.toLocaleString('de-DE')}</td>
        <td>${m.dailyAvg.toLocaleString('de-DE')} / Tag</td>
        <td>${m.distanceKm.toFixed(0).replace('.', ',')} km</td>
        <td>${m.durationHours} Std.</td>
      `;
      tbody.appendChild(row);
    });

    const yTotalEl = document.getElementById('year-total');
    const yAvgEl = document.getElementById('year-avg');
    const yDistEl = document.getElementById('year-distance');
    const yCalEl = document.getElementById('year-calories');
    const yBestEl = document.getElementById('year-best-month');

    const totalDaysYear = 365;
    const dailyAvgYear = Math.round(totalYearSteps / totalDaysYear);
    const totalCalYear = calculateCalories(totalYearSteps);

    if (yTotalEl) yTotalEl.textContent = `${totalYearSteps.toLocaleString('de-DE')} Schritte`;
    if (yAvgEl) yAvgEl.textContent = `${dailyAvgYear.toLocaleString('de-DE')} Schritte/Tag`;
    if (yDistEl) yDistEl.textContent = `${totalYearKm.toFixed(0).replace('.', ',')} km`;
    if (yCalEl) yCalEl.textContent = `${totalCalYear.toLocaleString('de-DE')} kcal`;
    if (yBestEl && bestMonth) {
      yBestEl.textContent = `🏆 Aktivster Monat: ${bestMonth.monthName} mit ${bestMonth.totalSteps.toLocaleString('de-DE')} Schritten!`;
    }
  }

  // ==========================================
  // 9. SCHRITTE HINZUFÜGEN & SIMULATION
  // ==========================================
  function addSteps(count) {
    if (!state.isTracking) return;

    const previousSteps = state.todaySteps;
    state.todaySteps += count;

    // Gehzeit aktualisieren (ca. 100 Schritte pro Minute)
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

    // Audio & Haptik
    soundEffects.stepTick();
    triggerVibrate(25);

    // Meilenstein-Prüfung (z. B. alle 1000 Schritte)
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
      speakText(`Glückwunsch! Du hast dein Tagesziel von ${settings.dailyGoal.toLocaleString('de-DE')} Schritten erreicht!`);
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
    applyTheme(settings.theme);
  }

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(settings));
    } catch (e) {
      console.warn('Could not save settings', e);
    }
  }

  function loadState() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_STATE);
      if (saved) {
        state = Object.assign(state, JSON.parse(saved));
      } else {
        generateHistoricalData();
      }
    } catch (e) {
      console.warn('Could not load state', e);
      generateHistoricalData();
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
        addSteps(50);
        announceScreenReader('50 Testschritte hinzugefügt');
      });
    }

    // 4. Tracking Pausieren / Fortsetzen
    const btnToggle = document.getElementById('btn-toggle-tracking');
    if (btnToggle) {
      btnToggle.addEventListener('click', () => {
        state.isTracking = !state.isTracking;
        const statusText = document.getElementById('sensor-status-text');
        if (state.isTracking) {
          btnToggle.innerHTML = '⏸️ Zählung pausieren';
          btnToggle.setAttribute('aria-label', 'Schrittzählung pausieren');
          if (statusText) statusText.innerHTML = '🟢 <strong>Schrittsensor aktiv:</strong> Zählt im Hintergrund weiter.';
          soundEffects.resume();
          triggerVibrate([40, 40]);
          speakText('Schrittzählung fortgesetzt.');
        } else {
          btnToggle.innerHTML = '▶️ Zählung fortsetzen';
          btnToggle.setAttribute('aria-label', 'Schrittzählung fortsetzen');
          if (statusText) statusText.innerHTML = '🟡 <strong>Schrittsensor pausiert:</strong> Keine Messung.';
          soundEffects.pause();
          triggerVibrate([100]);
          speakText('Schrittzählung pausiert.');
        }
      });
    }

    // 5. Einstellungen Dialog Öffnen / Schließen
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
        announceScreenReader('Einstellungen geschlossen');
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
        speakText('Einstellungen erfolgreich gespeichert.');
      });
    }

    // 6. Daten Export & Reset
    const btnExport = document.getElementById('btn-export-data');
    if (btnExport) {
      btnExport.addEventListener('click', () => {
        soundEffects.click();
        const exportData = { settings, state };
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `schrittzaehler_backup_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        speakText('Daten wurden als Datei exportiert.');
      });
    }

    const btnReset = document.getElementById('btn-reset-data');
    if (btnReset) {
      btnReset.addEventListener('click', () => {
        if (confirm('Möchtest du wirklich alle Schritte und Verläufe auf 0 zurücksetzen?')) {
          state.todaySteps = 0;
          state.todayDurationMinutes = 0;
          state.lastAnnouncedStepMilestone = 0;
          generateHistoricalData();
          saveState();
          updateUI();
          soundEffects.pause();
          triggerVibrate([200]);
          speakText('Alle Schrittdaten wurden auf Null zurückgesetzt.');
        }
      });
    }

    // 7. Tastatur-Kürzel für blinde Nutzer (Tastatursteuerung)
    window.addEventListener('keydown', (e) => {
      // Nicht auslösen wenn in einem Textfeld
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
      } else if (key === 'o') {
        e.preventDefault();
        if (settingsDialog && !settingsDialog.open) {
          btnOpenSettings.click();
        }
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

    if (goalInput) settings.dailyGoal = parseInt(goalInput.value, 10) || 8000;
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
    // Wenn die App in der nativen Android-App läuft, horchen wir auf Schritt-Events
    window.onNativeStepDetected = function (totalHardwareSteps) {
      addSteps(1);
    };

    window.onNativeShakeDetected = function () {
      readAloudCurrentStatus();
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

    // Begrüßung für Screenreader
    setTimeout(() => {
      announceScreenReader('Schrittzähler Barrierefrei geladen. Drücke Taste S oder schüttele das Gerät für die aktuelle Schrittzahl.');
    }, 400);
  });

})();
