export function sanitizeRedirectPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return undefined;
  }
  if (
    trimmed === '/login' ||
    trimmed.startsWith('/login?') ||
    trimmed.startsWith('/login/') ||
    trimmed === '/register' ||
    trimmed.startsWith('/register?') ||
    trimmed.startsWith('/register/')
  ) {
    return undefined;
  }
  return trimmed;
}
