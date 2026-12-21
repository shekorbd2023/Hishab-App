package app.hishab.mobile;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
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
 *  • Files (v4): WebView can't download blob: links, so Backup / Excel / CSV / card downloads did nothing.
 *    The page calls HishabNative.saveFile(name, mime, base64): Android 10+ → the phone's Downloads folder;
 *    older phones → app folder + the share sheet. Returns "ok" or "error: …".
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
    public String saveFile(String name, String mime, String base64) {
      try {
        String safe = (name == null ? "hishab-file" : name).replaceAll("[\\\\/:*?\"<>|]", "_").trim();
        if (safe.isEmpty()) safe = "hishab-file";
        String type = (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime.split(";")[0].trim();
        byte[] data = Base64.decode(base64, Base64.DEFAULT);
        if (Build.VERSION.SDK_INT >= 29) {
          ContentValues cv = new ContentValues();
          cv.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
          cv.put(MediaStore.MediaColumns.MIME_TYPE, type);
          cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
          Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
          if (uri == null) return "error: no uri";
          try (OutputStream os = getContentResolver().openOutputStream(uri)) { os.write(data); }
          final String shown = safe;
          runOnUiThread(() -> Toast.makeText(MainActivity.this, "Downloads ফোল্ডারে সেভ হয়েছে: " + shown, Toast.LENGTH_LONG).show());
        } else {
          File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
          if (dir == null) dir = getCacheDir();
          File f = new File(dir, safe);
          try (FileOutputStream os = new FileOutputStream(f)) { os.write(data); }
          final Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
          final String t = type;
          runOnUiThread(() -> {
            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType(t);
            share.putExtra(Intent.EXTRA_STREAM, uri);
            share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivity(Intent.createChooser(share, "Save / share"));
          });
        }
        return "ok";
      } catch (Exception e) {
        return "error: " + e.getMessage();
      }
    }

    @JavascriptInterface
    public int version() { return 4; }
  }
}
