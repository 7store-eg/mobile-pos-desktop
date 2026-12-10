package com.homepro.pos;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativePlugin.class);
        super.onCreate(savedInstanceState);
        // Android 15+ forces edge-to-edge for apps targeting SDK 35+.
        // Pad the WebView container by the system bars so the app header is not hidden
        // behind the status bar. Older Android versions are unaffected.
        if (Build.VERSION.SDK_INT >= 35) {
            final View root = findViewById(android.R.id.content);
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                    android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars());
                    v.setPadding(0, bars.top, 0, bars.bottom);
                    return insets;
                }
            });
        }
        final WebView wv = getBridge().getWebView();
        wv.addJavascriptInterface(new Object() {
            @JavascriptInterface
            public void print() {
                runOnUiThread(new Runnable() {
                    public void run() {
                        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                        String name = "Home Pro";
                        pm.print(name, wv.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
                    }
                });
            }
        }, "AndroidPrint");
    }
}
