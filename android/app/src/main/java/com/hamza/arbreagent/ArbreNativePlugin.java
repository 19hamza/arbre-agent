package com.hamza.arbreagent;

import android.Manifest;
import android.os.Build;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name="ArbreNative",permissions={
    @Permission(alias="notifications",strings={Manifest.permission.POST_NOTIFICATIONS})
})
public class ArbreNativePlugin extends Plugin {
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private JSObject info(){
        JSObject result=new JSObject();
        result.put("configured",ArbreService.configured(getContext()));
        result.put("url",ArbreService.prefs(getContext()).getString("url",""));
        result.put("notifications",ArbreNotifications.enabled(getContext()));
        return result;
    }
    @PluginMethod public void connectionInfo(PluginCall call){ArbreNotifications.schedule(getContext());call.resolve(info());}
    @PluginMethod public void configure(PluginCall call){
        final String url=call.getString("url","");
        final String entered=call.getString("token","");
        executor.execute(()->{
            try{
                SharedPreferences p=ArbreService.prefs(getContext());
                String token=entered.isEmpty()&&url.equals(p.getString("url",""))?p.getString("token",""):entered;
                JSONObject data=ArbreService.request(url,token,"snapshot",null);
                if(data.optJSONObject("state")==null||data.optJSONObject("params")==null||data.optJSONArray("waterings")==null||data.optJSONArray("weather")==null||data.optJSONArray("analyses")==null)throw new Exception("Ce service ne renvoie pas le schéma Arbre-agent.");
                if(!p.edit().putString("url",url).putString("token",token).commit())throw new Exception("Impossible d’enregistrer la connexion.");
                ArbreNotifications.schedule(getContext());
                call.resolve(info());
            }catch(Exception e){call.reject(safe(e));}
        });
    }
    @PluginMethod public void disconnect(PluginCall call){
        executor.execute(()->{
            ArbreService.prefs(getContext()).edit().remove("url").remove("token").remove("notifications").apply();
            ArbreNotifications.schedule(getContext());ArbreNotifications.clear(getContext());call.resolve(info());
        });
    }
    @PluginMethod public void snapshot(PluginCall call){
        executor.execute(()->{
            try {
                JSONObject data=ArbreService.request(getContext(),"snapshot",null);
                ArbreNotifications.check(getContext(),data);
                call.resolve(new JSObject(data.toString()));
            }catch(Exception e){call.reject(safe(e));}
        });
    }
    @PluginMethod public void mutate(PluginCall call){
        executor.execute(()->{
            try{
                JSONObject data=ArbreService.request(getContext(),"mutate",call.getData());
                ArbreNotifications.clear(getContext());
                call.resolve(new JSObject(data.toString()));
            }catch(Exception e){call.reject(safe(e));}
        });
    }
    @PluginMethod public void publicCsv(PluginCall call){
        executor.execute(()->{
            try{JSObject out=new JSObject();out.put("text",ArbreService.publicCsv(call.getString("url","")));call.resolve(out);}
            catch(Exception e){call.reject(safe(e));}
        });
    }
    @PluginMethod public void setNotifications(PluginCall call){
        if(!Boolean.TRUE.equals(call.getBoolean("enabled",false))){setEnabled(false);call.resolve(info());return;}
        if(!ArbreService.configured(getContext())){call.reject("Connecte d’abord le service Google Sheets.");return;}
        if(Build.VERSION.SDK_INT>=33&&getPermissionState("notifications")!=PermissionState.GRANTED){
            requestPermissionForAlias("notifications",call,"notificationPermission");return;
        }
        setEnabled(true);call.resolve(info());
    }
    @PermissionCallback private void notificationPermission(PluginCall call){
        setEnabled(getPermissionState("notifications")==PermissionState.GRANTED);call.resolve(info());
    }
    private void setEnabled(boolean enabled){
        ArbreService.prefs(getContext()).edit().putBoolean("notifications",enabled).apply();
        ArbreNotifications.schedule(getContext());if(!enabled)ArbreNotifications.clear(getContext());
    }
    // Raw network exceptions can contain URLs; never expose tokens or redirect URLs.
    private String safe(Exception e){
        if(e instanceof java.io.IOException)return "Connexion au service Google impossible.";
        return e.getMessage()==null?"Erreur de connexion.":e.getMessage();
    }
    @Override protected void handleOnDestroy(){executor.shutdownNow();super.handleOnDestroy();}
}
