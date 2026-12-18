package com.aegischat.app;

import android.content.Intent;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AegisNative")
public class AegisNativePlugin extends Plugin {

    /**
     * Liefert Infos über die native Umgebung. pushAvailable ist nur dann true,
     * wenn das google-services-Gradle-Plugin eine google_app_id erzeugt hat
     * (also google-services.json vorhanden ist). So vermeiden wir Aufrufe an
     * FirebaseMessaging, die ohne Firebase-Konfiguration die App abstürzen lassen.
     */
    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject ret = new JSObject();
        int resId = getContext()
            .getResources()
            .getIdentifier("google_app_id", "string", getContext().getPackageName());
        ret.put("pushAvailable", resId != 0);
        ret.put("platform", "android");
        call.resolve(ret);
    }

    @PluginMethod
    public void startCallService(PluginCall call) {
        String callType = call.getString("callType", "audio");
        String peerName = call.getString("peerName", "");
        try {
            Intent intent = new Intent(getContext(), CallForegroundService.class);
            intent.putExtra(CallForegroundService.EXTRA_CALL_TYPE, callType != null ? callType : "audio");
            intent.putExtra(CallForegroundService.EXTRA_PEER, peerName != null ? peerName : "");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(intent);
            } else {
                getContext().startService(intent);
            }
            call.resolve();
        } catch (Exception ex) {
            call.reject("Anrufdienst konnte nicht gestartet werden: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void stopCallService(PluginCall call) {
        try {
            getContext().stopService(new Intent(getContext(), CallForegroundService.class));
            call.resolve();
        } catch (Exception ex) {
            call.reject("Anrufdienst konnte nicht beendet werden: " + ex.getMessage());
        }
    }
}
