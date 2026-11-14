/**
 * Política de contraseñas compartida por el cliente y el Worker.
 *
 * El máximo no debilita la contraseña: solo evita que alguien envíe cuerpos
 * gigantes para gastar CPU. 256 caracteres admiten cualquier passphrase real.
 */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 256;

/** Las más usadas en filtraciones. Se comparan en minúsculas. */
const COMMON_PASSWORDS = new Set([
  "123456789012",
  "1234567890123",
  "12345678901234",
  "123456789012345",
  "1234567890123456",
  "1234567890",
  "123456789",
  "12345678",
  "1234567",
  "123456",
  "password",
  "password1",
  "password123",
  "password1234",
  "contraseña",
  "contrasena",
  "contraseña123",
  "qwertyuiop",
  "qwerty12345",
  "qwerty123456",
  "qwertyuiopas",
  "asdfghjkl",
  "asdfghjklñ",
  "zxcvbnm",
  "iloveyou",
  "admin123456",
  "administrador",
  "bienvenido",
  "bienvenido1",
  "holamundo",
  "micontraseña",
  "mipassword",
  "soyuncrack",
  "welcome123",
  "letmein123",
  "monkey12345",
  "dragon12345",
  "football123",
  "baseball123",
  "sunshine123",
  "princess123",
  "superman123",
  "starwars123",
  "whatever123",
  "trustno1",
  "abc123456789",
  "abcdefghijkl",
  "abcdefghijklm",
  "aaaaaaaaaaaa",
  "111111111111",
  "000000000000",
  "qazwsxedcrfv",
  "1q2w3e4r5t6y",
  "1qaz2wsx3edc",
  "garage123456",
  "coche123456",
  "coches123456",
  "wallapop1234",
  "milanuncios1",
  "cochesnet123",
]);

export interface PasswordContext {
  email?: string;
  name?: string;
}

export function passwordProblem(value: string, context: PasswordContext = {}): string | null {
  if (value.length < PASSWORD_MIN_LENGTH) {
    return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (value.length > PASSWORD_MAX_LENGTH) {
    return `La contraseña no puede superar los ${PASSWORD_MAX_LENGTH} caracteres.`;
  }

  const lower = value.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) {
    return "Esa contraseña aparece en listas de contraseñas filtradas. Elige otra.";
  }
  if (/^(.)\1+$/u.test(value)) {
    return "La contraseña no puede ser el mismo carácter repetido.";
  }
  if (
    /(0123456789|1234567890|abcdefghijklmnopqrstuvwxyz|qwertyuiop|asdfghjkl|zxcvbnm)/i.test(
      value,
    )
  ) {
    return "La contraseña no puede ser una secuencia fácil de adivinar.";
  }

  const emailLocal = context.email?.split("@")[0]?.trim().toLowerCase() ?? "";
  if (emailLocal.length >= 4 && lower.includes(emailLocal)) {
    return "No uses tu correo dentro de la contraseña.";
  }
  const name = context.name?.trim().toLowerCase() ?? "";
  if (name.length >= 4 && lower.includes(name)) {
    return "No uses tu nombre dentro de la contraseña.";
  }

  return null;
}
