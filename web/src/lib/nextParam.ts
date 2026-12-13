// Guards the `?next=` redirect target used to send a user back to (e.g.) the
// OAuth /oauth/authorize consent screen after signing in. Only a same-origin,
// relative path is ever trusted — anything with a scheme or that is
// protocol-relative (starts with "//") is an open-redirect vector and must
// be rejected.
//
// String prefix checks alone are not enough: the WHATWG URL parser strips
// ASCII tab/CR/LF anywhere in the input and treats "\" like "/", so a value
// such as "/\t/evil.com" passes a `startsWith('//')` test yet resolves to
// https://evil.com. So control characters and backslashes are rejected
// outright, and the value is then resolved against our own origin with the
// real parser and must stay on it.
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (!raw.startsWith('/')) return null;
  if (raw.startsWith('//')) return null;
  // Guards against constructs like "/\evil.com" or "/\/evil.com" that some
  // browsers normalize backslashes into forward slashes for.
  if (raw.startsWith('/\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return null;
  const base = 'https://trug.invalid';
  let resolved: URL;
  try {
    resolved = new URL(raw, base);
  } catch {
    return null;
  }
  if (resolved.origin !== base) return null;
  return raw;
}
