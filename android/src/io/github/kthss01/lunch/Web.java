package io.github.kthss01.lunch;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;

/** 앱에 넣어 둔 웹 화면을 여는 WebView 와, 웹 코드가 부르는 기능(LunchNative). */
final class Web {
    private static final String HOST = "appassets.androidplatform.net"; // 구글이 앱 내부 파일용으로 비워 둔 주소

    final WebView view;
    Runnable onFinished = () -> { };
    private final Context context;
    private final MainActivity activity; // 화면 없이 실행할 때는 null

    static boolean enabled(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE).getBoolean("autoSms", false); }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    Web(Context context, MainActivity activity) {
        this.context = context;
        this.activity = activity;
        if ((context.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        view = new WebView(activity != null ? activity : context);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.addJavascriptInterface(new Bridge(), "LunchNative");
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return asset(r.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // 앱 밖 주소는 브라우저로 연다. LunchNative 가 있는 화면에는 앱 파일만 띄운다.
                if (HOST.equals(r.getUrl().getHost())) return false;
                if (activity != null && "https".equals(r.getUrl().getScheme())) activity.open(new Intent(Intent.ACTION_VIEW, r.getUrl()));
                return true;
            }
        });
    }
    /** 새 문자를 내역에 넣는다. 앱이 떠 있으면 그 화면이, 아니면 화면 없는 WebView 가 처리한다. 메인 스레드에서 부른다. */
    static void sync(Context c, long limitMs, Runnable done) {
        if (MainActivity.current != null) { MainActivity.current.signal("sync"); done.run(); return; }
        Handler main = new Handler(Looper.getMainLooper());
        Web web = new Web(c.getApplicationContext(), null);
        Runnable finish = new Runnable() {
            private boolean finished;
            @Override public void run() {
                if (finished) return;
                finished = true;
                main.removeCallbacks(this);
                web.view.destroy();
                done.run();
            }
        };
        web.onFinished = () -> main.post(finish);
        main.postDelayed(finish, limitMs);
        web.load();
    }
    void load() { view.loadUrl("https://" + HOST + "/index.html"); }
    void signal(String name) { view.evaluateJavascript("dispatchEvent(new CustomEvent('lunch-native',{detail:'" + name + "'}))", null); }

    private static String typeOf(String path) {
        switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "webmanifest": return "application/manifest+json";
            default: return null;
        }
    }
    private WebResourceResponse asset(Uri url) {
        String path = url.getPath() == null ? "" : url.getPath();
        String type = typeOf(path);
        if (HOST.equals(url.getHost()) && type != null) {
            try { return new WebResourceResponse(type, type.equals("image/png") ? null : "utf-8", context.getAssets().open("www" + path)); }
            catch (IOException ignored) { }
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
    }

    final class Bridge {
        @JavascriptInterface public boolean hasSms() {
            return context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED;
        }
        @JavascriptInterface public void requestSms() { if (activity != null) activity.runOnUiThread(activity::askPermissions); }
        @JavascriptInterface public void openSettings() {
            if (activity != null) activity.runOnUiThread(() -> activity.open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.getPackageName(), null))));
        }
        @JavascriptInterface public String readMessages(double since) { return hasSms() ? Messages.since(context, (long) since) : "[]"; }
        @JavascriptInterface public String takeIncoming() { return Messages.takeIncoming(); }
        @JavascriptInterface public void setEnabled(boolean on) { context.getSharedPreferences("app", Context.MODE_PRIVATE).edit().putBoolean("autoSms", on).apply(); ChatWatch.set(context, on); }
        @JavascriptInterface public String chatState() { return hasSms() ? Messages.chatState(context) : "권한 없음"; }
        @JavascriptInterface public String takeShared() { return activity == null ? "" : activity.takeShared(); }
        @JavascriptInterface public void saveFile(String name, String text) { if (activity != null) activity.runOnUiThread(() -> activity.saveFile(name, text)); }
        @JavascriptInterface public void copy(String text) { context.getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("", text)); }
        @JavascriptInterface public void leave() { if (activity != null) activity.runOnUiThread(() -> activity.moveTaskToBack(true)); }
        @JavascriptInterface public void finished() { onFinished.run(); }

        @JavascriptInterface public void post(String title, String text) {
            if (activity != null && activity.visible) return; // 화면에서 이미 보고 있다
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("spent", "중식대 사용", NotificationManager.IMPORTANCE_DEFAULT));
            PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
            nm.notify(1, new Notification.Builder(context, "spent").setSmallIcon(R.drawable.notify).setContentTitle(title).setContentText(text).setContentIntent(open).setAutoCancel(true).build());
        }
    }
}
