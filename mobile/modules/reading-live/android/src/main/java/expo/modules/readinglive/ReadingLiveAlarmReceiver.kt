package expo.modules.readinglive

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

// Troca a notificação para a próxima fase do pomodoro na hora certa, mesmo com
// o app suspenso. Ignora alarmes de uma sessão que já foi atualizada ou encerrada.
class ReadingLiveAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val generation = intent.getLongExtra(ReadingSessionNotifier.EXTRA_GENERATION, -1L)
    val payloadJson = intent.getStringExtra(ReadingSessionNotifier.EXTRA_PAYLOAD) ?: return
    val notifier = ReadingSessionNotifier(context.applicationContext)
    if (generation != notifier.currentGeneration()) return
    val payload = runCatching { LivePayload.fromJson(JSONObject(payloadJson)) }.getOrNull() ?: return
    notifier.post(payload)
  }
}
