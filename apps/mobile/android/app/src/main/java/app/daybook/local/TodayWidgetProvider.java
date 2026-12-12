package app.daybook.local;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;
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
    }

    private static int safeParseColor(String hex, int fallback) {
        if (hex == null || hex.trim().isEmpty()) return fallback;
        try {
            return Color.parseColor(hex.trim());
        } catch (IllegalArgumentException ignored) {
            return fallback;
        }
    }

    private static PendingIntent buildOpenAppPendingIntent(
        Context context,
        int requestCode,
        String itemId,
        String occDate
    ) {
        Intent launch = new Intent(context, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (itemId != null && !itemId.isEmpty()) {
            launch.putExtra(MainActivity.EXTRA_OPEN_ITEM_ID, itemId);
            launch.putExtra(MainActivity.EXTRA_OPEN_OCC_DATE, occDate != null ? occDate : "");
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(context, requestCode, launch, flags);
    }

    private static void bindUrgentRow(
        Context context,
        RemoteViews views,
        JSONObject item,
        int rowId,
        int barId,
        int titleId,
        int badgeId,
        int requestCode,
        boolean styledBadgeBg
    ) {
        if (item == null) {
            views.setViewVisibility(rowId, View.GONE);
            return;
        }
        views.setViewVisibility(rowId, View.VISIBLE);

        String title = item.optString("title", "未命名事项");
        String tagColor = item.optString("tagColor", "#0E8B67");
        String urgencyLabel = item.optString("urgencyLabel", item.optBoolean("isOverdue", false) ? "已逾期" : "今日");
        String urgencyTone = item.optString("urgencyTone", item.optBoolean("isOverdue", false) ? "rose" : "accent");
        String itemId = item.optString("id", "");
        String occDate = item.optString("occurrenceDate", "");

        views.setTextViewText(titleId, title);
        views.setTextViewText(badgeId, urgencyLabel);
        views.setInt(barId, "setBackgroundColor", safeParseColor(tagColor, Color.parseColor("#0E8B67")));

        int badgeTextColor;
        int badgeBgRes;
        if ("rose".equals(urgencyTone)) {
            badgeTextColor = Color.parseColor("#C23B3B");
            badgeBgRes = R.drawable.widget_badge_rose;
        } else if ("amber".equals(urgencyTone)) {
            badgeTextColor = Color.parseColor("#B06D16");
            badgeBgRes = R.drawable.widget_badge_amber;
        } else if ("muted".equals(urgencyTone)) {
            badgeTextColor = Color.parseColor("#7D7368");
            badgeBgRes = R.drawable.widget_badge_accent;
        } else {
            badgeTextColor = Color.parseColor("#0E8B67");
            badgeBgRes = R.drawable.widget_badge_accent;
        }
        views.setTextColor(badgeId, badgeTextColor);
        if (styledBadgeBg) {
            views.setInt(badgeId, "setBackgroundResource", badgeBgRes);
        }

        PendingIntent rowIntent = buildOpenAppPendingIntent(context, requestCode, itemId, occDate);
        views.setOnClickPendingIntent(rowId, rowIntent);
    }

    private static void updateSingleWidget(Context context, AppWidgetManager manager, int appWidgetId) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_today);

        SharedPreferences prefs = context.getSharedPreferences(
            DayBookWidgetPlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String payloadStr = prefs.getString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, "{}");
        String dateLabel = "今日聚焦";
        int totalPending = 0;
        JSONArray items = null;

        try {
            JSONObject obj = new JSONObject(payloadStr);
            dateLabel = obj.optString("dateLabel", dateLabel);
            items = obj.optJSONArray("items");
            totalPending = obj.optInt("totalPending", items != null ? items.length() : 0);
        } catch (JSONException ignored) {
            // Keep fallback header
        }

        views.setTextViewText(R.id.widget_title, "派序 · " + dateLabel);
        views.setTextViewText(
            R.id.widget_subtitle,
            totalPending > 0 ? ("待办 " + totalPending + " 项") : "今日已清空"
        );

        // Tap header -> open main app Today view
        views.setOnClickPendingIntent(
            R.id.widget_header,
            buildOpenAppPendingIntent(context, appWidgetId * 10 + 1, null, null)
        );

        // Bind Top 1-2 Most Urgent / Nearest tasks
        JSONObject first = (items != null && items.length() >= 1) ? items.optJSONObject(0) : null;
        JSONObject second = (items != null && items.length() >= 2) ? items.optJSONObject(1) : null;

        if (first == null) {
            views.setViewVisibility(R.id.widget_row_1, View.GONE);
            views.setViewVisibility(R.id.widget_row_2, View.GONE);
            views.setViewVisibility(R.id.widget_empty, View.VISIBLE);
            views.setOnClickPendingIntent(
                R.id.widget_empty,
                buildOpenAppPendingIntent(context, appWidgetId * 10 + 2, null, null)
            );
        } else {
            views.setViewVisibility(R.id.widget_empty, View.GONE);
            bindUrgentRow(
                context,
                views,
                first,
                R.id.widget_row_1,
                R.id.widget_row_1_bar,
                R.id.widget_row_1_title,
                R.id.widget_row_1_badge,
                appWidgetId * 10 + 3,
                true
            );
            bindUrgentRow(
                context,
                views,
                second,
                R.id.widget_row_2,
                R.id.widget_row_2_bar,
                R.id.widget_row_2_title,
                R.id.widget_row_2_badge,
                appWidgetId * 10 + 4,
                false
            );
        }

        // Hero Big Button: launches translucent desktop QuickCaptureActivity directly (no main app, no login!)
        Intent voiceIntent = new Intent(context, QuickCaptureActivity.class);
        voiceIntent.putExtra(QuickCaptureActivity.EXTRA_AUTO_VOICE, true);
        voiceIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT |
            (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent voicePending = PendingIntent.getActivity(
            context,
            appWidgetId * 10 + 5,
            voiceIntent,
            flags
        );
        views.setOnClickPendingIntent(R.id.widget_btn_voice, voicePending);

        manager.updateAppWidget(appWidgetId, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int appWidgetId : appWidgetIds) {
            updateSingleWidget(context, appWidgetManager, appWidgetId);
        }
    }
}
