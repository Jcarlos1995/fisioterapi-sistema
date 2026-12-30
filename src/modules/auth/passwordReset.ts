// Restablecimiento de contraseña por correo. Firebase envía un enlace para que
// cada persona elija su propia clave: nadie más llega a verla.
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../../lib/firebase';

/** Envía el correo de restablecimiento, en español. */
export async function sendPasswordReset(email: string): Promise<void> {
  auth.languageCode = 'es';
  await sendPasswordResetEmail(auth, email.trim());
}

/** Traduce el error de Firebase a un mensaje para el usuario. */
export function passwordResetErrorMessage(error: unknown): string {
  switch ((error as { code?: string } | null)?.code) {
    case 'auth/user-not-found':
      return 'No existe una cuenta de acceso con ese correo.';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'El correo de este usuario no es válido.';
    case 'auth/too-many-requests':
      return 'Demasiados envíos seguidos. Espera unos minutos.';
    case 'auth/network-request-failed':
      return 'Error de conexión. Revisa tu internet.';
    default:
      return 'No se pudo enviar el correo. Intenta de nuevo.';
  }
}
