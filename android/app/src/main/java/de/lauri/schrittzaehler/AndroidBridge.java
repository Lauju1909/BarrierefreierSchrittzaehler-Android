package de.lauri.schrittzaehler;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.Locale;

public class AndroidBridge {

    private final MainActivity activity;
    private final WebView webView;
    private TextToSpeech tts;
    private boolean ttsReady = false;
    private String pendingSpeech = null;

    public AndroidBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;

        tts = new TextToSpeech(activity.getApplicationContext(), status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int res = tts.setLanguage(Locale.GERMAN);
                if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
                    res = tts.setLanguage(Locale.getDefault());
                }
                ttsReady = (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED);
                if (ttsReady && pendingSpeech != null) {
                    String toSpeak = pendingSpeech;
                    pendingSpeech = null;
                    if (StepTrackingService.isActivityInForeground) {
                        tts.speak(toSpeak, TextToSpeech.QUEUE_FLUSH, null, "bridge_speech");
                    }
                }
            }
        });
    }

    public void stopSpeaking() {
        pendingSpeech = null;
        if (tts != null) {
            tts.stop();
        }
    }

    public void destroy() {
        pendingSpeech = null;
        ttsReady = false;
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
    }

    @JavascriptInterface
    public void startNativeTracking() {
        activity.runOnUiThread(activity::startStepService);
    }

    @JavascriptInterface
    public void stopNativeTracking() {
        activity.runOnUiThread(activity::stopStepService);
    }

    @JavascriptInterface
    public void resetTodaySteps() {
        activity.runOnUiThread(activity::resetStepCount);
    }

    @JavascriptInterface
    public void setShakeEnabled(boolean enabled) {
        activity.runOnUiThread(() -> {
            SharedPreferences prefs = activity.getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putBoolean(StepTrackingService.KEY_SHAKE_ENABLED, enabled).apply();
            if (StepTrackingService.isRunning) {
                Intent intent = new Intent(activity, StepTrackingService.class);
                intent.setAction(StepTrackingService.ACTION_SET_SHAKE);
                intent.putExtra(StepTrackingService.EXTRA_SHAKE_ENABLED, enabled);
                activity.startService(intent);
            }
        });
    }

    @JavascriptInterface
    public boolean isShakeEnabled() {
        SharedPreferences prefs = activity.getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        return prefs.getBoolean(StepTrackingService.KEY_SHAKE_ENABLED, true);
    }

    @JavascriptInterface
    public boolean isTrackingServiceRunning() {
        return activity.isServiceRunning();
    }

    @JavascriptInterface
    public int getTodaySteps() {
        SharedPreferences prefs = activity.getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        String savedDate = prefs.getString(StepTrackingService.KEY_TODAY_DATE, "");
        if (!StepTrackingService.getTodayDateString().equals(savedDate)) {
            return 0;
        }
        return prefs.getInt(StepTrackingService.KEY_TODAY_STEPS, 0);
    }

    @JavascriptInterface
    public void syncSettings(boolean shakeEnabled, boolean vibrationEnabled) {
        SharedPreferences prefs = activity.getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putBoolean(StepTrackingService.KEY_SHAKE_ENABLED, shakeEnabled)
                .putBoolean(StepTrackingService.KEY_VIBRATION_ENABLED, vibrationEnabled)
                .apply();
    }

    @JavascriptInterface
    public void speakText(String text) {
        if (text == null || text.isEmpty()) return;
        if (!StepTrackingService.isActivityInForeground) return;
        activity.runOnUiThread(() -> {
            if (!StepTrackingService.isActivityInForeground) {
                pendingSpeech = null;
                return;
            }
            if (ttsReady && tts != null) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "bridge_speech");
            } else {
                pendingSpeech = text;
            }
        });
    }

    @JavascriptInterface
    public void vibrate(int durationMs) {
        StepTrackingService.vibrateOneShot(activity, durationMs);
    }

    @JavascriptInterface
    public boolean isNativeAndroid() {
        return true;
    }
}
