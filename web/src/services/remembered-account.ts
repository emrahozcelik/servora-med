// PL-D4: the only device preference is the verified email, never a credential.
const key = 'opnex.rememberedEmail';

export function rememberedEmail(): string | null {
  try {
    const email = window.localStorage.getItem(key);
    return email && email.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(email) ? email : null;
  } catch {
    return null;
  }
}

export function forgetAccount(): boolean {
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function rememberAfterLogin(email: string, optedIn: boolean): void {
  if (!optedIn) {
    forgetAccount();
    return;
  }
  try {
    window.localStorage.setItem(key, email);
  } catch {
    // A failed replacement must not leave the previous account selected.
    forgetAccount();
  }
}
