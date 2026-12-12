package app.daybook.local;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_OPEN_ITEM_ID = "veriday_open_item_id";
    public static final String EXTRA_OPEN_OCC_DATE = "veriday_open_occ_date";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DayBookWidgetPlugin.class);
        super.onCreate(savedInstanceState);
        handleIncomingIntent(getIntent(), false);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent, true);
    }

    @SuppressWarnings("deprecation")
    private void handleIncomingIntent(Intent intent, boolean notifyWebView) {
        if (intent == null) return;
        String action = intent.getAction();

        // 1. Tap on a specific urgent task row in the 4x2 widget -> jump straight to that item
        String openItemId = intent.getStringExtra(EXTRA_OPEN_ITEM_ID);
        if (openItemId != null && !openItemId.isEmpty()) {
            try {
                JSONObject launch = new JSONObject();
                launch.put("action", "open_item");
                launch.put("itemId", openItemId);
                launch.put("occurrenceDate", intent.getStringExtra(EXTRA_OPEN_OCC_DATE));
                getSharedPreferences(DayBookWidgetPlugin.PREFS_NAME, Context.MODE_PRIVATE)
                    .edit()
                    .putString(DayBookWidgetPlugin.KEY_LAUNCH_ACTION, launch.toString())
                    .apply();
                if (notifyWebView) {
                    dispatchWindowEvent("veridayLaunchAction");
                }
            } catch (Exception ignored) {
            }
            intent.removeExtra(EXTRA_OPEN_ITEM_ID);
            return;
        }

        // 2. Android System Share Sheet ("分享到 派序"): notes, AI Q&A snippets, screenshots, voice clips
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            try {
                JSONObject shared = new JSONObject();
                String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if (text != null && !text.trim().isEmpty()) {
                    shared.put("text", text);
                }
                if (subject != null && !subject.trim().isEmpty()) {
                    shared.put("subject", subject);
                }

                JSONArray savedFiles = new JSONArray();
                if (Intent.ACTION_SEND.equals(action)) {
                    Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                    if (streamUri != null) {
                        JSONObject copied = copySharedUriToPrivateFile(streamUri, intent.getType());
                        if (copied != null) savedFiles.put(copied);
                    }
                } else {
                    ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if (uris != null) {
                        for (Uri u : uris) {
                            if (u == null) continue;
                            JSONObject copied = copySharedUriToPrivateFile(u, intent.getType());
                            if (copied != null) savedFiles.put(copied);
                        }
                    }
                }
                shared.put("files", savedFiles);

                if (shared.has("text") || shared.has("subject") || savedFiles.length() > 0) {
                    SharedPreferences prefs = getSharedPreferences(
                        DayBookWidgetPlugin.PREFS_NAME,
                        Context.MODE_PRIVATE
                    );
                    prefs.edit()
                        .putString(DayBookWidgetPlugin.KEY_SHARED_CONTENT, shared.toString())
                        .apply();
                    if (notifyWebView) {
                        dispatchWindowEvent("veridayShareReceived");
                    }
                }
            } catch (Exception ignored) {
                // Ignore malformed share intents
            }
        }
    }

    private JSONObject copySharedUriToPrivateFile(Uri uri, String fallbackMime) {
        try {
            ContentResolver cr = getContentResolver();
            String mime = cr.getType(uri);
            if (mime == null || mime.trim().isEmpty()) {
                mime = (fallbackMime != null && !fallbackMime.equals("*/*"))
                    ? fallbackMime
                    : "application/octet-stream";
            }
            String filename = queryDisplayName(cr, uri);
            if (filename == null || filename.trim().isEmpty()) {
                String ext = mime.startsWith("image/")
                    ? ".png"
                    : mime.startsWith("audio/")
                        ? ".m4a"
                        : ".bin";
                filename = "shared-" + System.currentTimeMillis() + ext;
            }
            File dir = new File(getFilesDir(), "pending_shared");
            if (!dir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
            }
            File target = new File(dir, System.currentTimeMillis() + "-" + filename.replaceAll("[^a-zA-Z0-9._\\-\\u4e00-\\u9fa5]", "_"));
            try (InputStream is = cr.openInputStream(uri);
                 FileOutputStream fos = new FileOutputStream(target)) {
                if (is == null) return null;
                byte[] buf = new byte[8192];
                int n;
                long total = 0L;
                final long maxBytes = 18L * 1024L * 1024L;
                while ((n = is.read(buf)) != -1) {
                    total += n;
                    if (total > maxBytes) break;
                    fos.write(buf, 0, n);
                }
            }
            JSONObject obj = new JSONObject();
            obj.put("path", target.getAbsolutePath());
            obj.put("filename", filename);
            obj.put("mimeType", mime);
            return obj;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String queryDisplayName(ContentResolver cr, Uri uri) {
        try (Cursor cursor = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private void dispatchWindowEvent(String eventName) {
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new Event('" + eventName + "'));",
                    null
                )
            );
        }
    }
}
