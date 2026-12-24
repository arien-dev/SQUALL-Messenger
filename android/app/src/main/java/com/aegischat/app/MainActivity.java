package com.aegischat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.ApplicationInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    public static final String CHANNEL_MESSAGES = "aegis_messages";
    public static final String CHANNEL_CALLS = "aegis_calls";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AegisNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        createNotificationChannels();
        hardenWebView();
    }

    private void hardenWebView() {
        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setGeolocationEnabled(false);
        if (!debuggable) settings.setJavaScriptCanOpenWindowsAutomatically(false);
    }

    private void createNotificationChannels() {
        NotificationManager notificationManager = getSystemService(NotificationManager.class);
        if (notificationManager == null) return;

        NotificationChannel messages = new NotificationChannel(
            CHANNEL_MESSAGES,
            "Nachrichten",
            NotificationManager.IMPORTANCE_DEFAULT
        );
        messages.setDescription("Neue verschlüsselte Nachrichten");
        messages.enableVibration(true);
        messages.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notificationManager.createNotificationChannel(messages);

        NotificationChannel calls = new NotificationChannel(
            CHANNEL_CALLS,
            "Anrufe",
            NotificationManager.IMPORTANCE_HIGH
        );
        calls.setDescription("Eingehende Anrufe");
        calls.enableVibration(true);
        calls.setVibrationPattern(new long[] { 0, 500, 300, 500, 300, 500 });
        calls.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        calls.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notificationManager.createNotificationChannel(calls);
    }
}
