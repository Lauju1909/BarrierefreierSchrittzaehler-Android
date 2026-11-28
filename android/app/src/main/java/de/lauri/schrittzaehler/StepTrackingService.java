package de.lauri.schrittzaehler;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.IBinder;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class StepTrackingService extends Service implements SensorEventListener, TextToSpeech.OnInitListener {

    public static final String CHANNEL_ID = "step_counter_service_channel";
    public static final int NOTIFICATION_ID = 1001;
    public static final String ACTION_STEP_UPDATE = "de.lauri.schrittzaehler.STEP_UPDATE";
    public static final String ACTION_RESET_STEPS = "de.lauri.schrittzaehler.RESET_STEPS";
    public static final String ACTION_SET_SHAKE = "de.lauri.schrittzaehler.SET_SHAKE";
    public static final String EXTRA_STEPS = "extra_steps";
    public static final String EXTRA_SHAKE_ENABLED = "extra_shake_enabled";

    private static final String PREFS_NAME = "StepCounterPrefs";
    private static final String KEY_TODAY_DATE = "today_date";
    private static final String KEY_TODAY_STEPS = "today_steps";
    private static final String KEY_INITIAL_HARDWARE_STEPS = "initial_hardware_steps";
    public static final String KEY_SHAKE_ENABLED = "shake_enabled";

    private SensorManager sensorManager;
    private Sensor stepCounterSensor;
    private Sensor stepDetectorSensor;
    private Sensor accelerometerSensor;

    private SharedPreferences prefs;
    private int todaySteps = 0;
    private int initialHardwareSteps = -1;
    private int lastHardwareSensorValue = -1;
    private String currentDateStr = "";

    private TextToSpeech tts;
    private boolean ttsReady = false;
    private Vibrator vibrator;

    // Schüttel-Erkennung
    private boolean isShakeListenerRegistered = false;
    private long lastShakeTimestamp = 0;
    private float lastX = 0, lastY = 0, lastZ = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
        sensorManager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);

        // TTS initialisieren
        tts = new TextToSpeech(this, this);

        // Datum und Schritte prüfen
        checkDateRollover();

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

        createNotificationChannel();
        startForeground(NOTIFICATION_ID, buildNotification());
    }

    private void checkDateRollover() {
        String today = new SimpleDateFormat("yyyy-MM-dd", Locale.getDefault()).format(new Date());
        String savedDate = prefs.getString(KEY_TODAY_DATE, "");

        if (!today.equals(savedDate)) {
            currentDateStr = today;
            todaySteps = 0;
            initialHardwareSteps = -1;

            prefs.edit()
                    .putString(KEY_TODAY_DATE, today)
                    .putInt(KEY_TODAY_STEPS, 0)
                    .putInt(KEY_INITIAL_HARDWARE_STEPS, -1)
                    .apply();
        } else {
            currentDateStr = savedDate;
            todaySteps = prefs.getInt(KEY_TODAY_STEPS, 0);
            initialHardwareSteps = prefs.getInt(KEY_INITIAL_HARDWARE_STEPS, -1);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            if (ACTION_RESET_STEPS.equals(intent.getAction())) {
                resetStepsToZero();
            } else if (ACTION_SET_SHAKE.equals(intent.getAction())) {
                boolean enabled = intent.getBooleanExtra(EXTRA_SHAKE_ENABLED, true);
                prefs.edit().putBoolean(KEY_SHAKE_ENABLED, enabled).apply();
                updateShakeSensorRegistration(enabled);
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
            sensorManager.registerListener(this, accelerometerSensor, SensorManager.SENSOR_DELAY_GAME);
            isShakeListenerRegistered = true;
        } else if (!enabled && isShakeListenerRegistered) {
            sensorManager.unregisterListener(this, accelerometerSensor);
            isShakeListenerRegistered = false;
        }
    }

    public void resetStepsToZero() {
        todaySteps = 0;
        if (lastHardwareSensorValue > 0) {
            initialHardwareSteps = lastHardwareSensorValue;
        } else {
            initialHardwareSteps = -1;
        }
        prefs.edit()
                .putInt(KEY_TODAY_STEPS, 0)
                .putInt(KEY_INITIAL_HARDWARE_STEPS, initialHardwareSteps)
                .apply();
        saveAndNotify();
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        checkDateRollover();

        // 1. Hardware Step Counter Sensor (akkusparend)
        if (event.sensor.getType() == Sensor.TYPE_STEP_COUNTER) {
            int totalStepsFromReboot = (int) event.values[0];
            lastHardwareSensorValue = totalStepsFromReboot;

            if (initialHardwareSteps == -1 || totalStepsFromReboot < initialHardwareSteps) {
                initialHardwareSteps = totalStepsFromReboot;
                prefs.edit().putInt(KEY_INITIAL_HARDWARE_STEPS, initialHardwareSteps).apply();
            }

            todaySteps = Math.max(0, totalStepsFromReboot - initialHardwareSteps);
            saveAndNotify();
        }
        // 2. Fallback: Step Detector
        else if (event.sensor.getType() == Sensor.TYPE_STEP_DETECTOR) {
            todaySteps++;
            saveAndNotify();
        }
        // 3. Schüttel-Erkennung für Sprachansage (nur wenn aktiviert)
        else if (event.sensor.getType() == Sensor.TYPE_ACCELEROMETER) {
            boolean shakeEnabled = prefs.getBoolean(KEY_SHAKE_ENABLED, true);
            if (shakeEnabled) {
                detectShake(event);
            }
        }
    }

    private void detectShake(SensorEvent event) {
        long now = System.currentTimeMillis();
        if (now - lastShakeTimestamp < 3000) return;

        float x = event.values[0];
        float y = event.values[1];
        float z = event.values[2];

        float deltaX = Math.abs(x - lastX);
        float deltaY = Math.abs(y - lastY);
        float deltaZ = Math.abs(z - lastZ);

        if ((deltaX > 16 && deltaY > 16) || (deltaX > 22 || deltaY > 22 || deltaZ > 22)) {
            lastShakeTimestamp = now;
            onShakeDetected();
        }

        lastX = x;
        lastY = y;
        lastZ = z;
    }

    private void onShakeDetected() {
        if (vibrator != null) {
            vibrator.vibrate(80);
        }
        announceStepsSpeech();
    }

    public void announceStepsSpeech() {
        if (ttsReady && tts != null) {
            String text = "Heute gelaufen: " + todaySteps + " Schritte.";
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "step_announcement");
        }
    }

    private void saveAndNotify() {
        prefs.edit().putInt(KEY_TODAY_STEPS, todaySteps).apply();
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
            ttsReady = (result != TextToSpeech.LANG_MISSING_DATA && result != TextToSpeech.LANG_NOT_SUPPORTED);
        }
    }

    @Override
    public void onDestroy() {
        if (sensorManager != null) {
            sensorManager.unregisterListener(this);
        }
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
