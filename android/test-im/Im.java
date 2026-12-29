package io.github.kthss01.lunch.testim;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.util.Base64;
import java.nio.charset.StandardCharsets;

/** 열 이름은 삼성 메시지 앱이 쓰는 이름을 따랐다. */
public class Im extends ContentProvider {
    private SQLiteDatabase db;

    @Override public boolean onCreate() {
        db = getContext().openOrCreateDatabase("im.db", Context.MODE_PRIVATE, null);
        db.execSQL("CREATE TABLE IF NOT EXISTS chat (_id INTEGER PRIMARY KEY, thread_id INTEGER, address TEXT, body TEXT, content_type TEXT, date INTEGER, type INTEGER DEFAULT 1, is_bot INTEGER DEFAULT 1)");
        return true;
    }
    @Override public Cursor query(Uri u, String[] p, String s, String[] a, String o) { return db.query("chat", p, s, a, null, null, o); }
    /** 명령줄에서 JSON 을 그대로 넘길 수 없어 본문을 base64 로 받는다. */
    @Override public Uri insert(Uri u, ContentValues v) {
        v.put("body", new String(Base64.decode(v.getAsString("body"), Base64.URL_SAFE), StandardCharsets.UTF_8));
        Uri row = Uri.withAppendedPath(u, "" + db.insertOrThrow("chat", null, v));
        getContext().getContentResolver().notifyChange(row, null);
        return row;
    }
    @Override public String getType(Uri u) { return null; }
    @Override public int delete(Uri u, String s, String[] a) { return 0; }
    @Override public int update(Uri u, ContentValues v, String s, String[] a) { return 0; }
}
