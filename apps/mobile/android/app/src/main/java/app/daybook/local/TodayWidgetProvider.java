package app.daybook.local;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class TodayWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_WIDGET_CHECK = "app.daybook.local.ACTION_WIDGET_CHECK";
    public static final String EXTRA_ITEM_ID = "item_id";
    public static final String EXTRA_OCCURRENCE_DATE = "occurrence_date";
    public static final String EXTRA_OPEN_APP = "open_app";

    public static void refreshAllWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        ComponentName component = new ComponentName(context, TodayWidgetProvider.class);
        int[] ids = manager.getAppWidgetIds(component);
        if (ids == null || ids.length == 0) return;
        for (int id : ids) {
            updateSingleWidget(context, manager, id);
        }
        manager.notifyAppWidgetViewDataChanged(ids, R.id.widget_list);
    }

    private static void updateSingleWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today);

        SharedPreferences prefs = context.getSharedPreferences(
            DayBookWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String payloadStr = prefs.getString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, "{}");
        String dateLabel = "今日手账";
        String lunarLabel = "打开拾光同步最新日程";
        int count = 0;

        try {
            JSONObject obj = new JSONObject(payloadStr);
            dateLabel = obj.optString("dateLabel", dateLabel);
            lunarLabel = obj.optString("lunarLabel", lunarLabel);
            JSONArray items = obj.optJSONArray("items");
            if (items != null) count = items.length();
        } catch (JSONException ignored) {
            // Keep fallback header
        }

        views.setTextViewText(R.id.widget_title, "拾光 · " + dateLabel);
        views.setTextViewText(R.id.widget_subtitle, lunarLabel + " · 待办 " + count + " 项");

        // Header tap opens main app
        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int immFlags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent openPending = PendingIntent.getActivity(context, 0, launchIntent, immFlags);
        views.setOnClickPendingIntent(R.id.widget_header, openPending);

        // Bind ListView to RemoteViewsService
        Intent serviceIntent = new Intent(context, TodayWidgetService.class);
        serviceIntent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId);
        serviceIntent.setData(Uri.parse(serviceIntent.toUri(Intent.URI_INTENT_SCHEME)));
        views.setRemoteAdapter(R.id.widget_list, serviceIntent);
        views.setEmptyView(R.id.widget_list, R.id.widget_empty);

        // Row click template (MUTABLE required on Android 12+ so fillInIntent extras pass through)
        Intent actionIntent = new Intent(context, TodayWidgetProvider.class);
        actionIntent.setAction(ACTION_WIDGET_CHECK);
        int mutFlags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        PendingIntent rowPending = PendingIntent.getBroadcast(context, appWidgetId, actionIntent, mutFlags);
        views.setPendingIntentTemplate(R.id.widget_list, rowPending);

        manager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
        appWidgetManager.notifyAppWidgetViewDataChanged(appWidgetIds, R.id.widget_list);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_WIDGET_CHECK.equals(intent.getAction())) {
            boolean openApp = intent.getBooleanExtra(EXTRA_OPEN_APP, false);
            if (openApp) {
                Intent launch = new Intent(context, MainActivity.class);
                launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                context.startActivity(launch);
                return;
            }
            String itemId = intent.getStringExtra(EXTRA_ITEM_ID);
            String occDate = intent.getStringExtra(EXTRA_OCCURRENCE_DATE);
            if (itemId != null && !itemId.isEmpty()) {
                recordCheckOff(context, itemId, occDate != null ? occDate : "");
                refreshAllWidgets(context);
            }
        }
    }

    private void recordCheckOff(Context context, String itemId, String occDate) {
        SharedPreferences prefs = context.getSharedPreferences(
            DayBookWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );

        // 1. Append to pending_checks queue so the React app commits & syncs on next resume
        try {
            JSONArray pending = new JSONArray(prefs.getString(DayBookWidgetPlugin.KEY_PENDING_CHECKS, "[]"));
            JSONObject entry = new JSONObject();
            entry.put("itemId", itemId);
            entry.put("occurrenceDate", occDate);
            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            entry.put("checkedAt", iso.format(new Date()));
            pending.put(entry);

            // 2. Immediately remove item from cached widget list for instant visual feedback
            JSONObject payload = new JSONObject(prefs.getString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, "{}"));
            JSONArray items = payload.optJSONArray("items");
            if (items != null) {
                JSONArray filtered = new JSONArray();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it != null && !itemId.equals(it.optString("id"))) {
                        filtered.put(it);
                    }
                }
                payload.put("items", filtered);
            }

            prefs.edit()
                .putString(DayBookWidgetPlugin.KEY_PENDING_CHECKS, pending.toString())
                .putString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, payload.toString())
                .apply();
        } catch (JSONException ignored) {
            // Ignore malformed JSON
        }
    }
}
