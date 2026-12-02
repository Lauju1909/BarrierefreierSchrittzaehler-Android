package de.lauri.schrittzaehler;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.IBinder;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.speech.tts.TextToSpeech;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class StepTrackingService extends Service implements SensorEventListener, TextToSpeech.OnInitListener {

    private static final String TAG = "StepTrackingService";

    public static final String CHANNEL_ID = "step_counter_service_channel";
    public static final int NOTIFICATION_ID = 1001;
    public static final String ACTION_STEP_UPDATE = "de.lauri.schrittzaehler.STEP_UPDATE";
    public static final String ACTION_SHAKE_DETECTED = "de.lauri.schrittzaehler.SHAKE_DETECTED";
    public static final String ACTION_RESET_STEPS = "de.lauri.schrittzaehler.RESET_STEPS";
    public static final String ACTION_SET_SHAKE = "de.lauri.schrittzaehler.SET_SHAKE";
    public static final String EXTRA_STEPS = "extra_steps";
    public static final String EXTRA_SHAKE_ENABLED = "extra_shake_enabled";

    public static final String PREFS_NAME = "StepCounterPrefs";
    public static final String KEY_TODAY_DATE = "today_date";
    public static final String KEY_TODAY_STEPS = "today_steps";
    public static final String KEY_TRACKING_ENABLED = "tracking_enabled";
    public static final String KEY_SHAKE_ENABLED = "shake_enabled";
    public static final String KEY_VIBRATION_ENABLED = "vibration_enabled";

    public static volatile boolean isRunning = false;
    public static volatile boolean isActivityInForeground = false;

    private SensorManager sensorManager;
    private Sensor stepCounterSensor;
    private Sensor stepDetectorSensor;
    private Sensor accelerometerSensor;

    private SharedPreferences prefs;
    private int todaySteps = 0;
    private int lastHardwareSensorValue = -1;
    private String currentDateStr = "";

    private TextToSpeech tts;
    private boolean ttsReady = false;

    // Schüttel-Erkennung
    private boolean isShakeListenerRegistered = false;
    private long lastShakeTimestamp = 0;
    private boolean hasLastAccel = false;
    private float lastX = 0f, lastY = 0f, lastZ = 0f;

    public static String getTodayDateString() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    /**
     * Berechnet den Schrittzuwachs aus dem kumulativen Hardware-Step-Counter.
     * Bei erster Messung (lastSensorValue < 0) wird 0 geliefert, sodass gespeicherte
     * Tagesschritte über Pausen und Geräteneustarts hinweg erhalten bleiben.
     */
    static int computeStepDelta(int currentSensorValue, int lastSensorValue) {
        if (currentSensorValue < 0) {
            return 0;
        }
        if (lastSensorValue < 0) {
            return 0;
        }
        if (currentSensorValue < lastSensorValue) {
            // Sensor wurde z.B. nach Reboot zurückgesetzt
            return currentSensorValue;
        }
        return currentSensorValue - lastSensorValue;
    }

    static boolean isShakeTrigger(float deltaX, float deltaY, float deltaZ) {
        return (deltaX > 16f && deltaY > 16f) || (deltaX > 22f || deltaY > 22f || deltaZ > 22f);
    }

    /**
     * Die App darf nur sprechen, wenn sie sichtbar im Vordergrund geöffnet ist.
     * Im Hintergrund wird ausschließlich gezählt.
     */
    static boolean shouldHandleShakeSpeech(boolean activityInForeground, boolean shakeEnabled) {
        return activityInForeground && shakeEnabled;
    }

    @SuppressWarnings("deprecation")
    public static void vibrateOneShot(Context context, long durationMs) {
        if (context == null || durationMs <= 0) return;
        long safeDuration = Math.min(durationMs, 2000L);
        try {
            Vibrator vibrator;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager manager = (VibratorManager) context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = (manager != null) ? manager.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) context.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(safeDuration, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(safeDuration);
            }
        } catch (Exception e) {
            Log.w(TAG, "Vibration failed", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);

        // Android 14+ (API 34+) erfordert ACTIVITY_RECOGNITION für FOREGROUND_SERVICE_HEALTH
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            boolean hasActivityPerm = ContextCompat.checkSelfPermission(
                    this, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
            if (!hasActivityPerm) {
                Log.w(TAG, "ACTIVITY_RECOGNITION missing on API 34+, stopping service safely.");
                isRunning = false;
                stopSelf();
                return;
            }
        }

        // Datum und Schritte prüfen
        checkDateRollover();
        lastHardwareSensorValue = -1;
        hasLastAccel = false;

        createNotificationChannel();
        try {
            int fgsType = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
                    ? ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH
                    : 0;
            ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), fgsType);
        } catch (SecurityException | IllegalStateException e) {
            Log.e(TAG, "Failed to start foreground health service", e);
            isRunning = false;
            stopSelf();
            return;
        }

        isRunning = true;
        prefs.edit().putBoolean(KEY_TRACKING_ENABLED, true).apply();

        // TTS initialisieren
        tts = new TextToSpeech(this, this);

        // Sensoren registrieren
        if (sensorManager != null) {
            stepCounterSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
            stepDetectorSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_DETECTOR);
            accelerometerSensor = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);

            if (stepCounterSensor != null) {
                sensorManager.registerListener(this, stepCounterSensor, SensorManager.SENSOR_DELAY_UI);
            } else if (stepDetectorSensor != null) {
                sensorManager.registerListener(this, stepDetectorSensor, SensorManager.SENSOR_DELAY_UI);
            }

            // Schüttelsensor nur registrieren, wenn in Einstellungen aktiviert
            boolean shakeEnabled = prefs.getBoolean(KEY_SHAKE_ENABLED, true);
            updateShakeSensorRegistration(shakeEnabled);
        }
    }

    private void checkDateRollover() {
        String today = getTodayDateString();
        String savedDate = prefs.getString(KEY_TODAY_DATE, "");

        if (!today.equals(savedDate)) {
            currentDateStr = today;
            todaySteps = 0;
            lastHardwareSensorValue = -1;

            prefs.edit()
                    .putString(KEY_TODAY_DATE, today)
                    .putInt(KEY_TODAY_STEPS, 0)
                    .apply();
        } else {
            currentDateStr = savedDate;
            todaySteps = prefs.getInt(KEY_TODAY_STEPS, 0);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!isRunning) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null) {
            if (ACTION_RESET_STEPS.equals(intent.getAction())) {
                resetStepsToZero();
            } else if (ACTION_SET_SHAKE.equals(intent.getAction())) {
                boolean enabled = intent.getBooleanExtra(EXTRA_SHAKE_ENABLED, true);
                prefs.edit().putBoolean(KEY_SHAKE_ENABLED, enabled).apply();
                updateShakeSensorRegistration(enabled);
            } else {
                checkDateRollover();
                updateNotification();
            }
        } else {
            checkDateRollover();
            updateNotification();
        }
        return START_STICKY;
    }

    public void updateShakeSensorRegistration(boolean enabled) {
        if (sensorManager == null || accelerometerSensor == null) return;
        if (enabled && !isShakeListenerRegistered) {
            hasLastAccel = false;
            sensorManager.registerListener(this, accelerometerSensor, SensorManager.SENSOR_DELAY_NORMAL);
            isShakeListenerRegistered = true;
        } else if (!enabled && isShakeListenerRegistered) {
            sensorManager.unregisterListener(this, accelerometerSensor);
            isShakeListenerRegistered = false;
            hasLastAccel = false;
        }
    }

    public void resetStepsToZero() {
        todaySteps = 0;
        lastHardwareSensorValue = -1;
        prefs.edit()
                .putString(KEY_TODAY_DATE, getTodayDateString())
                .putInt(KEY_TODAY_STEPS, 0)
                .apply();
        saveAndNotify();
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null || event.values == null || event.values.length == 0) {
            return;
        }

        checkDateRollover();

        // 1. Hardware Step Counter Sensor (akkusparend)
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER) {
            int totalStepsFromReboot = (int) event.values[0];
            int delta = computeStepDelta(totalStepsFromReboot, lastHardwareSensorValue);
            lastHardwareSensorValue = totalStepsFromReboot;

            if (delta > 0) {
                todaySteps += delta;
                saveAndNotify();
            }
        }
        // 2. Fallback: Step Detector
        else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR) {
            todaySteps++;
            saveAndNotify();
        }
        // 3. Schüttel-Erkennung für Sprachansage (nur wenn aktiviert)
        else if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER && event.values.length >= 3) {
            if (prefs.getBoolean(KEY_SHAKE_ENABLED, true)) {
                detectShake(event);
            }
        }
    }

    private void detectShake(SensorEvent event) {
        if (!shouldHandleShakeSpeech(isActivityInForeground, prefs.getBoolean(KEY_SHAKE_ENABLED, true))) {
            return;
        }

        float x = event.values[0];
        float y = event.values[1];
        float z = event.values[2];

        if (!hasLastAccel) {
            lastX = x;
            lastY = y;
            lastZ = z;
            hasLastAccel = true;
            return;
        }

        long now = System.currentTimeMillis();
        if (now - lastShakeTimestamp < 3000) {
            lastX = x;
            lastY = y;
            lastZ = z;
            return;
        }

        float deltaX = Math.abs(x - lastX);
        float deltaY = Math.abs(y - lastY);
        float deltaZ = Math.abs(z - lastZ);

        lastX = x;
        lastY = y;
        lastZ = z;

        if (isShakeTrigger(deltaX, deltaY, deltaZ)) {
            lastShakeTimestamp = now;
            onShakeDetected();
        }
    }

    private void onShakeDetected() {
        // Nur sprechen, wenn die App im Vordergrund geöffnet ist; im Hintergrund nur zählen.
        if (!shouldHandleShakeSpeech(isActivityInForeground, prefs.getBoolean(KEY_SHAKE_ENABLED, true))) {
            return;
        }
        Intent broadcast = new Intent(ACTION_SHAKE_DETECTED);
        broadcast.setPackage(getPackageName());
        sendBroadcast(broadcast);
    }

    public void announceStepsSpeech() {
        if (!isActivityInForeground) {
            return;
        }
        if (ttsReady && tts != null) {
            String text = "Heute gelaufen: " + todaySteps + " Schritte.";
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "step_announcement");
        }
    }

    private void saveAndNotify() {
        prefs.edit()
                .putString(KEY_TODAY_DATE, currentDateStr.isEmpty() ? getTodayDateString() : currentDateStr)
                .putInt(KEY_TODAY_STEPS, todaySteps)
                .apply();
        updateNotification();

        // Broadcast an MainActivity / WebView senden
        Intent broadcast = new Intent(ACTION_STEP_UPDATE);
        broadcast.putExtra(EXTRA_STEPS, todaySteps);
        broadcast.setPackage(getPackageName());
        sendBroadcast(broadcast);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Schrittzähler Aktivitäts-Dienst",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Zeigt die aktuell gezählten Schritte für barrierefreies Tracking");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        Intent notificationIntent = new Intent(this, MainActivity.class);
        PendingIntent pendingIntent = PendingIntent.getActivity(
                this, 0, notificationIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle("Schrittzähler Barrierefrei")
                .setContentText("Heute: " + todaySteps + " Schritte")
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentIntent(pendingIntent)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
    }

    private void updateNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID, buildNotification());
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            int result = tts.setLanguage(Locale.GERMAN);
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
                result = tts.setLanguage(Locale.getDefault());
            }
            ttsReady = (result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED);
        }
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        isShakeListenerRegistered = false;
        hasLastAccel = false;
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
