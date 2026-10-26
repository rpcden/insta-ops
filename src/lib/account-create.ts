const USERNAME_RE = /^[A-Za-z0-9._]{1,30}$/;

export function normalizeInstagramUsername(raw: string) {
  return raw.trim().replace(/^@/, "");
}

export function validateNewAccountUsername(raw: string): string | null {
  const username = normalizeInstagramUsername(raw);
  if (!USERNAME_RE.test(username)) {
    return "Invalid username (max 30, letters/numbers/._)";
  }
  return null;
}

export function validateNewAccountPassword(password: string): string | null {
  if (!password.trim()) return "Password is required";
  return null;
}
