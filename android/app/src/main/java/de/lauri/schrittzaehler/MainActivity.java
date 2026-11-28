package de.lauri.schrittzaehler;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int PERMISSION_REQUEST_CODE = 2001;
    private boolean isServiceRunningState = false;

    private final BroadcastReceiver stepUpdateReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent != null && StepTrackingService.ACTION_STEP_UPDATE.equals(intent.getAction())) {
                int steps = intent.getIntExtra(StepTrackingService.EXTRA_STEPS, 0);
                WebView webView = getBridge().getWebView();
                if (webView != null) {
                    webView.post(() -> webView.evaluateJavascript(
                            "if (window.onNativeStepUpdate) window.onNativeStepUpdate(" + steps + ");", null));
                }
            }
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // JavaScript-Brücke für TalkBack & Sensoren anhängen
        WebView webView = this.bridge.getWebView();
        if (webView != null) {
            webView.addJavascriptInterface(new AndroidBridge(this, webView), "AndroidBridge");
        }

        // Berechtigungen prüfen, aber Dienst NICHT automatisch starten (beim Start abgeschaltet!)
        checkAndRequestPermissions();

        // BroadcastReceiver für Live-Schritt-Aktualisierungen registrieren
        IntentFilter filter = new IntentFilter(StepTrackingService.ACTION_STEP_UPDATE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stepUpdateReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(stepUpdateReceiver, filter);
        }
    }

    private void checkAndRequestPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            boolean activityRecGranted = ContextCompat.checkSelfPermission(
                    this, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;

            boolean notificationGranted = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                notificationGranted = ContextCompat.checkSelfPermission(
                        this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
            }

            if (!activityRecGranted || !notificationGranted) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    ActivityCompat.requestPermissions(this,
                            new String[]{
                                    Manifest.permission.ACTIVITY_RECOGNITION,
                                    Manifest.permission.POST_NOTIFICATIONS
                            },
                            PERMISSION_REQUEST_CODE);
                } else {
                    ActivityCompat.requestPermissions(this,
                            new String[]{Manifest.permission.ACTIVITY_RECOGNITION},
                            PERMISSION_REQUEST_CODE);
                }
            }
        }
    }

    public void startStepService() {
        Intent serviceIntent = new Intent(this, StepTrackingService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent);
        } else {
            startService(serviceIntent);
        }
        isServiceRunningState = true;
    }

    public void stopStepService() {
        Intent serviceIntent = new Intent(this, StepTrackingService.class);
        stopService(serviceIntent);
        isServiceRunningState = false;
    }

    public void resetStepCount() {
        Intent serviceIntent = new Intent(this, StepTrackingService.class);
        serviceIntent.setAction(StepTrackingService.ACTION_RESET_STEPS);
        startService(serviceIntent);
    }

    public boolean isServiceRunning() {
        return isServiceRunningState;
    }

    @Override
    public void onDestroy() {
        try {
            unregisterReceiver(stepUpdateReceiver);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
