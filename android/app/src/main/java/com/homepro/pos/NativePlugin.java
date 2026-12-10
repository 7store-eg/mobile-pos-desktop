package com.homepro.pos;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.os.Build;
import android.util.Base64;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.util.Set;
import java.util.UUID;

@CapacitorPlugin(name = "HPNative", permissions = {
        @Permission(strings = {"android.permission.BLUETOOTH_CONNECT"}, alias = "bt")
})
public class NativePlugin extends Plugin {
    static NativePlugin inst;
    static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    @Override public void load() { inst = this; }

    static void emitCode(String code) {
        if (inst == null) return;
        JSObject o = new JSObject();
        o.put("code", code);
        inst.notifyListeners("code", o);
    }

    SharedPreferences prefs() { return getContext().getSharedPreferences("hp_native", Context.MODE_PRIVATE); }

    // ---------- scanner ----------
    @PluginMethod
    public void startScan(PluginCall call) {
        Intent i = new Intent(getActivity(), ScanActivity.class);
        i.putExtra("continuous", Boolean.TRUE.equals(call.getBoolean("continuous", false)));
        startActivityForResult(call, i, "scanDone");
    }

    @ActivityCallback
    private void scanDone(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject o = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            o.put("code", result.getData().getStringExtra("code"));
        }
        call.resolve(o);
    }

    // ---------- printer ----------
    boolean btPermitted() {
        return Build.VERSION.SDK_INT < 31 || getContext().checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void listPrinters(PluginCall call) {
        if (!btPermitted()) { requestPermissionForAlias("bt", call, "btPerm"); return; }
        doList(call);
    }

    @PermissionCallback
    private void btPerm(PluginCall call) {
        if (btPermitted()) doList(call); else call.reject("لازم تسمح بإذن البلوتوث");
    }

    private void doList(PluginCall call) {
        try {
            BluetoothAdapter ad = BluetoothAdapter.getDefaultAdapter();
            if (ad == null) { call.reject("الجهاز لا يدعم البلوتوث"); return; }
            if (!ad.isEnabled()) { call.reject("البلوتوث مغلق، شغّله وارجع"); return; }
            JSArray arr = new JSArray();
            Set<BluetoothDevice> set = ad.getBondedDevices();
            for (BluetoothDevice d : set) {
                JSObject o = new JSObject();
                o.put("name", d.getName() == null ? d.getAddress() : d.getName());
                o.put("address", d.getAddress());
                arr.put(o);
            }
            JSObject r = new JSObject();
            r.put("devices", arr);
            r.put("selected", prefs().getString("printer_addr", ""));
            r.put("selectedName", prefs().getString("printer_name", ""));
            call.resolve(r);
        } catch (Exception e) { call.reject("تعذر قراءة الأجهزة: " + e.getMessage()); }
    }

    @PluginMethod
    public void setPrinter(PluginCall call) {
        prefs().edit().putString("printer_addr", call.getString("address", ""))
                .putString("printer_name", call.getString("name", "")).apply();
        call.resolve();
    }

    @PluginMethod
    public void getPrinter(PluginCall call) {
        JSObject r = new JSObject();
        r.put("address", prefs().getString("printer_addr", ""));
        r.put("name", prefs().getString("printer_name", ""));
        call.resolve(r);
    }

    @PluginMethod
    public void printImage(final PluginCall call) {
        final String png = call.getString("png", "");
        final boolean wide = "80".equals(call.getString("paper", "58"));
        final String addr = prefs().getString("printer_addr", "");
        if (addr.isEmpty()) { call.reject("لا توجد طابعة مضبوطة. اختارها من الإعدادات."); return; }
        if (!btPermitted()) { call.reject("لازم تسمح بإذن البلوتوث من إعدادات الطابعة"); return; }
        new Thread(() -> {
            try {
                byte[] raw = Base64.decode(png, Base64.DEFAULT);
                Bitmap src = BitmapFactory.decodeByteArray(raw, 0, raw.length);
                if (src == null) throw new Exception("صورة الفاتورة غير صالحة");
                int w = wide ? 576 : 384;
                int h = Math.max(1, Math.round(src.getHeight() * (w / (float) src.getWidth())));
                Bitmap scaled = Bitmap.createScaledBitmap(src, w, h, true);
                Bitmap flat = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                Canvas cv = new Canvas(flat);
                cv.drawColor(Color.WHITE);
                cv.drawBitmap(scaled, 0, 0, null);
                send(addr, escpos(flat, wide));
                call.resolve();
            } catch (Throwable e) {
                call.reject("تعذرت الطباعة (" + (e.getMessage() == null ? "تأكد من تشغيل الطابعة وقربها" : e.getMessage()) + ")");
            }
        }).start();
    }

    static byte[] escpos(Bitmap bmp, boolean cut) throws Exception {
        int w = bmp.getWidth(), h = bmp.getHeight(), bpr = w / 8;
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        o.write(new byte[]{0x1B, 0x40});
        int[] px = new int[w];
        for (int y0 = 0; y0 < h; y0 += 100) {
            int rows = Math.min(100, h - y0);
            o.write(new byte[]{0x1D, 0x76, 0x30, 0x00, (byte) (bpr & 255), (byte) (bpr >> 8), (byte) (rows & 255), (byte) (rows >> 8)});
            for (int r = 0; r < rows; r++) {
                bmp.getPixels(px, 0, w, 0, y0 + r, w, 1);
                for (int bx = 0; bx < bpr; bx++) {
                    int v = 0;
                    for (int b = 0; b < 8; b++) {
                        int c = px[bx * 8 + b];
                        int lum = ((c >> 16 & 255) * 3 + (c >> 8 & 255) * 6 + (c & 255)) / 10;
                        v = (v << 1) | (lum < 140 ? 1 : 0);
                    }
                    o.write(v);
                }
            }
        }
        o.write(new byte[]{0x1B, 0x64, 5});
        if (cut) o.write(new byte[]{0x1D, 0x56, 0x42, 0x00});
        return o.toByteArray();
    }

    static void send(String addr, byte[] data) throws Exception {
        BluetoothAdapter ad = BluetoothAdapter.getDefaultAdapter();
        if (ad == null) throw new Exception("الجهاز لا يدعم البلوتوث");
        if (!ad.isEnabled()) throw new Exception("البلوتوث مغلق، شغّله");
        BluetoothDevice d = ad.getRemoteDevice(addr);
        try { ad.cancelDiscovery(); } catch (Exception ignored) { }
        BluetoothSocket s = d.createRfcommSocketToServiceRecord(SPP);
        try {
            try { s.connect(); }
            catch (Exception e) {
                try { s.close(); } catch (Exception ignored) { }
                s = (BluetoothSocket) d.getClass().getMethod("createRfcommSocket", int.class).invoke(d, 1);
                s.connect();
            }
            OutputStream os = s.getOutputStream();
            for (int i = 0; i < data.length; i += 512) {
                os.write(data, i, Math.min(512, data.length - i));
                os.flush();
                Thread.sleep(25);
            }
            Thread.sleep(600);
        } finally { try { s.close(); } catch (Exception ignored) { } }
    }

    // Prints through Android's own print service (whatever printer is set up on the phone).
    @PluginMethod
    public void systemPrint(final PluginCall call) {
        final String png = call.getString("png", "");
        final String mm = "58".equals(call.getString("paper", "80")) ? "58mm" : "80mm";
        final String job = call.getString("job", "Receipt");
        if (png.isEmpty()) { call.reject("صورة الفاتورة فاضية"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                final WebView wv = new WebView(getActivity());
                wv.setWebViewClient(new WebViewClient() {
                    @Override public void onPageFinished(WebView v, String url) {
                        try {
                            PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                            pm.print(job, v.createPrintDocumentAdapter(job),
                                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                            call.resolve();
                        } catch (Exception e) { call.reject("تعذر فتح خدمة الطباعة: " + e.getMessage()); }
                    }
                });
                String html = "<html><head><meta name='viewport' content='width=device-width'><style>@page{margin:0}body{margin:0}img{width:" + mm + ";display:block}</style></head><body><img src='data:image/png;base64," + png + "'/></body></html>";
                wv.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            } catch (Exception e) { call.reject("تعذر فتح خدمة الطباعة: " + e.getMessage()); }
        });
    }

    // Prints the current screen (the A4 invoice layout) through Android's print service.
    @PluginMethod
    public void printPage(final PluginCall call) {
        final String job = call.getString("job", "Invoice");
        getActivity().runOnUiThread(() -> {
            try {
                WebView wv = getBridge().getWebView();
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                pm.print(job, wv.createPrintDocumentAdapter(job),
                        new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                call.resolve();
            } catch (Exception e) { call.reject("تعذر فتح خدمة الطباعة: " + e.getMessage()); }
        });
    }

    // Page as wide as the paper roll and exactly as tall as the receipt (long receipt, nothing cut).
    static PrintAttributes.MediaSize rollSize(String png, int mm) {
        try {
            byte[] raw = Base64.decode(png, Base64.DEFAULT);
            BitmapFactory.Options o = new BitmapFactory.Options(); o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(raw, 0, raw.length, o);
            int wMils = Math.round(mm / 25.4f * 1000f);
            int hMils = Math.max(wMils, Math.round(wMils * (o.outHeight / (float) Math.max(1, o.outWidth))) + 200);
            return new PrintAttributes.MediaSize("hp_roll_" + mm + "_" + hMils, "Receipt " + mm + "mm", wMils, hMils);
        } catch (Exception e) { return PrintAttributes.MediaSize.ISO_A4; }
    }

    // Prints an HTML page (A4) through Android's print service.
    @PluginMethod
    public void printHtml(final PluginCall call) {
        final String html = call.getString("html", "");
        final String job = call.getString("job", "Invoice");
        if (html.isEmpty()) { call.reject("الفاتورة فاضية"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                final WebView wv = new WebView(getActivity());
                wv.setWebViewClient(new WebViewClient() {
                    @Override public void onPageFinished(WebView v, String url) {
                        try {
                            PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                            pm.print(job, v.createPrintDocumentAdapter(job),
                                    new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                            call.resolve();
                        } catch (Exception e) { call.reject("تعذر فتح خدمة الطباعة: " + e.getMessage()); }
                    }
                });
                wv.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
            } catch (Exception e) { call.reject("تعذر فتح خدمة الطباعة: " + e.getMessage()); }
        });
    }
}
