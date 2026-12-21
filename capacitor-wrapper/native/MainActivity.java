package app.hishab.mobile;

import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

/**
 * Hishab Android app (copied over the generated MainActivity by the "Build Android APK" workflow).
 *
 *  • Back button: asks the page first (window.__hishabBack → "handled" | "exit" | anything else).
 *    The page closes a popup/menu/drawer or goes to the previous screen; only "exit" (second press on
 *    the Dashboard) leaves the app. If the page doesn't answer, the WebView goes back if it can.
 *    (Android's default was to close the app on the first press.)
 *  • Printing: Android's WebView has no window.print(), so "Download PDF" / "Print" did nothing.
 *    The page calls HishabNative.print(name) instead, which opens Android's print screen
 *    (choose "Save as PDF" or a printer).
 */
public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    final WebView wv = getBridge().getWebView();
    wv.addJavascriptInterface(new NativeBridge(), "HishabNative");

    // Added after the bridge's own handlers, so this one runs for the Back button.
    getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
      @Override
      public void handleOnBackPressed() {
        wv.evaluateJavascript("(function(){try{return window.__hishabBack?String(window.__hishabBack()):'none'}catch(e){return 'none'}})()", value -> {
          String v = value == null ? "" : value.replace("\"", "");
          if (v.equals("handled")) return;
          if (v.equals("exit")) { finish(); return; }
          if (wv.canGoBack()) wv.goBack(); else finish();
        });
      }
    });
  }

  private class NativeBridge {
    @JavascriptInterface
    public void print(final String name) {
      runOnUiThread(() -> {
        WebView wv = getBridge().getWebView();
        String job = (name == null || name.trim().isEmpty()) ? "Hishab" : name.trim();
        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
        PrintDocumentAdapter adapter = wv.createPrintDocumentAdapter(job);
        pm.print(job, adapter, new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
      });
    }

    @JavascriptInterface
    public int version() { return 3; }
  }
}
