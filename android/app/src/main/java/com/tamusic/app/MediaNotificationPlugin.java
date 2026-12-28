package com.tamusic.app;

import android.content.Context;
import android.content.Intent;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MediaNotification")
public class MediaNotificationPlugin extends Plugin {
    private static volatile MediaNotificationPlugin instance;

    @Override
    public void load() {
        super.load();
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) {
            instance = null;
        }
        super.handleOnDestroy();
    }

    public static void dispatchAction(String action, double positionSec) {
        MediaNotificationPlugin plugin = instance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        if (positionSec >= 0) {
            data.put("position", positionSec);
        }
        plugin.notifyListeners("mediaAction", data);
    }

    @PluginMethod
    public void update(PluginCall call) {
        Context ctx = getContext();
        if (ctx == null) {
            call.resolve();
            return;
        }
        try {
            Intent intent = new Intent(ctx, AudioForegroundService.class);
            intent.setAction(AudioForegroundService.ACTION_UPDATE);
            intent.putExtra("title", call.getString("title", "TananMusic"));
            intent.putExtra("artist", call.getString("artist", ""));
            intent.putExtra("album", call.getString("album", ""));
            intent.putExtra("coverUrl", call.getString("coverUrl", ""));
            intent.putExtra("isPlaying", Boolean.TRUE.equals(call.getBoolean("isPlaying", false)));
            Double pos = call.getDouble("position", 0.0);
            Double dur = call.getDouble("duration", 0.0);
            intent.putExtra("positionMs", (long) ((pos != null ? pos : 0.0) * 1000.0));
            intent.putExtra("durationMs", (long) ((dur != null ? dur : 0.0) * 1000.0));

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Exception ignored) {
            // Non-fatal if background start restricted
        }
        call.resolve();
    }
}
