package de.lauri.schrittzaehler;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Log;
import androidx.core.content.ContextCompat;

public class BootReceiver extends BroadcastReceiver {

    private static final String TAG = "BootReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action) &&
            !"android.intent.action.QUICKBOOT_POWERON".equals(action)) {
            return;
        }

        // Dienst nur wiederherstellen, wenn die Schrittzählung vor dem Neustart aktiv war
        SharedPreferences prefs = context.getSharedPreferences(StepTrackingService.PREFS_NAME, Context.MODE_PRIVATE);
        boolean wasTrackingEnabled = prefs.getBoolean(StepTrackingService.KEY_TRACKING_ENABLED, false);
        if (!wasTrackingEnabled) {
            return;
        }

        // Auf Android 10+ (insbesondere Android 14+ health FGS) Berechtigung prüfen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            boolean hasActivityPerm = ContextCompat.checkSelfPermission(
                    context, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED;
            if (!hasActivityPerm) {
                Log.w(TAG, "Skipping boot restart: ACTIVITY_RECOGNITION not granted.");
                return;
            }
        }

        Intent serviceIntent = new Intent(context, StepTrackingService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent);
            } else {
                context.startService(serviceIntent);
            }
        } catch (SecurityException | IllegalStateException e) {
            Log.w(TAG, "Cannot start foreground service from boot receiver on this Android version", e);
        }
    }
}
