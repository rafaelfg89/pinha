package expo.modules.readinglive

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Ponte JS ↔ notificação da sessão de leitura. O JS só chama show/dismiss;
// toda a regra de conteúdo fica em modules/reading-live/src/android.ts.
class ReadingLiveModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("ReadingLive")

    AsyncFunction("show") { scheduleJson: String ->
      ReadingSessionNotifier(context).show(LiveSchedule.fromJson(scheduleJson))
    }

    AsyncFunction("dismiss") {
      ReadingSessionNotifier(context).dismiss()
    }

    Function("canPostPromotedNotifications") {
      ReadingSessionNotifier(context).canPostPromotedNotifications()
    }
  }
}
