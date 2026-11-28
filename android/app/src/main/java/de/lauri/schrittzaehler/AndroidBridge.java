package de.lauri.schrittzaehler;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import java.util.Locale;

public class AndroidBridge {

    private final MainActivity activity;
    private final WebView webView;
    private TextToSpeech tts;
    private boolean ttsReady = false;

    public AndroidBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;

        tts = new TextToSpeech(activity, status -> {
            if (status == TextToSpeech.SUCCESS && tts != null) {
                int res = tts.setLanguage(Locale.GERMAN);
                ttsReady = (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED);
            }
        });
    }

    @JavascriptInterface
    public void startNativeTracking() {
        activity.runOnUiThread(() -> activity.startStepService());
    }

    @JavascriptInterface
    public void stopNativeTracking() {
        activity.runOnUiThread(() -> activity.stopStepService());
    }

    @JavascriptInterface
    public void resetTodaySteps() {
        activity.runOnUiThread(() -> activity.resetStepCount());
    }

    @JavascriptInterface
    public void setShakeEnabled(boolean enabled) {
        activity.runOnUiThread(() -> {
            SharedPreferences prefs = activity.getSharedPreferences("StepCounterPrefs", Context.MODE_PRIVATE);
            prefs.edit().putBoolean(StepTrackingService.KEY_SHAKE_ENABLED, enabled).apply();
            Intent intent = new Intent(activity, StepTrackingService.class);
            intent.setAction(StepTrackingService.ACTION_SET_SHAKE);
            intent.putExtra(StepTrackingService.EXTRA_SHAKE_ENABLED, enabled);
            activity.startService(intent);
        });
    }

    @JavascriptInterface
    public boolean isShakeEnabled() {
        SharedPreferences prefs = activity.getSharedPreferences("StepCounterPrefs", Context.MODE_PRIVATE);
        return prefs.getBoolean(StepTrackingService.KEY_SHAKE_ENABLED, true);
    }

    @JavascriptInterface
    public boolean isTrackingServiceRunning() {
        return activity.isServiceRunning();
    }

    @JavascriptInterface
    public int getTodaySteps() {
        SharedPreferences prefs = activity.getSharedPreferences("StepCounterPrefs", Context.MODE_PRIVATE);
        return prefs.getInt("today_steps", 0);
    }

    @JavascriptInterface
    public void speakText(String text) {
        activity.runOnUiThread(() -> {
            if (ttsReady && tts != null && text != null) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "bridge_speech");
            }
        });
    }

    @JavascriptInterface
    public void vibrate(int durationMs) {
        Vibrator v = (Vibrator) activity.getSystemService(Context.VIBRATOR_SERVICE);
        if (v != null) {
            v.vibrate(Math.min(durationMs, 2000));
        }
    }

    @JavascriptInterface
    public boolean isNativeAndroid() {
        return true;
    }
}
