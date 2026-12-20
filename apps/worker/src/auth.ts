export interface SessionUser {
  userId: number;
  username: string;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function base64UrlDecode(text: string): Uint8Array {
  const padded = text.replaceAll('-', '+').replaceAll('_', '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<ArrayBuffer> {
  const keyMaterial = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  return crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    256,
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 100_000;
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2$${iterations}$${toHex(salt.buffer)}$${toHex(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number.parseInt(parts[1] as string, 10);
  const saltHex = parts[2] as string;
  const hashHex = parts[3] as string;
  const salt = fromHex(saltHex);
  const hash = await pbkdf2(password, salt, iterations);
  return timingSafeEqualHex(toHex(hash), hashHex);
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}

export interface SessionPayload {
  uid: number;
  exp: number;
  jti: string;
}

export async function signSession(secret: string, payload: SessionPayload): Promise<string> {
  const body = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(body));
  return `${body}.${base64UrlEncode(new Uint8Array(sig))}`;
}

export async function verifySession(secret: string, token: string): Promise<SessionPayload | null> {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const key = await hmacKey(secret);
  const valid = await crypto.subtle.verify('HMAC', key, base64UrlDecode(sig) as BufferSource, encoder.encode(body));
  if (!valid) return null;
  try {
    const payload = JSON.parse(decoder.decode(base64UrlDecode(body))) as SessionPayload;
    if (typeof payload.uid !== 'number' || typeof payload.exp !== 'number' || typeof payload.jti !== 'string') {
      return null;
    }
    if (payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      if (key) out[key] = decodeURIComponent(value);
    }
  }
  return out;
}

export function sessionCookie(token: string, maxAgeSeconds: number): string {
  return `lth_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie(): string {
  return 'lth_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0';
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return toHex(digest);
}

export async function getSessionUser(
  env: { DB: D1Database },
  request: Request,
  secret: string | undefined,
): Promise<SessionUser | null> {
  if (!secret) return null;
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies['lth_session'];
  if (!token) return null;
  const payload = await verifySession(secret, token);
  if (!payload) return null;
  const idHash = await sha256Hex(token);
  const session = await env.DB.prepare(
    'SELECT s.user_id, p.username FROM sessions s JOIN players p ON p.id = s.user_id WHERE s.id_hash = ? AND s.expires_at > ?',
  )
    .bind(idHash, new Date().toISOString())
    .first<{ user_id: number; username: string }>();
  if (!session) return null;
  return { userId: session.user_id, username: session.username };
}

export async function createSession(
  env: { DB: D1Database },
  secret: string,
  userId: number,
  maxAgeSeconds = 60 * 60 * 24 * 30,
): Promise<string> {
  const jti = base64UrlEncode(crypto.getRandomValues(new Uint8Array(12)));
  const exp = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  const token = await signSession(secret, { uid: userId, exp, jti });
  const idHash = await sha256Hex(token);
  await env.DB.prepare(
    'INSERT INTO sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  )
    .bind(idHash, userId, new Date().toISOString(), new Date(exp * 1000).toISOString())
    .run();
  return token;
}

export async function destroySession(env: { DB: D1Database }, request: Request): Promise<void> {
  const cookies = parseCookies(request.headers.get('cookie'));
  const token = cookies['lth_session'];
  if (!token) return;
  const idHash = await sha256Hex(token);
  await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(idHash).run();
}
