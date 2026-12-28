package io.github.kthss01.lunch;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** 결제 문자가 오면 화면 없이 웹 코드를 잠깐 실행해 내역에 넣고 알림을 띄운다. */
public class SmsReceiver extends BroadcastReceiver {
    private static final long LIMIT_MS = 8000; // 방송 처리 제한 시간(10초)보다 짧게

    @Override public void onReceive(Context context, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction()) || !Web.enabled(context)) return;
        StringBuilder body = new StringBuilder();
        String from = "";
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null) return;
        for (SmsMessage m : parts) {
            if (m == null) continue;
            if (m.getMessageBody() != null) body.append(m.getMessageBody());
            if (m.getOriginatingAddress() != null) from = m.getOriginatingAddress();
        }
        if (!Messages.looksLikePayment(body.toString())) return; // 다른 문자는 웹 코드에도 넘기지 않는다
        Messages.addIncoming(body.toString(), System.currentTimeMillis(), from);

        if (MainActivity.current != null) { MainActivity.current.signal("sync"); return; }
        PendingResult result = goAsync();
        Handler main = new Handler(Looper.getMainLooper());
        Web web = new Web(context.getApplicationContext(), null);
        Runnable finish = new Runnable() {
            private boolean done;
            @Override public void run() {
                if (done) return;
                done = true;
                main.removeCallbacks(this);
                web.view.destroy();
                result.finish();
            }
        };
        web.onFinished = () -> main.post(finish);
        main.postDelayed(finish, LIMIT_MS); // 늦으면 다음에 앱을 열 때 문자함에서 읽는다
        web.load();
    }
}
