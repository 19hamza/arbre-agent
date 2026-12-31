package com.hamza.arbreagent;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

/** Only the explicitly configured Google script receives the private token. */
final class ArbreService {
    static final String PREFS = "arbre_private";
    private static final Pattern ENDPOINT = Pattern.compile("^https://script\\.google\\.com/macros/s/[A-Za-z0-9_-]+/exec$");
    private static final Pattern CSV = Pattern.compile("^https://docs\\.google\\.com/spreadsheets/d/1H0vvCziLOWqGgwDHTeMSpz_m3P_ymRF7oADWpZPuyDw/export\\?format=csv&gid=(0|101|103|104|105)&t=[0-9]+$");
    static SharedPreferences prefs(Context context) { return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    static boolean configured(Context context) {
        return !prefs(context).getString("url", "").isEmpty() && !prefs(context).getString("token", "").isEmpty();
    }
    static boolean validEndpoint(String url) { return url != null && ENDPOINT.matcher(url).matches(); }
    static JSONObject request(Context context, String action, JSONObject payload) throws Exception {
        SharedPreferences p = prefs(context);
        return request(p.getString("url", ""), p.getString("token", ""), action, payload);
    }
    static JSONObject request(String url, String token, String action, JSONObject payload) throws Exception {
        if (!validEndpoint(url) || token == null || token.length() < 32 || token.length() > 512) {
            throw new IllegalArgumentException("URL Apps Script ou clé d’accès invalide.");
        }
        JSONObject body = new JSONObject();
        body.put("action", action); body.put("token", token);
        if (payload != null) body.put("payload", payload);
        String raw = transfer(url, body.toString());
        JSONObject envelope;
        try { envelope = new JSONObject(raw); }
        catch (Exception e) { throw new Exception("Le service n’a pas renvoyé du JSON. Vérifie le déploiement Apps Script."); }
        if (!envelope.optBoolean("ok")) throw new Exception(envelope.optString("error", "Accès au service refusé."));
        JSONObject data = envelope.optJSONObject("data");
        if (data == null) throw new Exception("Réponse du service incomplète.");
        return data;
    }
    static String publicCsv(String url) throws Exception {
        if (url == null || !CSV.matcher(url).matches()) throw new IllegalArgumentException("URL de feuille invalide.");
        String data = transfer(url, null);
        if (data.trim().startsWith("<")) throw new Exception("Le fichier public n’est pas accessible.");
        return data;
    }
    private static boolean acceptedHost(URL u) {
        String host = u.getHost().toLowerCase(java.util.Locale.ROOT);
        return "https".equals(u.getProtocol()) && u.getUserInfo() == null &&
            (u.getPort() == -1 || u.getPort() == 443) &&
            (host.equals("docs.google.com") || host.equals("script.google.com") || host.endsWith(".googleusercontent.com"));
    }
    private static String transfer(String address, String postBody) throws Exception {
        URL url = new URL(address);
        String body = postBody;
        for (int i=0; i<5; i++) {
            if (!acceptedHost(url)) throw new Exception("Redirection Google non autorisée.");
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            try {
                conn.setConnectTimeout(15000); conn.setReadTimeout(25000);
                conn.setUseCaches(false); conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Accept", "application/json, text/csv, text/plain");
                conn.setRequestProperty("Cache-Control", "no-cache, no-store");
                if (body != null) {
                    conn.setRequestMethod("POST"); conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type","application/json; charset=utf-8");
                    byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                    conn.setFixedLengthStreamingMode(bytes.length);
                    try(OutputStream stream=conn.getOutputStream()){stream.write(bytes);}
                }
                int status = conn.getResponseCode();
                if (status==301 || status==302 || status==303 || status==307 || status==308) {
                    String location = conn.getHeaderField("Location");
                    if (location==null || (body!=null && (status==307 || status==308))) throw new Exception("Redirection non prise en charge.");
                    // Apps Script ContentService redirects to a one-time read-only URL.
                    // Never resend an authorization token to a redirected endpoint.
                    url = new URL(url, location); body=null; continue;
                }
                if (status < 200 || status >= 300) throw new Exception("Service Google indisponible (HTTP "+status+").");
                try(InputStream input=conn.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
                    byte[] buffer=new byte[8192];int n;
                    while((n=input.read(buffer))!=-1) {
                        if(out.size()+n>6*1024*1024)throw new Exception("Réponse trop volumineuse.");
                        out.write(buffer,0,n);
                    }
                    return new String(out.toByteArray(),StandardCharsets.UTF_8);
                }
            } finally {conn.disconnect();}
        }
        throw new Exception("Trop de redirections.");
    }
}
