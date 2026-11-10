# Schrittzähler Barrierefrei - Entwicklungsrichtlinien

## Projektüberblick
- **Paket-ID:** `de.lauri.schrittzaehler`
- **Zielgruppe:** Blinde, sehbehinderte und motorisch eingeschränkte Menschen.
- **Plattform:** Android 8.0+ (API 24 bis 36), optimiert für Google TalkBack.
- **Stores:** Lauju Store (F-Droid Repo) & Google Play Store.

## Kernarchitektur
1. **Frontend (`www/`):**
   - Barrierefreies HTML5, CSS3 und Vanilla JS.
   - Screenreader-Live-Regionen (`aria-live="polite"` / `assertive`).
   - Web Audio API für Barrierefreiheits-Earcons (ohne externe Sound-Dateien).
   - Responsive Touch-Ziele mind. 52×52 dp.

2. **Android Backend (`android/`):**
   - `StepTrackingService`: Foreground Service mit `FOREGROUND_SERVICE_HEALTH` für akkusparende Zählung bei ausgeschaltetem Display.
   - `BootReceiver`: Stellt Dienst nach Reboot wieder her.
   - `AndroidBridge`: Verknüpft native TTS, Sensordaten und Vibration mit der UI.

3. **CI/CD:**
   - `.github/workflows/build-apk.yml` baut und veröffentlicht Release-APKs.
