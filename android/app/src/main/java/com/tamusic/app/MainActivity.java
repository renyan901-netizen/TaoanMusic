package com.tamusic.app;

import android.Manifest;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.text.InputType;
import android.view.KeyEvent;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.EditText;
import android.widget.LinearLayout;

import org.json.JSONObject;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private volatile boolean tvModeEnabled = false;
    private volatile boolean tvInputFocused = false;
    private PowerManager.WakeLock tvScreenWakeLock = null;

    @SuppressWarnings("deprecation")
    private void applyTvKeepScreenOn(boolean enable) {
        runOnUiThread(() -> {
            try {
                Window window = getWindow();
                if (enable) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().setKeepScreenOn(true);
                    }
                    if (tvScreenWakeLock == null) {
                        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                        if (pm != null) {
                            tvScreenWakeLock = pm.newWakeLock(
                                PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ON_AFTER_RELEASE,
                                "TaoanMusic:TvKeepScreenOn"
                            );
                            tvScreenWakeLock.setReferenceCounted(false);
                        }
                    }
                    if (tvScreenWakeLock != null && !tvScreenWakeLock.isHeld()) {
                        tvScreenWakeLock.acquire();
                    }
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().setKeepScreenOn(false);
                    }
                    if (tvScreenWakeLock != null && tvScreenWakeLock.isHeld()) {
                        tvScreenWakeLock.release();
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private final class TvNativeBridge {
        @JavascriptInterface
        public void setTvMode(boolean enabled) {
            tvModeEnabled = enabled;
            applyTvKeepScreenOn(enabled);
        }

        @JavascriptInterface
        public void setInputFocused(boolean focused) {
            tvInputFocused = focused;
        }

        @JavascriptInterface
        public void setLandscape(final boolean landscape) {
            runOnUiThread(() -> {
                try {
                    // Pure immersive system-bar toggle only — NEVER call setRequestedOrientation(),
                    // which tears down & reallocates the Android WebView GPU swapchain and causes a black flash.
                    Window window = getWindow();
                    WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                    if (controller != null) {
                        if (landscape) {
                            controller.setSystemBarsBehavior(
                                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                            );
                            controller.hide(WindowInsetsCompat.Type.systemBars());
                        } else {
                            controller.show(WindowInsetsCompat.Type.systemBars());
                        }
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void promptSearch(final String initialText) {
            runOnUiThread(() -> {
                try {
                    tvInputFocused = true;
                    final EditText input = new EditText(MainActivity.this);
                    input.setInputType(InputType.TYPE_CLASS_TEXT);
                    input.setSingleLine(true);
                    input.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
                    input.setHint("输入歌名或歌手名");
                    if (initialText != null && !initialText.isEmpty()) {
                        input.setText(initialText);
                        input.setSelection(initialText.length());
                    }
                    LinearLayout wrapper = new LinearLayout(MainActivity.this);
                    wrapper.setOrientation(LinearLayout.VERTICAL);
                    int pad = (int) (20 * getResources().getDisplayMetrics().density);
                    wrapper.setPadding(pad, pad / 2, pad, pad / 2);
                    wrapper.addView(input);

                    final AlertDialog dialog = new AlertDialog.Builder(MainActivity.this)
                        .setTitle("搜索全网音乐")
                        .setView(wrapper)
                        .setPositiveButton("立即搜索", (d, which) -> {
                            String q = input.getText() != null ? input.getText().toString().trim() : "";
                            submitSearchToWeb(q);
                        })
                        .setNegativeButton("取消", (d, which) -> d.dismiss())
                        .create();

                    dialog.setOnDismissListener(d -> tvInputFocused = false);

                    input.setOnEditorActionListener((v, actionId, ev) -> {
                        if (actionId == EditorInfo.IME_ACTION_SEARCH
                            || actionId == EditorInfo.IME_ACTION_DONE
                            || (ev != null && ev.getKeyCode() == KeyEvent.KEYCODE_ENTER && ev.getAction() == KeyEvent.ACTION_DOWN)) {
                            String q = input.getText() != null ? input.getText().toString().trim() : "";
                            dialog.dismiss();
                            submitSearchToWeb(q);
                            return true;
                        }
                        return false;
                    });

                    if (dialog.getWindow() != null) {
                        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
                    }
                    dialog.show();
                    input.requestFocus();
                } catch (Exception ignored) {
                    tvInputFocused = false;
                }
            });
        }

        @JavascriptInterface
        public void showKeyboard() {
            promptSearch("");
        }

        @JavascriptInterface
        public void promptAccountLogin() {
            runOnUiThread(() -> {
                try {
                    tvInputFocused = true;
                    final EditText userInput = new EditText(MainActivity.this);
                    userInput.setInputType(InputType.TYPE_CLASS_TEXT);
                    userInput.setSingleLine(true);
                    userInput.setHint("输入 TaoanMusic 账号名");

                    final EditText passInput = new EditText(MainActivity.this);
                    passInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
                    passInput.setSingleLine(true);
                    passInput.setImeOptions(EditorInfo.IME_ACTION_DONE);
                    passInput.setHint("输入账号密码");

                    LinearLayout wrapper = new LinearLayout(MainActivity.this);
                    wrapper.setOrientation(LinearLayout.VERTICAL);
                    int pad = (int) (20 * getResources().getDisplayMetrics().density);
                    wrapper.setPadding(pad, pad / 2, pad, pad / 2);
                    wrapper.addView(userInput);
                    wrapper.addView(passInput);

                    final AlertDialog dialog = new AlertDialog.Builder(MainActivity.this)
                        .setTitle("登录 TaoanMusic 云端账号")
                        .setView(wrapper)
                        .setPositiveButton("登录并同步", (d, which) -> {
                            String u = userInput.getText() != null ? userInput.getText().toString().trim() : "";
                            String p = passInput.getText() != null ? passInput.getText().toString().trim() : "";
                            submitAccountLoginToWeb(u, p);
                        })
                        .setNegativeButton("取消", (d, which) -> d.dismiss())
                        .create();

                    dialog.setOnDismissListener(d -> tvInputFocused = false);

                    if (dialog.getWindow() != null) {
                        dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
                    }
                    dialog.show();
                    userInput.requestFocus();
                } catch (Exception ignored) {
                    tvInputFocused = false;
                }
            });
        }
    }

    private void submitAccountLoginToWeb(final String username, final String password) {
        if (username == null || username.isEmpty() || password == null || password.isEmpty()) return;
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    String qu = JSONObject.quote(username);
                    String qp = JSONObject.quote(password);
                    getBridge().getWebView().evaluateJavascript(
                        "window.__tvSubmitAccountLogin && window.__tvSubmitAccountLogin(" + qu + "," + qp + ");",
                        null
                    );
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void submitSearchToWeb(final String query) {
        if (query == null || query.isEmpty()) return;
        runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    String quoted = JSONObject.quote(query);
                    getBridge().getWebView().evaluateJavascript(
                        "window.__tvSubmitSearch && window.__tvSubmitSearch(" + quoted + ");",
                        null
                    );
                }
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(MediaNotificationPlugin.class);
        super.onCreate(savedInstanceState);

        PackageManager pm = getPackageManager();
        tvModeEnabled = pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
            || !pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN);

        Window window = getWindow();
        if (tvModeEnabled) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        WindowCompat.setDecorFitsSystemWindows(window, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setBackgroundDrawable(new ColorDrawable(Color.parseColor("#0C1220")));
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }

        // Allow WebSocket-driven remote playback (Listen Together) to autoplay without a local tap gesture
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView wv = getBridge().getWebView();
            wv.setBackgroundColor(Color.parseColor("#0C1220"));
            wv.getSettings().setMediaPlaybackRequiresUserGesture(false);
            wv.addJavascriptInterface(new TvNativeBridge(), "__tvNativeBridge");
        }

        // Request POST_NOTIFICATIONS on Android 13+ so the system media notification bar player is visible
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    1002
                );
            }
        }

        startAudioServiceSafely();
        if (tvModeEnabled) {
            applyTvKeepScreenOn(true);
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        startAudioServiceSafely();
        if (tvModeEnabled) {
            applyTvKeepScreenOn(true);
        }
        // Force a clean full-surface repaint on foreground return to eliminate stale Android WebView GPU tiles
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().invalidate();
                }
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    public void onPause() {
        if (tvScreenWakeLock != null && tvScreenWakeLock.isHeld()) {
            try {
                tvScreenWakeLock.release();
            } catch (Exception ignored) {
            }
        }
        super.onPause();
    }

    private void startAudioServiceSafely() {
        try {
            Intent serviceIntent = new Intent(this, AudioForegroundService.class);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent);
            } else {
                startService(serviceIntent);
            }
        } catch (Exception ignored) {
            // Foreground service may require notification permission on Android 13+
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (tvModeEnabled && !tvInputFocused && event != null) {
            String jsKey = null;
            switch (event.getKeyCode()) {
                case KeyEvent.KEYCODE_DPAD_UP:
                    jsKey = "ArrowUp";
                    break;
                case KeyEvent.KEYCODE_DPAD_DOWN:
                    jsKey = "ArrowDown";
                    break;
                case KeyEvent.KEYCODE_DPAD_LEFT:
                    jsKey = "ArrowLeft";
                    break;
                case KeyEvent.KEYCODE_DPAD_RIGHT:
                    jsKey = "ArrowRight";
                    break;
                case KeyEvent.KEYCODE_DPAD_CENTER:
                case KeyEvent.KEYCODE_ENTER:
                case KeyEvent.KEYCODE_NUMPAD_ENTER:
                    jsKey = "Enter";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    jsKey = "MediaPlayPause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_NEXT:
                    jsKey = "MediaNext";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                    jsKey = "MediaPrev";
                    break;
                default:
                    break;
            }
            if (jsKey != null) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    final String keyToSend = jsKey;
                    if (getBridge() != null && getBridge().getWebView() != null) {
                        getBridge().getWebView().evaluateJavascript(
                            "window.__tvHandleKey && window.__tvHandleKey('" + keyToSend + "');",
                            null
                        );
                    }
                }
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onDestroy() {
        try {
            stopService(new Intent(this, AudioForegroundService.class));
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
