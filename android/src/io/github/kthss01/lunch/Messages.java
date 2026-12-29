package io.github.kthss01.lunch;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/** 휴대폰의 문자(SMS), 긴 문자(LMS·MMS), 삼성 메시지의 채팅+(RCS)에서 결제로 보이는 것만 읽는다. */
final class Messages {
    private static final Pattern PAYMENT = Pattern.compile("승인|취소|일시불|할부|사용|카드");
    private static final Pattern AMOUNT = Pattern.compile("\\d\\s*원");
    private static final int MAX = 5000;
    static final Uri CHAT = Uri.parse("content://im/chat"); // 삼성 메시지가 채팅+를 저장하는 곳. 공개 규격이 아니라 없거나 막힐 수 있다.
    private static JSONArray incoming = new JSONArray();

    static boolean looksLikePayment(String s) { return s != null && AMOUNT.matcher(s).find() && PAYMENT.matcher(s).find(); }

    static synchronized void addIncoming(String body, long at, String from) { add(incoming, body, at, from, "sms"); }
    static synchronized String takeIncoming() {
        String all = incoming.toString();
        incoming = new JSONArray();
        return all;
    }

    static String since(Context c, long since) {
        JSONArray out = new JSONArray();
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://sms/inbox"), new String[] {"body", "date", "address"}, "date >= ? AND body LIKE '%원%'", new String[] {"" + since}, "date DESC")) {
            while (q != null && q.moveToNext() && out.length() < MAX) if (looksLikePayment(q.getString(0))) add(out, q.getString(0), q.getLong(1), q.getString(2), "sms");
        }
        chats(c, since, out);
        // MMS 의 시각은 초 단위다. 제조사마다 구조가 달라 실패해도 SMS 결과는 돌려준다.
        try {
            Map<String, Long> dates = new HashMap<>();
            try (Cursor q = c.getContentResolver().query(Uri.parse("content://mms/inbox"), new String[] {"_id", "date"}, "date >= ?", new String[] {"" + since / 1000}, null)) {
                while (q != null && q.moveToNext()) dates.put(q.getString(0), q.getLong(1) * 1000);
            }
            // 문자마다 따로 묻지 않고 본문을 한 번에 훑는다(지난 문자 전체를 읽을 때 느려지지 않게).
            try (Cursor q = dates.isEmpty() ? null : c.getContentResolver().query(Uri.parse("content://mms/part"), new String[] {"mid", "text"}, "ct = 'text/plain' AND text LIKE '%원%'", null, "_id DESC")) {
                while (q != null && q.moveToNext() && out.length() < MAX) {
                    Long at = dates.get(q.getString(0));
                    if (at != null && looksLikePayment(q.getString(1))) add(out, q.getString(1), at, mmsFrom(c, q.getString(0)), "mms");
                }
            }
        } catch (RuntimeException ignored) { }
        return out.toString();
    }

    private static String mmsFrom(Context c, String id) {
        try (Cursor q = c.getContentResolver().query(Uri.parse("content://mms/" + id + "/addr"), new String[] {"address"}, "type = 137", null, null)) {
            return q != null && q.moveToFirst() ? q.getString(0) : "";
        } catch (RuntimeException e) { return ""; } // 발신 번호를 몰라도 본문은 쓴다
    }

    /** 채팅+의 카드 메시지는 본문이 JSON 이다. 글자만 뽑는 일은 웹 코드(js/chat.js)가 한다. */
    private static void chats(Context c, long since, JSONArray out) {
        try (Cursor q = c.getContentResolver().query(CHAT, null, "date >= ?", new String[] {"" + since}, "date DESC")) {
            int body = q == null ? -1 : q.getColumnIndex("body"), date = q == null ? -1 : q.getColumnIndex("date"), from = q == null ? -1 : q.getColumnIndex("address");
            if (body < 0 || date < 0) return;
            while (q.moveToNext() && out.length() < MAX) {
                String text = q.getString(body);
                if (looksLikePayment(text) || text != null && text.startsWith("{") && text.contains("\\u")) add(out, text, q.getLong(date), from < 0 ? "" : q.getString(from), "chat");
            }
        } catch (RuntimeException ignored) { } // 이유는 chatState 로 알린다
    }
    /** 채팅+를 읽을 수 있는지. 내용은 넣지 않는다. */
    static String chatState(Context c) {
        try (Cursor q = c.getContentResolver().query(CHAT, null, null, null, null)) {
            if (q == null) return "저장소 없음";
            if (q.getColumnIndex("body") < 0 || q.getColumnIndex("date") < 0) return "구조가 다름: " + String.join(",", q.getColumnNames());
            return "ok:" + q.getCount();
        } catch (RuntimeException e) { return "읽기 막힘: " + e.getClass().getSimpleName() + " " + e.getMessage(); }
    }
    private static void add(JSONArray out, String body, long at, String from, String kind) {
        try { out.put(new JSONObject().put("body", body).put("at", at).put("from", from == null ? "" : from).put("kind", kind)); }
        catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private Messages() { }
}
