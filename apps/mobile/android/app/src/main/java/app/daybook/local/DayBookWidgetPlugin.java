package app.daybook.local;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "DayBookWidget",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class DayBookWidgetPlugin extends Plugin {
    public static final String PREFS_NAME = "daybook_widget_prefs";
    public static final String KEY_WIDGET_PAYLOAD = "widget_payload";
    public static final String KEY_PENDING_CHECKS = "pending_checks";
    public static final String KEY_PENDING_CAPTURES = "pending_captures";
    public static final String KEY_AI_CONFIG = "ai_config";
    public static final String KEY_SHARED_CONTENT = "shared_content";
    public static final String KEY_LAUNCH_ACTION = "launch_action";

    private MediaRecorder activeRecorder = null;
    private File activeAudioFile = null;
    private long recordingStartMs = 0L;

    @PluginMethod
    public void updateWidgetData(PluginCall call) {
        String json = call.getString("json", "{}");
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_WIDGET_PAYLOAD, json).apply();
        TodayWidgetProvider.refreshAllWidgets(ctx);
        call.resolve();
    }

    @PluginMethod
    public void saveAiConfig(PluginCall call) {
        String json = call.getString("json", "{}");
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_AI_CONFIG, json).apply();
        call.resolve();
    }

    @PluginMethod
    public void consumePendingChecks(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_PENDING_CHECKS, "[]");
        prefs.edit().putString(KEY_PENDING_CHECKS, "[]").apply();

        JSArray arr = new JSArray();
        try {
            JSONArray parsed = new JSONArray(raw);
            for (int i = 0; i < parsed.length(); i++) {
                JSONObject obj = parsed.optJSONObject(i);
                if (obj != null) {
                    arr.put(JSObject.fromJSONObject(obj));
                }
            }
        } catch (JSONException ignored) {
            // Return empty array if malformed
        }

        JSObject result = new JSObject();
        result.put("checks", arr);
        call.resolve(result);
    }

    @PluginMethod
    public void consumePendingCaptures(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_PENDING_CAPTURES, "[]");
        prefs.edit().putString(KEY_PENDING_CAPTURES, "[]").apply();

        JSArray arr = new JSArray();
        try {
            JSONArray parsed = new JSONArray(raw);
            for (int i = 0; i < parsed.length(); i++) {
                JSONObject obj = parsed.optJSONObject(i);
                if (obj == null) continue;
                String audioPath = obj.optString("audioPath", "");
                if (!audioPath.isEmpty()) {
                    File f = new File(audioPath);
                    if (f.exists() && f.isFile()) {
                        try {
                            byte[] bytes = readFileBytes(f);
                            obj.put("audioBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                            if (obj.optString("audioFilename", "").isEmpty()) {
                                obj.put("audioFilename", f.getName());
                            }
                            if (obj.optString("audioMime", "").isEmpty()) {
                                obj.put("audioMime", "audio/mp4");
                            }
                        } catch (IOException ignored) {
                            // Skip unreadable temp audio
                        }
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                    obj.remove("audioPath");
                }
                arr.put(JSObject.fromJSONObject(obj));
            }
        } catch (JSONException ignored) {
            // Return empty array
        }

        JSObject result = new JSObject();
        result.put("captures", arr);
        call.resolve(result);
    }

    @PluginMethod
    public void consumeSharedContent(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_SHARED_CONTENT, "");
        prefs.edit().remove(KEY_SHARED_CONTENT).apply();

        JSObject result = new JSObject();
        if (raw == null || raw.trim().isEmpty()) {
            result.put("shared", JSONObject.NULL);
            call.resolve(result);
            return;
        }

        try {
            JSONObject obj = new JSONObject(raw);
            JSONArray filesIn = obj.optJSONArray("files");
            JSONArray filesOut = new JSONArray();
            if (filesIn != null) {
                for (int i = 0; i < filesIn.length(); i++) {
                    JSONObject fObj = filesIn.optJSONObject(i);
                    if (fObj == null) continue;
                    String path = fObj.optString("path", "");
                    if (path.isEmpty()) continue;
                    File f = new File(path);
                    if (f.exists() && f.isFile()) {
                        try {
                            byte[] bytes = readFileBytes(f);
                            JSONObject outFile = new JSONObject();
                            outFile.put("filename", fObj.optString("filename", f.getName()));
                            outFile.put("mimeType", fObj.optString("mimeType", "application/octet-stream"));
                            outFile.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
                            filesOut.put(outFile);
                        } catch (IOException ignored) {
                            // Skip unreadable file
                        }
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            obj.put("files", filesOut);
            result.put("shared", JSObject.fromJSONObject(obj));
        } catch (JSONException e) {
            result.put("shared", JSONObject.NULL);
        }
        call.resolve(result);
    }

    @PluginMethod
    public void consumeLaunchAction(PluginCall call) {
        Context ctx = getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_LAUNCH_ACTION, "");
        prefs.edit().remove(KEY_LAUNCH_ACTION).apply();

        if (raw == null || raw.trim().isEmpty()) {
            call.resolve(new JSObject());
            return;
        }
        try {
            call.resolve(JSObject.fromJSONObject(new JSONObject(raw)));
        } catch (JSONException e) {
            call.resolve(new JSObject());
        }
    }

    @PluginMethod
    public void startVoiceRecording(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        beginRecordingInternal(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginRecordingInternal(call);
        } else {
            call.reject("未授予麦克风权限，请在系统设置中允许派序录音");
        }
    }

    @SuppressWarnings("deprecation")
    private void beginRecordingInternal(PluginCall call) {
        releaseRecorder(true);
        try {
            File dir = new File(getContext().getCacheDir(), "veriday_voice");
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            activeAudioFile = new File(dir, "voice-" + System.currentTimeMillis() + ".m4a");
            MediaRecorder rec = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new MediaRecorder(getContext())
                : new MediaRecorder();
            rec.setAudioSource(MediaRecorder.AudioSource.MIC);
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            rec.setAudioSamplingRate(16000);
            rec.setAudioEncodingBitRate(64000);
            rec.setOutputFile(activeAudioFile.getAbsolutePath());
            rec.prepare();
            rec.start();
            activeRecorder = rec;
            recordingStartMs = System.currentTimeMillis();

            JSObject ok = new JSObject();
            ok.put("ok", true);
            call.resolve(ok);
        } catch (Exception e) {
            releaseRecorder(true);
            call.reject("启动录音失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void stopVoiceRecording(PluginCall call) {
        if (activeRecorder == null || activeAudioFile == null) {
            call.reject("当前未在录音");
            return;
        }
        long durationMs = Math.max(0L, System.currentTimeMillis() - recordingStartMs);
        File file = activeAudioFile;
        try {
            activeRecorder.stop();
        } catch (Exception ignored) {
            // Very short recording may throw RuntimeException on stop
        }
        releaseRecorder(false);

        if (!file.exists() || file.length() == 0) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            call.reject("录音时间过短，请重试");
            return;
        }
        try {
            byte[] bytes = readFileBytes(file);
            JSObject res = new JSObject();
            res.put("audioBase64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            res.put("mimeType", "audio/mp4");
            res.put("filename", file.getName());
            res.put("durationMs", durationMs);
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            call.resolve(res);
        } catch (IOException e) {
            call.reject("读取录音文件失败：" + e.getMessage());
        }
    }

    @PluginMethod
    public void cancelVoiceRecording(PluginCall call) {
        releaseRecorder(true);
        call.resolve();
    }

    @PluginMethod
    public void shareBackupFile(PluginCall call) {
        String rawName = call.getString("filename", "veriday-backup.json");
        String content = call.getString("content", "");
        if (content == null || content.isEmpty()) {
            call.reject("备份内容为空");
            return;
        }
        String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeName.endsWith(".json")) {
            safeName = safeName + ".json";
        }
        try {
            Context ctx = getContext();
            File dir = new File(ctx.getCacheDir(), "veriday_backups");
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            } else {
                File[] old = dir.listFiles();
                if (old != null) {
                    for (File f : old) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            File outFile = new File(dir, safeName);
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(content.getBytes(StandardCharsets.UTF_8));
            }
            Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", outFile);
            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType("application/json");
            share.putExtra(Intent.EXTRA_STREAM, uri);
            share.putExtra(Intent.EXTRA_SUBJECT, safeName);
            share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            Intent chooser = Intent.createChooser(share, "保存或发送派序完整备份包");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(chooser);

            JSObject res = new JSObject();
            res.put("ok", true);
            res.put("path", outFile.getAbsolutePath());
            call.resolve(res);
        } catch (Exception e) {
            call.reject("导出备份文件失败：" + e.getMessage());
        }
    }

    private void releaseRecorder(boolean deleteFile) {
        if (activeRecorder != null) {
            try {
                activeRecorder.reset();
            } catch (Exception ignored) {
            }
            try {
                activeRecorder.release();
            } catch (Exception ignored) {
            }
            activeRecorder = null;
        }
        if (deleteFile && activeAudioFile != null && activeAudioFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            activeAudioFile.delete();
        }
        if (deleteFile) {
            activeAudioFile = null;
        }
    }

    public static byte[] readFileBytes(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        }
    }
}
