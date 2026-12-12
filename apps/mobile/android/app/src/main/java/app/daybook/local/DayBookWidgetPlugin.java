package app.daybook.local;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name = "DayBookWidget")
public class DayBookWidgetPlugin extends Plugin {
    public static final String PREFS_NAME = "daybook_widget_prefs";
    public static final String KEY_WIDGET_PAYLOAD = "widget_payload";
    public static final String KEY_PENDING_CHECKS = "pending_checks";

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
}
