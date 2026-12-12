package app.daybook.local;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new TodayRemoteViewsFactory(this.getApplicationContext());
    }

    static class WidgetItem {
        String id;
        String title;
        String subtitle;
        String tagColor;
        String occurrenceDate;
        boolean isOverdue;
    }

    static class TodayRemoteViewsFactory implements RemoteViewsFactory {
        private final Context context;
        private final List<WidgetItem> items = new ArrayList<>();

        TodayRemoteViewsFactory(Context context) {
            this.context = context;
        }

        @Override
        public void onCreate() {}

        @Override
        public void onDataSetChanged() {
            items.clear();
            SharedPreferences prefs = context.getSharedPreferences(
                DayBookWidgetPlugin.PREFS_NAME,
                Context.MODE_PRIVATE
            );
            String raw = prefs.getString(DayBookWidgetPlugin.KEY_WIDGET_PAYLOAD, "{}");
            try {
                JSONObject obj = new JSONObject(raw);
                JSONArray arr = obj.optJSONArray("items");
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject it = arr.optJSONObject(i);
                        if (it == null) continue;
                        WidgetItem row = new WidgetItem();
                        row.id = it.optString("id", "");
                        row.title = it.optString("title", "");
                        row.subtitle = it.optString("subtitle", "");
                        row.tagColor = it.optString("tagColor", "#C96A4B");
                        row.occurrenceDate = it.optString("occurrenceDate", "");
                        row.isOverdue = it.optBoolean("isOverdue", false);
                        items.add(row);
                    }
                }
            } catch (JSONException ignored) {
                // Keep empty list
            }
        }

        @Override
        public void onDestroy() {
            items.clear();
        }

        @Override
        public int getCount() {
            return items.size();
        }

        @Override
        public RemoteViews getViewAt(int position) {
            if (position < 0 || position >= items.size()) return null;
            WidgetItem item = items.get(position);
            RemoteViews rv = new RemoteViews(context.getPackageName(), R.layout.widget_today_item);

            rv.setTextViewText(R.id.widget_item_title, item.title);
            if (item.subtitle != null && !item.subtitle.isEmpty()) {
                rv.setViewVisibility(R.id.widget_item_subtitle, View.VISIBLE);
                rv.setTextViewText(R.id.widget_item_subtitle, item.subtitle);
                rv.setTextColor(
                    R.id.widget_item_subtitle,
                    item.isOverdue ? Color.parseColor("#C86D6D") : Color.parseColor("#7D7368")
                );
            } else {
                rv.setViewVisibility(R.id.widget_item_subtitle, View.GONE);
            }

            try {
                rv.setInt(R.id.widget_item_bar, "setBackgroundColor", Color.parseColor(item.tagColor));
            } catch (IllegalArgumentException ignored) {
                rv.setInt(R.id.widget_item_bar, "setBackgroundColor", Color.parseColor("#C96A4B"));
            }

            // Clicking the check circle checks off the item directly from the home screen
            Intent checkFill = new Intent();
            checkFill.putExtra(TodayWidgetProvider.EXTRA_ITEM_ID, item.id);
            checkFill.putExtra(TodayWidgetProvider.EXTRA_OCCURRENCE_DATE, item.occurrenceDate);
            checkFill.putExtra(TodayWidgetProvider.EXTRA_OPEN_APP, false);
            rv.setOnClickFillInIntent(R.id.widget_item_check, checkFill);

            // Clicking the text opens the full app
            Intent openFill = new Intent();
            openFill.putExtra(TodayWidgetProvider.EXTRA_OPEN_APP, true);
            rv.setOnClickFillInIntent(R.id.widget_item_body, openFill);

            return rv;
        }

        @Override
        public RemoteViews getLoadingView() {
            return null;
        }

        @Override
        public int getViewTypeCount() {
            return 1;
        }

        @Override
        public long getItemId(int position) {
            return position;
        }

        @Override
        public boolean hasStableIds() {
            return false;
        }
    }
}
