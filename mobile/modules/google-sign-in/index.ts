// Módulo local "google-sign-in": a folha oficial de login do Google no Android.
// Sem a parte nativa (iOS, Expo Go, web ou build antigo), `GoogleSignIn` é null.
import { requireOptionalNativeModule } from 'expo'

interface NativeGoogleSignIn {
  /** Devolve o ID token do Google. Rejeita com `code` CANCELLED, UNAVAILABLE ou FAILED. */
  signIn(webClientId: string, nonce: string): Promise<string>
  signOut(): Promise<void>
}

export const GoogleSignIn = requireOptionalNativeModule<NativeGoogleSignIn>('GoogleSignIn')
