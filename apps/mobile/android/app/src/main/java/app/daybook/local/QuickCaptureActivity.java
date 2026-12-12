package app.daybook.local;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.View;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.DataOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Lightweight translucent floating bottom-sheet overlay launched directly from the 4x2 desktop widget.
 * Zero login, zero main-app startup wait: starts recording immediately, optionally calls configured AI
 * (server proxy or direct Gemini / OpenAI-compatible API), updates the 4x2 widget, and returns straight
 * to the phone home screen. Always saves offline audio/text safely if network or AI is unavailable.
 */
public class QuickCaptureActivity extends AppCompatActivity {
    public static final String EXTRA_AUTO_VOICE = "extra_auto_voice";
    private static final int REQ_RECORD_AUDIO = 3011;

    private TextView statusText;
    private TextView micBtn;
    private TextView saveBtn;
    private EditText inputBox;

    private MediaRecorder recorder = null;
    private File recordedFile = null;
    private boolean isRecording = false;
    private boolean isBusy = false;
    private long recordStartMs = 0L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            if (!isRecording) return;
            long sec = Math.max(0L, (System.currentTimeMillis() - recordStartMs) / 1000L);
            String formatted = String.format(Locale.US, "%02d:%02d", sec / 60, sec % 60);
            statusText.setText("正在聆听 " + formatted + " · 说完点击下方完成");
            micBtn.setText("■  完成录音并智能归类  " + formatted);
            mainHandler.postDelayed(this, 300);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_quick_capture);

        View backdrop = findViewById(R.id.capture_backdrop);
        View closeBtn = findViewById(R.id.capture_close);
        View openAppBtn = findViewById(R.id.capture_open_app_btn);
        statusText = findViewById(R.id.capture_status_text);
        micBtn = findViewById(R.id.capture_mic_btn);
        saveBtn = findViewById(R.id.capture_save_btn);
        inputBox = findViewById(R.id.capture_input);

        backdrop.setOnClickListener(v -> cancelAndFinish());
        closeBtn.setOnClickListener(v -> cancelAndFinish());

        openAppBtn.setOnClickListener(v -> {
            stopAndDiscardRecorder();
            Intent launch = new Intent(this, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(launch);
            finish();
        });

        micBtn.setOnClickListener(v -> {
            if (isBusy) return;
            if (isRecording) {
                finishRecordingAndCommit();
            } else {
                ensurePermissionAndStartRecording();
            }
        });

        saveBtn.setOnClickListener(v -> {
            if (isBusy) return;
            if (isRecording) {
                finishRecordingAndCommit();
                return;
            }
            String text = inputBox.getText() != null ? inputBox.getText().toString().trim() : "";
            if (text.isEmpty() && (recordedFile == null || !recordedFile.exists())) {
                Toast.makeText(this, "请先说话或输入待办内容", Toast.LENGTH_SHORT).show();
                return;
            }
            commitCaptureAsync(text, recordedFile);
        });

        if (getIntent().getBooleanExtra(EXTRA_AUTO_VOICE, true)) {
            ensurePermissionAndStartRecording();
        }
    }

    private void ensurePermissionAndStartRecording() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED) {
            startVoiceRecording();
        } else {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.RECORD_AUDIO },
                REQ_RECORD_AUDIO
            );
        }
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO) {
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startVoiceRecording();
            } else {
                statusText.setText("未授权麦克风，可直接在下方打字或用键盘语音输入");
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void startVoiceRecording() {
        stopAndDiscardRecorder();
        try {
            File dir = new File(getFilesDir(), "pending_audio");
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            recordedFile = new File(dir, "cap-" + System.currentTimeMillis() + ".m4a");
            MediaRecorder rec = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new MediaRecorder(this)
                : new MediaRecorder();
            rec.setAudioSource(MediaRecorder.AudioSource.MIC);
            rec.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            rec.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            rec.setAudioSamplingRate(16000);
            rec.setAudioEncodingBitRate(64000);
            rec.setOutputFile(recordedFile.getAbsolutePath());
            rec.prepare();
            rec.start();

            recorder = rec;
            isRecording = true;
            recordStartMs = System.currentTimeMillis();
            micBtn.setBackgroundResource(R.drawable.capture_btn_stop_bg);
            mainHandler.post(tickRunnable);
        } catch (Exception e) {
            stopAndDiscardRecorder();
            statusText.setText("无法开启录音，请直接在下方输入待办");
        }
    }

    private void finishRecordingAndCommit() {
        isRecording = false;
        mainHandler.removeCallbacks(tickRunnable);
        File savedAudio = recordedFile;
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
                // Short clip stop exception
            }
            try {
                recorder.reset();
                recorder.release();
            } catch (Exception ignored) {
            }
            recorder = null;
        }
        if (savedAudio != null && (!savedAudio.exists() || savedAudio.length() == 0)) {
            //noinspection ResultOfMethodCallIgnored
            savedAudio.delete();
            savedAudio = null;
            recordedFile = null;
        }
        String text = inputBox.getText() != null ? inputBox.getText().toString().trim() : "";
        if (text.isEmpty() && savedAudio == null) {
            micBtn.setBackgroundResource(R.drawable.widget_voice_btn_bg);
            micBtn.setText("🎙  点击开始说话");
            statusText.setText("录音时间太短，请重试或直接打字");
            return;
        }
        commitCaptureAsync(text, savedAudio);
    }

    private void commitCaptureAsync(String userText, File audioFile) {
        isBusy = true;
        micBtn.setEnabled(false);
        saveBtn.setEnabled(false);
        micBtn.setBackgroundResource(R.drawable.widget_voice_btn_bg);
        micBtn.setText("⏳  正在智能识别并保存...");
        statusText.setText("正在归类至收件箱 / 今日 / 周期...");

        final Context appCtx = getApplicationContext();
        executor.execute(() -> {
            String todayStr = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
            String nowIso = getUtcIsoNow();
            JSONObject parsedResult = null;
            String finalTranscript = userText;

            try {
                SharedPreferences prefs = appCtx.getSharedPreferences(
                    DayBookWidgetPlugin.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                String aiCfgRaw = prefs.getString(DayBookWidgetPlugin.KEY_AI_CONFIG, "{}");
                JSONObject aiCfg = new JSONObject(aiCfgRaw);
                parsedResult = tryAnalyzeOnline(aiCfg, userText, audioFile, todayStr);
                if (parsedResult != null) {
                    String t = parsedResult.optString("transcript", "");
                    if (!t.isEmpty()) finalTranscript = t;
                }
            } catch (Exception ignored) {
                // Offline or unconfigured AI -> fall through to local save cleanly
            }

            // Persist into pending_captures queue so MainActivity imports & syncs on next resume
            String toastText;
            try {
                SharedPreferences prefs = appCtx.getSharedPreferences(
                    DayBookWidgetPlugin.PREFS_NAME,
                    Context.MODE_PRIVATE
                );
                JSONArray pending = new JSONArray(
                    prefs.getString(DayBookWidgetPlugin.KEY_PENDING_CAPTURES, "[]")
                );
                JSONObject entry = new JSONObject();
                String capId = "cap_" + System.currentTimeMillis();
                entry.put("id", capId);
                entry.put("text", finalTranscript);
                if (audioFile != null && audioFile.exists()) {
                    entry.put("audioPath", audioFile.getAbsolutePath());
                    entry.put("audioMime", "audio/mp4");
                    entry.put("audioFilename", audioFile.getName());
                }
                if (parsedResult != null) {
                    entry.put("parsedJson", parsedResult.toString());
                }
                entry.put("createdAt", nowIso);
                pending.put(entry);

                // Immediately reflect new urgent/today task on the 4x2 desktop widget!
                String previewTitle = derivePreviewTitle(parsedResult, finalTranscript);
                String bucket = parsedResult != null ? parsedResult.optString("bucket", "") : "";
                String dateVal = parsedResult != null ? parsedResult.optString("date", "") : "";
                boolean isTodayPreview =
                    "dated".equals(bucket) && (todayStr.equals(dateVal) || dateVal.isEmpty())
                        || finalTranscript.contains("今天")
                        || finalTranscript.contains("今日")
                        || finalTranscript.contains("马上");

                String payloadRaw = prefs.getString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, "{}");
                JSONObject payload = new JSONObject(payloadRaw);
                JSONArray items = payload.optJSONArray("items");
                if (items == null) items = new JSONArray();
                if (isTodayPreview || items.length() == 0) {
                    JSONObject wItem = new JSONObject();
                    wItem.put("id", capId);
                    wItem.put("title", previewTitle);
                    wItem.put("tagColor", "#0E8B67");
                    wItem.put("urgencyLabel", isTodayPreview ? "今日" : ("recurring".equals(bucket) ? "周期" : "新速记"));
                    wItem.put("urgencyTone", isTodayPreview ? "accent" : "amber");
                    wItem.put("isOverdue", false);
                    wItem.put("isRecurring", "recurring".equals(bucket));
                    wItem.put("occurrenceDate", todayStr);

                    JSONArray updated = new JSONArray();
                    updated.put(wItem);
                    for (int i = 0; i < items.length() && i < 10; i++) {
                        updated.put(items.optJSONObject(i));
                    }
                    payload.put("items", updated);
                    payload.put("totalPending", payload.optInt("totalPending", items.length()) + 1);
                }

                prefs.edit()
                    .putString(DayBookWidgetPlugin.KEY_PENDING_CAPTURES, pending.toString())
                    .putString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, payload.toString())
                    .apply();

                TodayWidgetProvider.refreshAllWidgets(appCtx);

                if (parsedResult != null) {
                    String bLabel = "recurring".equals(bucket)
                        ? "周期"
                        : ("dated".equals(bucket) ? (todayStr.equals(dateVal) ? "今日" : dateVal) : "收件箱");
                    toastText = "✓ 已记入「" + bLabel + "」：" + previewTitle;
                } else if (audioFile != null && finalTranscript.isEmpty()) {
                    toastText = "✓ 已保存原声录音到派序收件箱";
                } else {
                    toastText = "✓ 已记入派序：" + previewTitle;
                }
            } catch (Exception e) {
                toastText = "已保存到本地队列";
            }

            final String finalMsg = toastText;
            mainHandler.post(() -> {
                Toast.makeText(appCtx, finalMsg, Toast.LENGTH_SHORT).show();
                finish();
            });
        });
    }

    private JSONObject tryAnalyzeOnline(
        JSONObject cfg,
        String userText,
        File audioFile,
        String todayStr
    ) throws Exception {
        String mode = cfg.optString("aiMode", "auto");
        if ("local".equals(mode)) return null;

        String audioBase64 = null;
        if (audioFile != null && audioFile.exists() && audioFile.length() > 0) {
            audioBase64 = Base64.encodeToString(
                DayBookWidgetPlugin.readFileBytes(audioFile),
                Base64.NO_WRAP
            );
        }

        // 1. Try Private Sync Server AI Proxy if configured
        String serverUrl = cfg.optString("syncServerUrl", "").trim();
        if (!serverUrl.isEmpty() && ("auto".equals(mode) || "server".equals(mode))) {
            try {
                String base = serverUrl.replaceAll("/+$", "");
                JSONObject reqBody = new JSONObject();
                if (!userText.isEmpty()) reqBody.put("text", userText);
                if (audioBase64 != null) {
                    reqBody.put("audioBase64", audioBase64);
                    reqBody.put("audioMime", "audio/mp4");
                }
                reqBody.put("today", todayStr);
                String authToken = cfg.optString("syncAuthToken", "").trim();
                String respStr = postJson(base + "/api/ai/parse-capture", reqBody.toString(), authToken);
                if (respStr != null) {
                    JSONObject resp = new JSONObject(respStr);
                    if (resp.optBoolean("ok", false) && !resp.optBoolean("fallback", true)) {
                        JSONObject parsed = resp.optJSONObject("parsed");
                        if (parsed != null) {
                            JSONObject normalized = new JSONObject();
                            normalized.put("transcript", resp.optString("transcript", userText));
                            normalized.put("bucket", parsed.optString("bucket", "inbox"));
                            normalized.put("title", parsed.optString("title", ""));
                            normalized.put("date", parsed.isNull("dueDate") ? JSONObject.NULL : parsed.optString("dueDate"));
                            normalized.put("priority", parsed.optString("priority", "none"));
                            normalized.put("assignee", parsed.isNull("assignee") ? JSONObject.NULL : parsed.optString("assignee"));
                            normalized.put("areaId", parsed.isNull("areaId") ? JSONObject.NULL : parsed.optString("areaId"));
                            normalized.put("projectId", parsed.isNull("projectId") ? JSONObject.NULL : parsed.optString("projectId"));
                            normalized.put("notes", parsed.optString("notesMd", ""));
                            normalized.put("recurrence", parsed.isNull("recurrence") ? JSONObject.NULL : parsed.optJSONObject("recurrence"));
                            return normalized;
                        }
                    }
                }
            } catch (Exception ignored) {
                // Fall through to direct API
            }
        }

        // 2. Try Direct AI API if API Key is configured
        String apiKey = cfg.optString("aiApiKey", "").trim();
        if (apiKey.isEmpty() || "server".equals(mode)) return null;

        String provider = cfg.optString("aiProvider", "openai_compat");
        String systemPrompt = buildMinimalPrompt(todayStr, cfg.optJSONArray("areas"));

        if ("gemini".equals(provider)) {
            String base = cfg.optString("aiBaseUrl", "").trim();
            if (base.isEmpty()) base = "https://generativelanguage.googleapis.com/v1beta";
            base = base.replaceAll("/+$", "");
            String model = cfg.optString("aiChatModel", "").trim();
            if (model.isEmpty()) model = "gemini-2.5-flash";

            JSONArray parts = new JSONArray();
            if (audioBase64 != null) {
                JSONObject inline = new JSONObject();
                inline.put("mime_type", "audio/mp4");
                inline.put("data", audioBase64);
                JSONObject audioPart = new JSONObject();
                audioPart.put("inline_data", inline);
                parts.put(audioPart);
            }
            JSONObject textPart = new JSONObject();
            textPart.put(
                "text",
                userText.isEmpty()
                    ? "请先准确听写这段中文语音，再严格按 JSON 返回。"
                    : ("用户输入：" + userText + "\n请结合音频（如有）严格按 JSON 返回。")
            );
            parts.put(textPart);

            JSONObject payload = new JSONObject();
            payload.put(
                "system_instruction",
                new JSONObject().put("parts", new JSONArray().put(new JSONObject().put("text", systemPrompt)))
            );
            payload.put(
                "contents",
                new JSONArray().put(new JSONObject().put("role", "user").put("parts", parts))
            );
            payload.put(
                "generationConfig",
                new JSONObject().put("temperature", 0.1).put("responseMimeType", "application/json")
            );

            String url = base + "/models/" + model + ":generateContent?key=" + apiKey;
            String respStr = postJson(url, payload.toString(), null);
            if (respStr == null) return null;
            JSONObject resp = new JSONObject(respStr);
            String content = resp.getJSONArray("candidates")
                .getJSONObject(0)
                .getJSONObject("content")
                .getJSONArray("parts")
                .getJSONObject(0)
                .getString("text");
            return extractJsonObject(content);
        }

        // OpenAI-compatible (SiliconFlow / DashScope / DeepSeek / OpenAI)
        String base = cfg.optString("aiBaseUrl", "").trim();
        if (base.isEmpty()) base = "https://api.siliconflow.cn/v1";
        base = base.replaceAll("/+$", "");

        String transcript = userText;
        String asrModel = cfg.optString("aiAsrModel", "").trim();
        if (audioFile != null && audioFile.exists() && !asrModel.isEmpty()) {
            String asrResp = postMultipartAudio(base + "/audio/transcriptions", apiKey, asrModel, audioFile);
            if (asrResp != null) {
                String spoken = new JSONObject(asrResp).optString("text", "").trim();
                if (!spoken.isEmpty()) {
                    transcript = transcript.isEmpty() ? spoken : (spoken + "（" + transcript + "）");
                }
            }
        }
        if (transcript.isEmpty()) return null;

        String chatModel = cfg.optString("aiChatModel", "").trim();
        if (chatModel.isEmpty()) chatModel = "Qwen/Qwen2.5-7B-Instruct";

        JSONArray messages = new JSONArray();
        messages.put(new JSONObject().put("role", "system").put("content", systemPrompt));
        messages.put(new JSONObject().put("role", "user").put("content", transcript));
        JSONObject chatBody = new JSONObject();
        chatBody.put("model", chatModel);
        chatBody.put("temperature", 0.1);
        chatBody.put("messages", messages);

        String chatResp = postJson(base + "/chat/completions", chatBody.toString(), apiKey);
        if (chatResp == null) return null;
        String content = new JSONObject(chatResp)
            .getJSONArray("choices")
            .getJSONObject(0)
            .getJSONObject("message")
            .getString("content");
        JSONObject extracted = extractJsonObject(content);
        if (extracted != null && extracted.optString("transcript", "").isEmpty()) {
            extracted.put("transcript", transcript);
        }
        return extracted;
    }

    private String buildMinimalPrompt(String todayStr, JSONArray areas) {
        StringBuilder sb = new StringBuilder();
        sb.append("你是派序待办助手。今天是 ").append(todayStr).append("。请仅输出严格 JSON：");
        sb.append("{\"transcript\":\"原话\",\"bucket\":\"inbox|dated|recurring\",\"title\":\"简洁标题\",\"date\":\"YYYY-MM-DD或null\",\"priority\":\"none|low|medium|high\",\"assignee\":\"交办人或null\",\"areaId\":\"匹配领域id或null\",\"notes\":\"补充\",\"recurrence\":null或{\"mode\":\"fixed_solar|after_completion|fixed_lunar\",\"freq\":\"daily|weekly|monthly|yearly\",\"interval\":1,\"byWeekday\":[1,3,5],\"dayOfMonth\":1,\"monthlyKind\":\"day_of_month|nth_workday|nth_restday|nth_weekday\",\"monthlyNth\":1,\"monthlyWeekday\":1,\"unit\":\"day|week|month\",\"lunarMonth\":8,\"lunarDay\":15}}。");
        sb.append("无明确日期归inbox，今天或具体日期归dated，周期任务归recurring。");
        if (areas != null && areas.length() > 0) {
            sb.append("可用领域：");
            for (int i = 0; i < areas.length(); i++) {
                JSONObject a = areas.optJSONObject(i);
                if (a != null) {
                    sb.append(a.optString("id")).append(":").append(a.optString("name")).append(",");
                }
            }
        }
        return sb.toString();
    }

    private JSONObject extractJsonObject(String raw) {
        if (raw == null) return null;
        int s = raw.indexOf('{');
        int e = raw.lastIndexOf('}');
        if (s < 0 || e <= s) return null;
        try {
            return new JSONObject(raw.substring(s, e + 1));
        } catch (Exception ignored) {
            return null;
        }
    }

    private String postJson(String urlStr, String jsonBody, String bearerToken) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(12000);
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
        if (bearerToken != null && !bearerToken.isEmpty()) {
            conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
        }
        try (OutputStream os = conn.getOutputStream()) {
            os.write(jsonBody.getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        if (is == null) return null;
        String body = readStream(is);
        conn.disconnect();
        return (code >= 200 && code < 300) ? body : null;
    }

    private String postMultipartAudio(
        String urlStr,
        String bearerToken,
        String model,
        File audioFile
    ) throws Exception {
        String boundary = "----VeridayBoundary" + System.currentTimeMillis();
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(12000);
        conn.setRequestMethod("POST");
        conn.setDoOutput(true);
        conn.setRequestProperty("Authorization", "Bearer " + bearerToken);
        conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);

        byte[] audioBytes = DayBookWidgetPlugin.readFileBytes(audioFile);
        try (DataOutputStream dos = new DataOutputStream(conn.getOutputStream())) {
            dos.writeBytes("--" + boundary + "\r\n");
            dos.writeBytes("Content-Disposition: form-data; name=\"model\"\r\n\r\n");
            dos.write(model.getBytes(StandardCharsets.UTF_8));
            dos.writeBytes("\r\n");

            dos.writeBytes("--" + boundary + "\r\n");
            dos.writeBytes(
                "Content-Disposition: form-data; name=\"file\"; filename=\"" + audioFile.getName() + "\"\r\n"
            );
            dos.writeBytes("Content-Type: audio/mp4\r\n\r\n");
            dos.write(audioBytes);
            dos.writeBytes("\r\n--" + boundary + "--\r\n");
            dos.flush();
        }
        int code = conn.getResponseCode();
        InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        if (is == null) return null;
        String body = readStream(is);
        conn.disconnect();
        return (code >= 200 && code < 300) ? body : null;
    }

    private String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append('\n');
            }
        }
        return sb.toString();
    }

    private String derivePreviewTitle(JSONObject parsed, String text) {
        if (parsed != null) {
            String t = parsed.optString("title", "").trim();
            if (!t.isEmpty()) return t;
        }
        if (text != null && !text.trim().isEmpty()) {
            String s = text.trim();
            return s.length() > 26 ? s.substring(0, 26) + "…" : s;
        }
        String hhmm = new SimpleDateFormat("HH:mm", Locale.US).format(new Date());
        return "🎙 语音速记 " + hhmm;
    }

    private String getUtcIsoNow() {
        SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        iso.setTimeZone(TimeZone.getTimeZone("UTC"));
        return iso.format(new Date());
    }

    private void stopAndDiscardRecorder() {
        isRecording = false;
        mainHandler.removeCallbacks(tickRunnable);
        if (recorder != null) {
            try {
                recorder.stop();
            } catch (Exception ignored) {
            }
            try {
                recorder.reset();
                recorder.release();
            } catch (Exception ignored) {
            }
            recorder = null;
        }
        if (recordedFile != null && recordedFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            recordedFile.delete();
        }
        recordedFile = null;
    }

    private void cancelAndFinish() {
        if (isBusy) return;
        stopAndDiscardRecorder();
        finish();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        mainHandler.removeCallbacks(tickRunnable);
        if (isRecording) {
            stopAndDiscardRecorder();
        }
        executor.shutdown();
    }
}
