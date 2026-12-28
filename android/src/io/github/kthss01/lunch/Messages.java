package io.github.kthss01.lunch;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.regex.Pattern;

/** 휴대폰의 문자(SMS)와 긴 문자(LMS·MMS)에서 결제로 보이는 것만 읽는다. */
final class Messages {
    private static final Pattern PAYMENT = Pattern.compile("승인|취소|일시불|할부|사용|카드");
    private static final Pattern AMOUNT = Pattern.compile("\\d\\s*원");
    private static final int MAX = 1000;
    private static JSONArray incoming = new JSONArray();

    static boolean looksLikePayment(String s) { return s != null && AMOUNT.matcher(s).find() && PAYMENT.matcher(s).find(); }

    static synchronized void addIncoming(String body, long at, String from) { add(incoming, body, at, from); }
    static synchronized String takeIncoming() {
        String all = incoming.toString();
        incoming = new JSONArray();
        return all;
    }

    static String since(Context c, long since) {
        JSONArray out = new JSONArray();
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://sms/inbox"), new String[] {"body", "date", "address"}, "date >= ?", new String[] {"" + since}, "date DESC")) {
            while (q != null && q.moveToNext() && out.length() < MAX) if (looksLikePayment(q.getString(0))) add(out, q.getString(0), q.getLong(1), q.getString(2));
        }
        // MMS 의 시각은 초 단위다. 제조사마다 구조가 달라 실패해도 SMS 결과는 돌려준다.
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://mms/inbox"), new String[] {"_id", "date"}, "date >= ?", new String[] {"" + since / 1000}, "date DESC")) {
            while (q != null && q.moveToNext() && out.length() < MAX) {
                String body = mmsText(c, q.getString(0));
                if (looksLikePayment(body)) add(out, body, q.getLong(1) * 1000, mmsFrom(c, q.getString(0)));
            }
        } catch (RuntimeException ignored) { }
        return out.toString();
    }

    private static String mmsText(Context c, String id) {
        StringBuilder s = new StringBuilder();
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://mms/part"), new String[] {"text"}, "mid = ? AND ct = 'text/plain'", new String[] {id}, null)) {
            while (q != null && q.moveToNext()) if (q.getString(0) != null) s.append(q.getString(0)).append('\n');
        }
        return s.toString();
    }
    private static String mmsFrom(Context c, String id) {
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://mms/" + id + "/addr"), new String[] {"address"}, "type = 137", null, null)) {
            return q != null && q.moveToFirst() ? q.getString(0) : "";
        }
    }
    private static void add(JSONArray out, String body, long at, String from) {
        try { out.put(new JSONObject().put("body", body).put("at", at).put("from", from == null ? "" : from)); }
        catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private Messages() { }
}
