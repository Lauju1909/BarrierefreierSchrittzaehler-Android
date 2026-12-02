package de.lauri.schrittzaehler;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "MainActivity";
    private static final int PERMISSION_REQUEST_CODE = 2001;

    private AndroidBridge androidBridge;
    private boolean pendingStartTracking = false;

    private final BroadcastReceiver stepUpdateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null || intent.getAction() == null) return;
            WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
            if (webView == null) return;

            if (StepTrackingService.ACTION_STEP_UPDATE.equals(intent.getAction())) {
                int steps = intent.getIntExtra(StepTrackingService.EXTRA_STEPS, 0);
                webView.post(() -> webView.evaluateJavascript(
                        "if (window.onNativeStepUpdate) window.onNativeStepUpdate(" + steps + ");", null));
            } else if (StepTrackingService.ACTION_SHAKE_DETECTED.equals(intent.getAction())) {
                webView.post(() -> webView.evaluateJavascript(
                        "if (window.onNativeShakeDetected) window.onNativeShakeDetected();", null));
            }
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // JavaScript-Brücke für TalkBack & Sensoren anhängen
        WebView webView = (this.bridge != null) ? this.bridge.getWebView() : null;
        if (webView != null) {
            androidBridge = new AndroidBridge(this, webView);
            webView.addJavascriptInterface(androidBridge, "AndroidBridge");
        }

        // Berechtigungen prüfen, aber Dienst NICHT automatisch starten (beim Start abgeschaltet!)
        checkAndRequestPermissions();

        // BroadcastReceiver für Live-Schritt- & Schüttel-Aktualisierungen registrieren
        IntentFilter filter = new IntentFilter();
        filter.addAction(StepTrackingService.ACTION_STEP_UPDATE);
        filter.addAction(StepTrackingService.ACTION_SHAKE_DETECTED);
        ContextCompat.registerReceiver(this, stepUpdateReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    public void onResume() {
        super.onResume();
        StepTrackingService.isActivityInForeground = true;
        WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "if (window.onNativeResume) window.onNativeResume();", null));
        }
    }

    @Override
    public void onPause() {
        StepTrackingService.isActivityInForeground = false;
        if (androidBridge != null) {
            androidBridge.stopSpeaking();
        }
        WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.post(() -> webView.evaluateJavascript(
                    "if (window.onNativePause) window.onNativePause();", null));
        }
        super.onPause();
    }

    private boolean hasActivityRecognitionPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
                this, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
    }

    private void checkAndRequestPermissions() {
        List<String> missing = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && !hasActivityRecognitionPermission()) {
            missing.add(Manifest.permission.ACTIVITY_RECOGNITION);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean notificationGranted = ContextCompat.checkSelfPermission(
                    this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            if (!notificationGranted) {
                missing.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (!missing.isEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toArray(new String[0]), PERMISSION_REQUEST_CODE);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == PERMISSION_REQUEST_CODE && pendingStartTracking) {
            pendingStartTracking = false;
            if (hasActivityRecognitionPermission()) {
                startStepServiceInternal();
            } else {
                WebView webView = (getBridge() != null) ? getBridge().getWebView() : null;
                if (webView != null) {
                    webView.post(() -> webView.evaluateJavascript(
                            "if (window.onNativePermissionDenied) window.onNativePermissionDenied();", null));
                }
            }
        }
    }

    public void startStepService() {
        if (!hasActivityRecognitionPermission()) {
            pendingStartTracking = true;
            checkAndRequestPermissions();
            return;
        }
        startStepServiceInternal();
    }

    private void startStepServiceInternal() {
        SharedPreferences prefs = getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(StepTrackingService.KEY_TRACKING_ENABLED, true).apply();

        Intent serviceIntent = new Intent(this, StepTrackingService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to start StepTrackingService", e);
        }
    }

    public void stopStepService() {
        SharedPreferences prefs = getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(StepTrackingService.KEY_TRACKING_ENABLED, false).apply();

        Intent serviceIntent = new Intent(this, StepTrackingService.class);
        stopService(serviceIntent);
    }

    public void resetStepCount() {
        if (StepTrackingService.isRunning) {
            Intent serviceIntent = new Intent(this, StepTrackingService.class);
            serviceIntent.setAction(StepTrackingService.ACTION_RESET_STEPS);
            startService(serviceIntent);
        } else {
            // Dienst ist aus -> direkt in SharedPreferences zurücksetzen ohne Dienst zu starten
            SharedPreferences prefs = getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                    .putString(StepTrackingService.KEY_TODAY_DATE, StepTrackingService.getTodayDateString())
                    .putInt(StepTrackingService.KEY_TODAY_STEPS, 0)
                    .apply();
        }
    }

    public boolean isServiceRunning() {
        return StepTrackingService.isRunning;
    }

    @Override
    public void onDestroy() {
        StepTrackingService.isActivityInForeground = false;
        try {
            unregisterReceiver(stepUpdateReceiver);
        } catch (Exception ignored) {}
        if (androidBridge != null) {
            androidBridge.destroy();
            androidBridge = null;
        }
        super.onDestroy();
    }
}
