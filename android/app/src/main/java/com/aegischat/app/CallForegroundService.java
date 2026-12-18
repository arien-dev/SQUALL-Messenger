package com.aegischat.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

/**
 * Hält einen laufenden Anruf im Hintergrund am Leben und zeigt eine ständige,
 * leise Benachrichtigung mit Rücksprung in die App.
 */
public class CallForegroundService extends Service {

    public static final String CHANNEL_ID = "aegis_call_service";
    public static final String EXTRA_CALL_TYPE = "callType";
    public static final String EXTRA_PEER = "peerName";
    private static final int NOTIFICATION_ID = 4201;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String callType = intent != null ? intent.getStringExtra(EXTRA_CALL_TYPE) : "audio";
        String peerName = intent != null ? intent.getStringExtra(EXTRA_PEER) : "";
        boolean isVideo = "video".equals(callType);
        createChannel();
        Notification notification = buildNotification(peerName, isVideo);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                int types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                if (isVideo) {
                    types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
                }
                try {
                    startForeground(NOTIFICATION_ID, notification, types);
                } catch (SecurityException ex) {
                    // Ohne Kamera-Berechtigung den Anruf nur als Mikrofon-Dienst fortführen.
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
                }
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ex) {
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private void createChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Laufende Anrufe",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Zeigt einen laufenden Anruf an, während die App im Hintergrund ist.");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(channel);
    }

    private Notification buildNotification(String peerName, boolean isVideo) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        String title = isVideo ? "Videoanruf läuft" : "Anruf läuft";
        String text = (peerName != null && !peerName.trim().isEmpty())
            ? "Verbunden mit " + peerName.trim()
            : "AegisChat";
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_aegis)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(contentIntent)
            .build();
    }

    @Override
    public void onDestroy() {
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
