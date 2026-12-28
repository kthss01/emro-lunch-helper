package io.github.kthss01.lunch;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2, SMS = 3;
    static MainActivity current;

    volatile boolean visible;
    private Web web;
    private String shared = "";
    private String saving;
    private ValueCallback<Uri[]> picking;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        if (state == null) keepShared(getIntent());
        web = new Web(getApplicationContext(), this);
        web.view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (picking != null) picking.onReceiveValue(null);
                picking = callback;
                // 받은 백업 파일의 형식 표시가 앱마다 달라 모든 파일에서 고르게 한다.
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try { startActivityForResult(pick, PICK); } catch (ActivityNotFoundException e) { picking = null; return false; }
                return true;
            }
        });
        setContentView(web.view);
        web.load();
    }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); if (keepShared(intent)) signal("shared"); }
    @Override protected void onStart() { super.onStart(); visible = true; signal("sync"); } // 열거나 돌아올 때마다 문자함 확인
    @Override protected void onStop() { visible = false; super.onStop(); }
    @Override protected void onDestroy() { if (current == this) current = null; web.view.destroy(); super.onDestroy(); }
    @Override public void onBackPressed() { signal("back"); }

    void signal(String name) { web.signal(name); }
    void open(Intent intent) { try { startActivity(intent); } catch (ActivityNotFoundException e) { say("열 수 있는 앱이 없어요."); } }
    private void say(String text) { Toast.makeText(this, text, Toast.LENGTH_SHORT).show(); }

    private synchronized boolean keepShared(Intent i) {
        if (i == null || !Intent.ACTION_SEND.equals(i.getAction()) || i.getStringExtra(Intent.EXTRA_TEXT) == null) return false;
        String text = i.getStringExtra(Intent.EXTRA_TEXT);
        shared = text.substring(0, Math.min(text.length(), 20000));
        return true;
    }
    synchronized String takeShared() { String s = shared; shared = ""; return s; }

    void askPermissions() {
        String[] sms = {Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS};
        String[] all = {sms[0], sms[1], Manifest.permission.POST_NOTIFICATIONS};
        requestPermissions(Build.VERSION.SDK_INT >= 33 ? all : sms, SMS);
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) { if (code == SMS) signal("permission"); }

    void saveFile(String name, String text) {
        saving = text;
        try { startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, name), SAVE); }
        catch (ActivityNotFoundException e) { say("파일을 저장할 앱이 없어요."); }
    }
    @Override protected void onActivityResult(int code, int result, Intent intent) {
        Uri uri = result == RESULT_OK && intent != null ? intent.getData() : null;
        if (code == PICK && picking != null) { picking.onReceiveValue(uri == null ? null : new Uri[] {uri}); picking = null; }
        if (code == SAVE && uri != null && saving != null) {
            try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) { out.write(saving.getBytes(StandardCharsets.UTF_8)); say("백업을 저장했어요"); }
            catch (IOException e) { say("저장하지 못했어요."); }
            saving = null;
        }
    }
}
