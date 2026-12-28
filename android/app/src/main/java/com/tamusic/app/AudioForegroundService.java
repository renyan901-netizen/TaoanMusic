package com.tamusic.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

import androidx.annotation.Nullable;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class AudioForegroundService extends Service {
    public static final String CHANNEL_ID = "tamusic_media_channel";
    public static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_UPDATE = "com.tamusic.app.MEDIA_UPDATE";
    public static final String ACTION_PREV = "com.tamusic.app.MEDIA_PREV";
    public static final String ACTION_TOGGLE = "com.tamusic.app.MEDIA_TOGGLE";
    public static final String ACTION_NEXT = "com.tamusic.app.MEDIA_NEXT";

    private MediaSession mediaSession;
    private AudioManager audioManager;
    private volatile boolean wasInCallOrSco = false;
    private Object audioModeListenerObj = null;
    private final ExecutorService artworkExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile boolean destroyed = false;
    private boolean noisyReceiverRegistered = false;
    private final Runnable callRouteRestoredRunnable = () -> {
        if (!destroyed) {
            MediaNotificationPlugin.dispatchAction("call_route_restored", -1);
        }
    };
    private final BroadcastReceiver becomingNoisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String act = intent.getAction();
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(act)) {
                MediaNotificationPlugin.dispatchAction("noisy_pause", -1);
            } else if (AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED.equals(act)) {
                int state = intent.getIntExtra(
                    AudioManager.EXTRA_SCO_AUDIO_STATE,
                    AudioManager.SCO_AUDIO_STATE_DISCONNECTED
                );
                if (state == AudioManager.SCO_AUDIO_STATE_CONNECTED) {
                    wasInCallOrSco = true;
                    mainHandler.removeCallbacks(callRouteRestoredRunnable);
                    MediaNotificationPlugin.dispatchAction("call_route_started", -1);
                } else if (state == AudioManager.SCO_AUDIO_STATE_DISCONNECTED && wasInCallOrSco) {
                    wasInCallOrSco = false;
                    mainHandler.removeCallbacks(callRouteRestoredRunnable);
                    mainHandler.postDelayed(callRouteRestoredRunnable, 550);
                }
            }
        }
    };

    private String curTitle = "TananMusic";
    private String curArtist = "点击返回音乐播放器";
    private String curAlbum = "";
    private volatile String curCoverUrl = "";
    private volatile Bitmap curCoverBitmap = null;
    private boolean curPlaying = false;
    private long curPositionMs = 0L;
    private long curDurationMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        createNotificationChannel();
        initMediaSession();
        registerBecomingNoisyReceiver();
        registerPassiveCallModeObserver();
    }

    /**
     * Passively observes Android call/VoIP audio mode transitions (Android 12+)
     * WITHOUT ever calling requestAudioFocus() — keeping Chromium WebView's own AudioFocus untouched!
     */
    private void registerPassiveCallModeObserver() {
        if (audioManager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        try {
            AudioManager.OnModeChangedListener listener = mode -> {
                if (destroyed) return;
                if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION) {
                    wasInCallOrSco = true;
                    mainHandler.removeCallbacks(callRouteRestoredRunnable);
                    MediaNotificationPlugin.dispatchAction("call_route_started", -1);
                } else if (mode == AudioManager.MODE_NORMAL && wasInCallOrSco) {
                    wasInCallOrSco = false;
                    mainHandler.removeCallbacks(callRouteRestoredRunnable);
                    mainHandler.postDelayed(callRouteRestoredRunnable, 550);
                }
            };
            audioModeListenerObj = listener;
            audioManager.addOnModeChangedListener(getMainExecutor(), listener);
        } catch (Throwable ignored) {
            // Non-fatal
        }
    }

    private void unregisterPassiveCallModeObserver() {
        if (audioManager == null || audioModeListenerObj == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return;
        try {
            audioManager.removeOnModeChangedListener((AudioManager.OnModeChangedListener) audioModeListenerObj);
        } catch (Throwable ignored) {
        }
        audioModeListenerObj = null;
    }

    private void registerBecomingNoisyReceiver() {
        if (noisyReceiverRegistered) return;
        try {
            IntentFilter filter = new IntentFilter();
            filter.addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            filter.addAction(AudioManager.ACTION_SCO_AUDIO_STATE_UPDATED);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(becomingNoisyReceiver, filter, Context.RECEIVER_EXPORTED);
            } else {
                registerReceiver(becomingNoisyReceiver, filter);
            }
            noisyReceiverRegistered = true;
        } catch (Exception ignored) {
            // Non-fatal
        }
    }

    private void initMediaSession() {
        mediaSession = new MediaSession(this, "TananMusicMediaSession");
        mediaSession.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                MediaNotificationPlugin.dispatchAction("play", -1);
            }

            @Override
            public void onPause() {
                MediaNotificationPlugin.dispatchAction("pause", -1);
            }

            @Override
            public void onSkipToNext() {
                MediaNotificationPlugin.dispatchAction("next", -1);
            }

            @Override
            public void onSkipToPrevious() {
                MediaNotificationPlugin.dispatchAction("prev", -1);
            }

            @Override
            public void onSeekTo(long pos) {
                MediaNotificationPlugin.dispatchAction("seek", pos / 1000.0);
            }
        });
        mediaSession.setActive(true);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;

        if (ACTION_PREV.equals(action)) {
            MediaNotificationPlugin.dispatchAction("prev", -1);
            return START_STICKY;
        }
        if (ACTION_TOGGLE.equals(action)) {
            MediaNotificationPlugin.dispatchAction("toggle", -1);
            return START_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            MediaNotificationPlugin.dispatchAction("next", -1);
            return START_STICKY;
        }

        if (ACTION_UPDATE.equals(action) && intent != null) {
            String title = intent.getStringExtra("title");
            String artist = intent.getStringExtra("artist");
            String album = intent.getStringExtra("album");
            String coverUrl = intent.getStringExtra("coverUrl");
            if (title != null && !title.isEmpty()) curTitle = title;
            if (artist != null) curArtist = artist;
            if (album != null) curAlbum = album;
            curPlaying = intent.getBooleanExtra("isPlaying", curPlaying);
            curPositionMs = Math.max(0L, intent.getLongExtra("positionMs", curPositionMs));
            curDurationMs = Math.max(0L, intent.getLongExtra("durationMs", curDurationMs));

            String normalizedCover = coverUrl != null ? coverUrl.trim() : "";
            if (!normalizedCover.equals(curCoverUrl)) {
                curCoverUrl = normalizedCover;
                if (normalizedCover.startsWith("http://") || normalizedCover.startsWith("https://")) {
                    fetchCoverAsync(normalizedCover);
                } else {
                    curCoverBitmap = null;
                }
            }
        }

        updateSessionAndNotification();
        return START_STICKY;
    }

    private void fetchCoverAsync(final String urlStr) {
        artworkExecutor.execute(() -> {
            if (destroyed) return;
            Bitmap loaded = null;
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(8000);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14)");
                if (urlStr.contains("gtimg.cn")) {
                    conn.setRequestProperty("Referer", "https://y.qq.com/");
                } else if (urlStr.contains("126.net")) {
                    conn.setRequestProperty("Referer", "https://music.163.com/");
                }
                if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                    byte[] imgBytes = null;
                    try (InputStream is = conn.getInputStream()) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        int total = 0;
                        final int MAX_COVER_BYTES = 4 * 1024 * 1024; // 4MB hard cap to prevent OOM
                        while ((n = is.read(buf)) != -1) {
                            total += n;
                            if (total > MAX_COVER_BYTES) {
                                baos = null;
                                break;
                            }
                            baos.write(buf, 0, n);
                        }
                        if (baos != null) imgBytes = baos.toByteArray();
                    }
                    if (imgBytes != null && imgBytes.length > 0) {
                        BitmapFactory.Options bounds = new BitmapFactory.Options();
                        bounds.inJustDecodeBounds = true;
                        BitmapFactory.decodeByteArray(imgBytes, 0, imgBytes.length, bounds);
                        int sample = 1;
                        int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                        while (maxDim / sample > 512) {
                            sample *= 2;
                        }
                        BitmapFactory.Options opts = new BitmapFactory.Options();
                        opts.inSampleSize = sample;
                        opts.inPreferredConfig = Bitmap.Config.RGB_565;
                        Bitmap raw = BitmapFactory.decodeByteArray(imgBytes, 0, imgBytes.length, opts);
                        if (raw != null) {
                            loaded = Bitmap.createScaledBitmap(raw, 256, 256, true);
                            if (loaded != raw) raw.recycle();
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Catches both Exception and OutOfMemoryError so giant/corrupt covers NEVER crash the app
                loaded = null;
            } finally {
                if (conn != null) conn.disconnect();
            }

            final Bitmap finalCover = loaded;
            if (!destroyed && urlStr.equals(curCoverUrl) && finalCover != null) {
                mainHandler.post(() -> {
                    if (!destroyed && urlStr.equals(curCoverUrl)) {
                        curCoverBitmap = finalCover;
                        updateSessionAndNotification();
                    }
                });
            }
        });
    }

    private void updateSessionAndNotification() {
        if (destroyed) return;
        try {
            if (mediaSession != null) {
                MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, curTitle)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, curArtist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, curAlbum);
                if (curDurationMs > 0) {
                    metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, curDurationMs);
                }
                Bitmap cover = curCoverBitmap;
                if (cover != null && !cover.isRecycled()) {
                    metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover);
                }
                mediaSession.setMetadata(metaBuilder.build());

                long actions =
                    PlaybackState.ACTION_PLAY |
                    PlaybackState.ACTION_PAUSE |
                    PlaybackState.ACTION_PLAY_PAUSE |
                    PlaybackState.ACTION_SKIP_TO_PREVIOUS |
                    PlaybackState.ACTION_SKIP_TO_NEXT |
                    PlaybackState.ACTION_SEEK_TO;
                PlaybackState state = new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(
                        curPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        curPositionMs,
                        curPlaying ? 1.0f : 0.0f
                    )
                    .build();
                mediaSession.setPlaybackState(state);
            }
        } catch (Throwable ignored) {
            // Guard against concurrent MediaSession teardown / binder errors
        }

        try {
            Notification notification = buildMediaNotification();
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
                } else {
                    startForeground(NOTIFICATION_ID, notification);
                }
            } catch (Throwable ignored) {
                try {
                    NotificationManager nm = getSystemService(NotificationManager.class);
                    if (nm != null) nm.notify(NOTIFICATION_ID, notification);
                } catch (Throwable ignored2) {
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private PendingIntent makeServiceActionIntent(String action, int requestCode) {
        Intent i = new Intent(this, AudioForegroundService.class);
        i.setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            i,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    private Notification buildMediaNotification() {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification.Action prevAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_previous,
            "上一首",
            makeServiceActionIntent(ACTION_PREV, 101)
        ).build();

        Notification.Action playPauseAction = new Notification.Action.Builder(
            curPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            curPlaying ? "暂停" : "播放",
            makeServiceActionIntent(ACTION_TOGGLE, 102)
        ).build();

        Notification.Action nextAction = new Notification.Action.Builder(
            android.R.drawable.ic_media_next,
            "下一首",
            makeServiceActionIntent(ACTION_NEXT, 103)
        ).build();

        Notification.MediaStyle style = new Notification.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2);
        if (mediaSession != null) {
            style.setMediaSession(mediaSession.getSessionToken());
        }

        builder
            .setContentTitle(curTitle)
            .setContentText(curArtist)
            .setSubText(curAlbum != null && !curAlbum.isEmpty() ? curAlbum : null)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentIntent(contentIntent)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(curPlaying)
            .setOnlyAlertOnce(true)
            .addAction(prevAction)
            .addAction(playPauseAction)
            .addAction(nextAction)
            .setStyle(style);

        if (curCoverBitmap != null) {
            builder.setLargeIcon(curCoverBitmap);
        }

        return builder.build();
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        mainHandler.removeCallbacksAndMessages(null);
        unregisterPassiveCallModeObserver();
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(becomingNoisyReceiver);
            } catch (Exception ignored) {
            }
            noisyReceiverRegistered = false;
        }
        try {
            if (mediaSession != null) {
                mediaSession.setActive(false);
                mediaSession.release();
                mediaSession = null;
            }
        } catch (Exception ignored) {
        }
        artworkExecutor.shutdownNow();
        stopForeground(true);
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "音乐播放控制",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("在通知栏与锁屏显示当前播放歌曲与控制按钮");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }
}
