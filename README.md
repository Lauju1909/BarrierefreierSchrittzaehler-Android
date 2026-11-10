# 🚶 Schrittzähler Barrierefrei (Android)

Ein 100% barrierefreier Schrittzähler mit nativer **TalkBack-Optimierung**, **deutscher Sprachausgabe (TTS)**, **akustischen Earcons** und **Perioden-Statistiken** (Tag, Woche, Monat, Jahr) für blinde und sehbehinderte Menschen.

Entwickelt für den **Lauju Store** (F-Droid Repo) und den **Google Play Store**.

---

## ✨ Hauptfunktionen

### 1. Speziell für Blinde & Sehbehinderte
- 🔊 **Volle Screenreader-Semantik (TalkBack):** Alle Buttons, Kennzahlen und Tabellen haben präzise `aria-label`- und Semantik-Attribute.
- 📱 **Schüttel-Geste (Shake-to-Speak):** Ein kurzes Schütteln des Smartphones liest den aktuellen Stand (Schritte, Distanz, Kalorien, Gehzeit) sofort laut vor.
- 🎵 **Akustische Signale (Earcons):** Sound-Feedback für Navigation, Meilensteine (alle 1.000 Schritte) und Zielerreichung (Fanfare).
- 📳 **Haptisches Feedback:** Vibration bei Bedienung und Meilensteinen.
- 🎨 **Farbthemen mit Maximal-Kontrast:**
  - Gelb auf Tiefschwarz (Standard)
  - Weiß auf Tiefschwarz (AMOLED)
  - Türkis auf Tiefschwarz
  - Klassischer Hellmodus
- ⌨️ **Tastatur-Kurzbefehle:**
  - `S` oder `Leertaste`: Stand laut vorlesen
  - `1` / `H`: Heute
  - `2` / `W`: Woche
  - `3` / `M`: Monat
  - `4` / `J`: Jahr
  - `O`: Einstellungen öffnen

### 2. Perioden-Statistiken
- **Heute:** Schritte, aktive Gehzeit in Minuten, Distanz in Kilometern, Aktivitätskalorien, Gehtempo und stündliche Aufschlüsselung.
- **Woche:** Letzte 7 Tage im Detail, Wochenschnitt, Wochensumme und bester Tag.
- **Monat:** 30 Tage Übersicht, Monatssumme, aktiver Tagesschnitt und Zielerreichungsquote.
- **Jahr:** Alle 12 Monate des Jahres im Vergleich, Jahressumme und aktivster Monat.

### 3. Android-Systemintegration
- **Akkusparender Foreground-Service (`StepTrackingService`):** Zählt auch bei gesperrtem Bildschirm und im Ruhemodus zuverlässig weiter.
- **Automatischer Neustart (`BootReceiver`):** Startet den Schrittdienst nach dem Einschalten des Smartphones automatisch.
- **Hardware-Sensoren:** Nutzt `Sensor.TYPE_STEP_COUNTER` mit Fallback auf `TYPE_STEP_DETECTOR` und Beschleunigungssensor.
- **100% Datenschutz & Offline:** Alle Bewegungs- und Gesundheitsdaten bleiben lokal auf dem Gerät.

---

## 📁 Projektstruktur

```
BarrierefreierSchrittzaehler_Android/
├── www/                       # Barrierefreie Web-App (HTML5, TalkBack ARIA, Web Audio, CSS)
│   ├── index.html
│   ├── style.css
│   └── app.js
├── android/                   # Natives Android-Projekt (Gradle 8, API 36)
│   └── app/src/main/
│       ├── AndroidManifest.xml
│       └── java/de/lauri/schrittzaehler/
│           ├── MainActivity.java
│           ├── StepTrackingService.java   # Hintergrund-Schrittdienst & Shake-Erkennung
│           ├── BootReceiver.java          # Autostart nach Neustart
│           └── AndroidBridge.java         # JS-zu-Android Brücke
├── fastlane/metadata/android/ # Metadaten & Beschreibungen (de-DE, en-US)
├── fdroid/                    # F-Droid Metadaten für Lauju Store
└── .github/workflows/         # Automatische CI/CD APK-Builds
```

---

## 🚀 Bauen & Installieren

### 1. Voraussetzungen
- Node.js (v20 oder höher)
- Java JDK 21
- Android SDK (API 34/36)

### 2. Kompilieren
```bash
# Web-Assets synchronisieren
npx cap sync android

# Debug APK bauen
cd android
./gradlew assembleDebug

# Release APK bauen
./gradlew assembleRelease
```

Die fertige APK befindet sich in:
`android/app/build/outputs/apk/debug/app-debug.apk`
sowie in:
`C:\Users\lauri\.gemini\antigravity\scratch\PLAYSTORE_RELEASES\Schrittzaehler_Barrierefrei_v1.0.0.apk`
