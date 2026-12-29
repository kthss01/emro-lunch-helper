package io.github.kthss01.lunch;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

/** 채팅+와 긴 문자는 도착을 알리는 방송이 없다. 저장소가 바뀌면 시스템이 이 작업을 깨우게 한다. */
public class ChatWatch extends JobService {
    private static final int ID = 1;
    private static final long LIMIT_MS = 20000;

    static void set(Context c, boolean on) {
        JobScheduler jobs = c.getSystemService(JobScheduler.class);
        if (!on) { jobs.cancel(ID); return; }
        if (jobs.getPendingJob(ID) == null) schedule(c);
    }
    private static boolean schedule(Context c) {
        JobInfo.Builder job = new JobInfo.Builder(ID, new ComponentName(c, ChatWatch.class)).setTriggerContentUpdateDelay(1000).setTriggerContentMaxDelay(10000);
        for (Uri uri : new Uri[] {Messages.CHAT, Uri.parse("content://mms")})
            if (c.getPackageManager().resolveContentProvider(uri.getAuthority(), 0) != null) job.addTriggerContentUri(new JobInfo.TriggerContentUri(uri, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS));
        try { return c.getSystemService(JobScheduler.class).schedule(job.build()) == JobScheduler.RESULT_SUCCESS; }
        catch (RuntimeException e) { return false; } // 감시할 수 없는 기기에서는 앱을 열 때 읽는다
    }

    @Override public boolean onStartJob(JobParameters p) {
        if (!Web.enabled(this)) return false;
        Web.sync(this, LIMIT_MS, () -> { if (!schedule(this)) jobFinished(p, false); }); // 같은 번호로 다시 걸면 이 작업이 끝나고, 처리하는 동안의 변경도 놓치지 않는다
        return true;
    }
    @Override public boolean onStopJob(JobParameters p) { return true; }

    /** 저장소 감시는 휴대폰을 껐다 켜면 사라진다. */
    public static class Boot extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) { if (Intent.ACTION_BOOT_COMPLETED.equals(i.getAction()) && Web.enabled(c)) set(c, true); }
    }
}
