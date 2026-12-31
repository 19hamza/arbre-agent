package com.hamza.arbreagent;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import org.json.JSONObject;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;

/** Notification rules reflect the agent's flags, never compute watering needs. */
final class ArbreNotifications {
    private static final String CHANNEL="arrosage";
    private static final int JOB=483920, NOTICE=483921;
    private static final ZoneId PARIS=ZoneId.of("Europe/Paris");
    static boolean enabled(Context context) {
        NotificationManager nm=context.getSystemService(NotificationManager.class);
        return ArbreService.prefs(context).getBoolean("notifications",false) &&
            (Build.VERSION.SDK_INT<33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)==PackageManager.PERMISSION_GRANTED) &&
            nm!=null && nm.areNotificationsEnabled();
    }
    static void schedule(Context context) {
        JobScheduler scheduler=context.getSystemService(JobScheduler.class);
        if(scheduler==null)return;
        if(!enabled(context)||!ArbreService.configured(context)){scheduler.cancel(JOB);return;}
        if(scheduler.getPendingJob(JOB)!=null)return;
        JobInfo job=new JobInfo.Builder(JOB,new ComponentName(context,ArbreNotificationJob.class))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(30*60*1000L).setPersisted(true).build();
        scheduler.schedule(job);
    }
    static void clear(Context context) {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager!=null)manager.cancel(NOTICE);
    }
    private static boolean yes(JSONObject obj,String key){return "true".equalsIgnoreCase(obj.optString(key,""));}
    private static boolean currentDecision(JSONObject state,JSONObject params) {
        try {
            String id=state.optString("analyse_id","");
            if(id.isEmpty()||!LocalDate.now(PARIS).equals(OffsetDateTime.parse(state.optString("derniere_analyse")).atZoneSameInstant(PARIS).toLocalDate()))return false;
            if(OffsetDateTime.parse(state.optString("derniere_analyse")).toInstant().isAfter(java.time.Instant.now().plusSeconds(300)))return false;
            long revision=Long.parseLong(params.getString("arrosages_revision"));
            long analysed=Long.parseLong(state.getString("arrosages_revision_analysee"));
            return revision==analysed&&!yes(state,"analyse_en_attente");
        }catch(Exception e){return false;}
    }
    static synchronized void check(Context context,JSONObject data) {
        if(!enabled(context))return;
        JSONObject state=data.optJSONObject("state"), params=data.optJSONObject("params");
        if(state==null||params==null||!currentDecision(state,params)||!yes(state,"notification_requise")||!"ARROSER".equals(state.optString("statut"))) {
            clear(context);return;
        }
        SharedPreferences prefs=ArbreService.prefs(context);
        String day=LocalDate.now(PARIS).toString();
        if(day.equals(prefs.getString("notified_day","")))return;
        int seconds=state.optInt("duree_recommandee_sec",0);
        String text=seconds>0?"Arrosage recommandé : "+seconds+" secondes.":"Consulte la recommandation de l’agent.";
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        if(manager==null)return;
        NotificationChannel channel=new NotificationChannel(CHANNEL,"Arrosage du mirabellier",NotificationManager.IMPORTANCE_DEFAULT);
        channel.setDescription("Recommandations de l’agent");
        manager.createNotificationChannel(channel);
        if(manager.getNotificationChannel(CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE)return;
        Intent intent=new Intent(context,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(context,0,intent,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
        Notification notification=new Notification.Builder(context,CHANNEL)
            .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle("Il faut arroser ton mirabellier")
            .setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text))
            .setContentIntent(open).setAutoCancel(true).build();
        try {manager.notify(NOTICE,notification);prefs.edit().putString("notified_day",day).apply();}
        catch(SecurityException ignored) { /* User revoked permission while the job was running. */ }
    }
}
