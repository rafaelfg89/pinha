package expo.modules.googlesignin

import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Folha oficial "Fazer login com o Google". Devolve só o ID token: quem confere
// a assinatura, a audiência e o nonce é o servidor (api/src/auth/providers.ts).
class GoogleSignInModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("GoogleSignIn")

    AsyncFunction("signIn") Coroutine { webClientId: String, nonce: String ->
      val option = GetSignInWithGoogleOption.Builder(webClientId).setNonce(nonce).build()
      val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
      try {
        val credential = CredentialManager.create(context).getCredential(appContext.throwingActivity, request).credential
        if (credential !is CustomCredential || credential.type != GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
          throw SignInFailedException("credencial inesperada: ${credential.type}", null)
        }
        GoogleIdTokenCredential.createFrom(credential.data).idToken
      } catch (e: GetCredentialCancellationException) {
        // O Google usa a mesma exceção, com o mesmo código 16, para "Cancelled by user" e para
        // "Account reauth failed": esta é falha de configuração (pacote ou SHA-1 fora do
        // Google Cloud), não desistência da pessoa.
        if (e.message?.contains("reauth failed") == true) throw SignInFailedException(e.message, e)
        throw SignInCancelledException(e)
      } catch (e: GetCredentialProviderConfigurationException) {
        throw SignInUnavailableException(e)
      } catch (e: GetCredentialException) {
        throw SignInFailedException("${e.type}: ${e.message}", e)
      } catch (e: GoogleIdTokenParsingException) {
        throw SignInFailedException(e.message, e)
      }
    }

    // Ao sair da conta: o aparelho esquece a escolha e pergunta de novo na próxima entrada.
    AsyncFunction("signOut") Coroutine { ->
      try {
        CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
      } catch (_: ClearCredentialException) {
        // Sem serviço de credenciais não há escolha para esquecer.
      }
    }
  }
}

internal class SignInCancelledException(cause: Throwable) : CodedException("CANCELLED", "Entrada cancelada", cause)

internal class SignInUnavailableException(cause: Throwable) :
  CodedException("UNAVAILABLE", "Este aparelho não tem o serviço de login do Google", cause)

internal class SignInFailedException(detail: String?, cause: Throwable?) :
  CodedException("FAILED", "O login do Google falhou: $detail", cause)
