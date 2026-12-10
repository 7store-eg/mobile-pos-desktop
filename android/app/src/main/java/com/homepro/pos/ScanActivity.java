package com.homepro.pos;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Bundle;
import android.os.SystemClock;
import android.os.Vibrator;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.zxing.BarcodeFormat;
import com.journeyapps.barcodescanner.BarcodeCallback;
import com.journeyapps.barcodescanner.BarcodeResult;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;
import com.journeyapps.barcodescanner.DefaultDecoderFactory;

import java.util.Arrays;

/** Native camera scanner (ZXing, no Google services). Continuous mode streams every code to the web app. */
public class ScanActivity extends Activity {
    DecoratedBarcodeView bv; boolean continuous, torch; String last = ""; long lastT; int count;
    TextView status; ToneGenerator tone; String pend = ""; long pendT;

    int dp(float v) { return (int) (v * getResources().getDisplayMetrics().density + 0.5f); }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().getDecorView().setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        continuous = getIntent().getBooleanExtra("continuous", false);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.BLACK);
        bv = new DecoratedBarcodeView(this);
        bv.setStatusText(continuous ? "امسح الباركود، كل صنف يُضاف تلقائياً" : "وجّه الكاميرا نحو الباركود أو QR");
        bv.getBarcodeView().setDecoderFactory(new DefaultDecoderFactory(Arrays.asList(
                BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
                BarcodeFormat.CODE_128, BarcodeFormat.QR_CODE)));
        com.journeyapps.barcodescanner.camera.CameraSettings cs = bv.getBarcodeView().getCameraSettings();
        cs.setContinuousFocusEnabled(true); cs.setAutoFocusEnabled(true); cs.setMeteringEnabled(true);
        cs.setBarcodeSceneModeEnabled(true);
        bv.getBarcodeView().setCameraSettings(cs);
        root.addView(bv, new LinearLayout.LayoutParams(-1, 0, 1f));
        status = new TextView(this);
        status.setTextColor(Color.WHITE); status.setTextSize(17); status.setGravity(Gravity.CENTER);
        status.setPadding(dp(10), dp(8), dp(10), dp(8));
        status.setText(continuous ? "تم مسح: 0" : "");
        root.addView(status);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        Button t = btn("الفلاش", 0xFF546E7A);
        t.setOnClickListener(v -> { torch = !torch; if (torch) bv.setTorchOn(); else bv.setTorchOff(); });
        row.addView(t, new LinearLayout.LayoutParams(0, dp(56), 1f));
        Button done = btn(continuous ? "تم" : "إلغاء", 0xFF2E7D32);
        done.setOnClickListener(v -> finish());
        row.addView(done, new LinearLayout.LayoutParams(0, dp(56), 2f));
        root.addView(row);
        setContentView(root);
        try { tone = new ToneGenerator(AudioManager.STREAM_MUSIC, 80); } catch (Exception ignored) { }
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.CAMERA}, 5);
        bv.decodeContinuous(new BarcodeCallback() {
            @Override public void barcodeResult(BarcodeResult r) { onCode(r.getText()); }
        });
    }

    Button btn(String text, int color) {
        Button b = new Button(this);
        b.setText(text); b.setTextColor(Color.WHITE); b.setTextSize(17); b.setBackgroundColor(color);
        return b;
    }

    @Override public void onRequestPermissionsResult(int rc, String[] p, int[] g) {
        super.onRequestPermissionsResult(rc, p, g);
        if (g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED) bv.resume();
        else status.setText("لازم تسمح للتطبيق باستخدام الكاميرا من إعدادات الموبايل");
    }
    @Override protected void onResume() {
        super.onResume();
        if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) bv.resume();
    }
    @Override protected void onPause() { super.onPause(); bv.pause(); }
    @Override protected void onDestroy() { super.onDestroy(); if (tone != null) tone.release(); }

    static void playBeep() {
        new Thread(() -> {
            try {
                int sr = 22050, n = sr * 140 / 1000; short[] pcm = new short[n];
                for (int i = 0; i < n; i++) {
                    double env = Math.min(1.0, Math.min(i, n - i) / (sr * 0.008));
                    pcm[i] = (short) (Math.sin(2 * Math.PI * 1900 * i / sr) * 30000 * env);
                }
                android.media.AudioTrack at = new android.media.AudioTrack(AudioManager.STREAM_MUSIC, sr,
                        android.media.AudioFormat.CHANNEL_OUT_MONO, android.media.AudioFormat.ENCODING_PCM_16BIT, n * 2, android.media.AudioTrack.MODE_STATIC);
                at.write(pcm, 0, n); at.play();
                Thread.sleep(220); at.release();
            } catch (Exception ignored) { }
        }).start();
    }

    void beep() {
        playBeep();
        try { ((Vibrator) getSystemService(VIBRATOR_SERVICE)).vibrate(60); } catch (Exception ignored) { }
    }

    void onCode(String raw) {
        if (raw == null) return;
        String code = raw.trim();
        if (code.isEmpty()) return;
        long now = SystemClock.elapsedRealtime();
        if (code.equals(last) && now - lastT < 2500) return;
        // a read only counts when the same value shows up twice within 1.5 s (kills one-off misreads)
        if (!code.equals(pend) || now - pendT > 1500) { pend = code; pendT = now; return; }
        pend = ""; last = code; lastT = now;
        beep();
        if (!continuous) { setResult(RESULT_OK, new Intent().putExtra("code", code)); finish(); return; }
        count++;
        status.setText("تم مسح: " + count + "  |  آخر كود: " + code);
        NativePlugin.emitCode(code);
    }
}
