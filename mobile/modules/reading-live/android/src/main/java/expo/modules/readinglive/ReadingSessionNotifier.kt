package expo.modules.readinglive

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.annotation.RequiresApi

// Notificação da sessão de leitura.
//
// - Android 16+ (API 36): Live Update — ProgressStyle com os blocos do pomodoro
//   (leitura em brasa, descanso em sálvia), promovida (topo da tela de bloqueio
//   e chip na barra de status com o cronômetro). Sem RemoteViews e sem colorir.
// - Abaixo disso: notificação contínua com cronômetro e barra de progresso.
//
// Sem serviço em primeiro plano: as próximas fases chegam prontas do JS e um
// alarme troca a notificação na hora certa (ReadingLiveAlarmReceiver).
class ReadingSessionNotifier(private val context: Context) {
  companion object {
    const val CHANNEL_ID = "reading_session"
    const val NOTIFICATION_ID = 24237
    const val EXTRA_GENERATION = "expo.modules.readinglive.GENERATION"
    const val EXTRA_PAYLOAD = "expo.modules.readinglive.PAYLOAD"

    private const val ACTION_PHASE_ALARM = "expo.modules.readinglive.PHASE_ALARM"
    private const val PREFS = "expo.modules.readinglive"
    private const val KEY_GENERATION = "generation"
    private const val MAX_ALARMS = 32
    private const val DEFAULT_ACCENT = "#E25A10"

    // Notification.EXTRA_REQUEST_PROMOTED_ONGOING (público no SDK 36.1; o sistema
    // do Android 16 já lê esta mesma chave). Literal para compilar com o SDK 36.
    private const val EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing"
  }

  private val manager: NotificationManager = context.getSystemService(NotificationManager::class.java)
  private val alarms: AlarmManager = context.getSystemService(AlarmManager::class.java)
  private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  // ---------- API usada pelo módulo ----------

  fun show(schedule: LiveSchedule) {
    val generation = bumpGeneration()
    cancelAlarms()
    post(schedule.current)
    schedule.upcoming.take(MAX_ALARMS).forEachIndexed { index, item -> scheduleAlarm(index, generation, item) }
  }

  fun dismiss() {
    bumpGeneration()
    cancelAlarms()
    manager.cancel(NOTIFICATION_ID)
  }

  fun canPostPromotedNotifications(): Boolean =
    if (Build.VERSION.SDK_INT >= 36) manager.canPostPromotedNotifications() else false

  fun currentGeneration(): Long = prefs.getLong(KEY_GENERATION, 0L)

  fun post(payload: LivePayload) {
    if (!manager.areNotificationsEnabled()) return
    ensureChannel()
    try {
      manager.notify(NOTIFICATION_ID, build(payload))
    } catch (_: SecurityException) {
      // Sem permissão de notificação: a sessão segue só dentro do app.
    }
  }

  // ---------- Montagem ----------

  private fun build(p: LivePayload): Notification {
    val builder = Notification.Builder(context, CHANNEL_ID)
      .setSmallIcon(if (p.phase == "rest") R.drawable.reading_live_rest else R.drawable.reading_live_book)
      .setContentTitle(p.title)
      .setContentText(p.text)
      .setOnlyAlertOnce(true)
      .setOngoing(p.ongoing)
      .setAutoCancel(!p.ongoing)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setCategory(if (p.phase == "done") Notification.CATEGORY_STATUS else Notification.CATEGORY_PROGRESS)
      .setColor(parseColor(p.accentColor))
      .setColorized(false)

    p.subText?.let { builder.setSubText(it) }
    if (p.contentUrl.isNotEmpty()) builder.setContentIntent(viewIntent(p.contentUrl, 0))

    val base = p.chronometerBase
    if (base != null) {
      builder.setWhen(base).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(p.countDown)
    } else {
      builder.setShowWhen(false).setUsesChronometer(false)
    }

    p.actions.forEach { action ->
      val icon = Icon.createWithResource(context, actionIcon(action.action))
      builder.addAction(Notification.Action.Builder(icon, action.label, viewIntent(action.url, actionRequestCode(action.action))).build())
    }

    p.timeoutAfterMs?.let { builder.setTimeoutAfter(it) }

    if (Build.VERSION.SDK_INT >= 36) {
      applyLiveUpdate(builder, p)
    } else if (p.showProgress && p.progressMax > 0) {
      builder.setProgress(p.progressMax, p.progress.coerceIn(0, p.progressMax), false)
    }
    return builder.build()
  }

