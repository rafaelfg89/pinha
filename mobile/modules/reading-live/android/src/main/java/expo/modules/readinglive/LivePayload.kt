package expo.modules.readinglive

import org.json.JSONArray
import org.json.JSONObject

// Conteúdo da notificação da sessão, montado no JS (modules/reading-live/src/android.ts).
// Chega como JSON para poder ser guardado no alarme das próximas fases.

data class LiveAction(val action: String, val label: String, val url: String)

data class LiveProgressSegment(val length: Int, val color: String)

data class LivePayload(
  val title: String,
  val text: String,
  val subText: String?,
  val phase: String,
  val ongoing: Boolean,
  val promote: Boolean,
  val accentColor: String,
  val chronometerBase: Long?,
  val countDown: Boolean,
  val criticalText: String?,
  val showProgress: Boolean,
  val progress: Int,
  val progressMax: Int,
  val segments: List<LiveProgressSegment>,
  val contentUrl: String,
  val actions: List<LiveAction>,
  val timeoutAfterMs: Long?
) {
  companion object {
    fun fromJson(json: JSONObject): LivePayload =
      LivePayload(
        title = json.optString("title"),
        text = json.optString("text"),
        subText = json.optNullableString("subText"),
        phase = json.optString("phase", "reading"),
        ongoing = json.optBoolean("ongoing", true),
        promote = json.optBoolean("promote", true),
        accentColor = json.optString("accentColor", "#E25A10"),
        chronometerBase = json.optNullableLong("chronometerBase"),
        countDown = json.optBoolean("countDown", false),
        criticalText = json.optNullableString("criticalText"),
        showProgress = json.optBoolean("showProgress", false),
        progress = json.optInt("progress", 0),
        progressMax = json.optInt("progressMax", 0),
        segments = json.optJSONArray("segments").mapObjects { LiveProgressSegment(it.optInt("length", 1), it.optString("color", "#E25A10")) },
        contentUrl = json.optString("contentUrl"),
        actions = json.optJSONArray("actions").mapObjects { LiveAction(it.optString("action"), it.optString("label"), it.optString("url")) },
        timeoutAfterMs = json.optNullableLong("timeoutAfterMs")
      )
  }
}

/** Fase futura: entra no lugar da atual em `at` (epoch ms). */
data class ScheduledPayload(val at: Long, val payloadJson: String)

data class LiveSchedule(val current: LivePayload, val upcoming: List<ScheduledPayload>) {
  companion object {
    fun fromJson(raw: String): LiveSchedule {
      val json = JSONObject(raw)
      val upcoming = json.optJSONArray("upcoming").mapObjects {
        ScheduledPayload(it.optLong("at"), it.optJSONObject("payload")?.toString() ?: "{}")
      }
      return LiveSchedule(LivePayload.fromJson(json.getJSONObject("current")), upcoming)
    }
  }
}

private fun JSONObject.optNullableString(key: String): String? =
  if (isNull(key)) null else optString(key).takeIf { it.isNotEmpty() }

private fun JSONObject.optNullableLong(key: String): Long? =
  if (isNull(key)) null else optDouble(key).takeIf { !it.isNaN() }?.toLong()

private fun <T> JSONArray?.mapObjects(transform: (JSONObject) -> T): List<T> {
  if (this == null) return emptyList()
  return (0 until length()).mapNotNull { index -> optJSONObject(index)?.let(transform) }
}
