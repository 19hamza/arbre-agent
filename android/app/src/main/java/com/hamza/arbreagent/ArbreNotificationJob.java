package com.hamza.arbreagent;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

public class ArbreNotificationJob extends JobService {
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private Future<?> running;
    private AtomicBoolean stopped;
    @Override public boolean onStartJob(JobParameters params) {
        if(!ArbreNotifications.enabled(this)||!ArbreService.configured(this))return false;
        AtomicBoolean cancelled=new AtomicBoolean(false);
        stopped=cancelled;
        running=executor.submit(()->{
            try {
                org.json.JSONObject data=ArbreService.request(this,"snapshot",null);
                if(!cancelled.get())ArbreNotifications.check(this,data);
            } catch(Exception ignored) { /* Retry at the next Android periodic job. */ }
            finally { if(!cancelled.get())jobFinished(params,false); }
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params) {
        if(stopped!=null)stopped.set(true);
        if(running!=null)running.cancel(true);
        return false;
    }
    @Override public void onDestroy(){executor.shutdownNow();super.onDestroy();}
}