  @RequiresApi(36)
  private fun applyLiveUpdate(builder: Notification.Builder, p: LivePayload) {
    if (p.showProgress && p.segments.isNotEmpty()) {
      val segments = p.segments.map { Notification.ProgressStyle.Segment(it.length.coerceAtLeast(1)).setColor(parseColor(it.color)) }
      val max = segments.sumOf { it.length }
      val style = Notification.ProgressStyle()
        .setStyledByProgress(true)
        .setProgressSegments(segments)
        .setProgress(p.progress.coerceIn(0, max))
        .setProgressTrackerIcon(Icon.createWithResource(context, R.drawable.reading_live_tracker))
      builder.setStyle(style)
    }
    // Chip: com cronômetro, o sistema mostra o tempo; parado, este texto curto.
    p.criticalText?.let { builder.setShortCriticalText(it.take(7)) }
    if (p.promote && p.ongoing) {
      builder.addExtras(Bundle().apply { putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true) })
    }
  }

  private fun ensureChannel() {
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    // Importância padrão, mas em silêncio: aparece na tela de bloqueio em qualquer
    // versão sem tocar nada (os sons de troca de fase vêm de outro canal, do app).
    val channel = NotificationChannel(CHANNEL_ID, context.getString(R.string.reading_live_channel_name), NotificationManager.IMPORTANCE_DEFAULT).apply {
      description = context.getString(R.string.reading_live_channel_description)
      setSound(null, null)
      enableVibration(false)
      enableLights(false)
      setShowBadge(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannel(channel)
  }

  private fun viewIntent(url: String, requestCode: Int): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun actionRequestCode(action: String): Int =
    when (action) {
      "pause" -> 1
      "resume" -> 2
      "stop" -> 3
      else -> 4
    }

  private fun actionIcon(action: String): Int =
    when (action) {
      "pause" -> R.drawable.reading_live_pause
      "resume" -> R.drawable.reading_live_play
      else -> R.drawable.reading_live_stop
    }

  private fun parseColor(hex: String): Int =
    runCatching { Color.parseColor(hex) }.getOrElse { Color.parseColor(DEFAULT_ACCENT) }

  // ---------- Próximas fases ----------

  private fun bumpGeneration(): Long {
    val next = currentGeneration() + 1
    prefs.edit().putLong(KEY_GENERATION, next).commit()
    return next
  }

  private fun alarmIntent(index: Int): Intent =
    Intent(context, ReadingLiveAlarmReceiver::class.java)
      .setAction(ACTION_PHASE_ALARM)
      .setData(Uri.parse("readinglive://phase/$index"))

  private fun scheduleAlarm(index: Int, generation: Long, item: ScheduledPayload) {
    val intent = alarmIntent(index)
      .putExtra(EXTRA_GENERATION, generation)
      .putExtra(EXTRA_PAYLOAD, item.payloadJson)
    val pending = PendingIntent.getBroadcast(context, index, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val exactAllowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarms.canScheduleExactAlarms()
    try {
      if (exactAllowed) {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.at, pending)
      } else {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.at, pending)
      }
    } catch (_: SecurityException) {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.at, pending)
    }
  }

  private fun cancelAlarms() {
    for (index in 0 until MAX_ALARMS) {
      val pending = PendingIntent.getBroadcast(context, index, alarmIntent(index), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) ?: continue
      alarms.cancel(pending)
      pending.cancel()
    }
  }
}
