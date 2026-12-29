import crypto from 'node:crypto';
import path from 'node:path';
import net from 'node:net';

// Ephemeral fallback keys if env vars are not configured (never written to disk).
const runtimeEncryptionKey = process.env.ENCRYPTION_KEY
  ? crypto.createHash('sha256').update(process.env.ENCRYPTION_KEY).digest()
  : crypto.randomBytes(32);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', runtimeEncryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  if (!ciphertext) return '';
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    runtimeEncryptionKey,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '••••••••';
  return `${secret.slice(0, 3)}••••••${secret.slice(-4)}`;
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function resolveSafeChildPath(baseDir: string, unsafeRelative: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, unsafeRelative);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Access denied: path escapes permitted directory.');
  }
  return resolvedTarget;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVersion = net.isIP(lower);
  if (ipVersion === 4) {
    const octets = lower.split('.').map(Number);
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return true;
    }
  } else if (ipVersion === 6) {
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80') || lower === '::1') {
      return true;
    }
  }
  return false;
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'studio.youtube.com',
]);

const TWITCH_HOSTS = new Set([
  'twitch.tv',
  'www.twitch.tv',
  'clips.twitch.tv',
  'm.twitch.tv',
]);

export function validateVideoSourceUrl(
  rawUrl: string
): { ok: true; platform: 'youtube' | 'twitch'; normalizedUrl: string; videoId: string | null } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Please enter a valid HTTP or HTTPS URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only HTTP and HTTPS URLs are supported.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedHost(host)) {
    return { ok: false, error: 'Private or local network URLs are not permitted.' };
  }

  if (YOUTUBE_HOSTS.has(host)) {
    let videoId: string | null = null;
    if (host === 'youtu.be') {
      videoId = parsed.pathname.slice(1).split('/')[0] || null;
    } else if (parsed.pathname.startsWith('/shorts/')) {
      videoId = parsed.pathname.split('/')[2] || null;
    } else {
      videoId = parsed.searchParams.get('v');
    }
    return {
      ok: true,
      platform: 'youtube',
      normalizedUrl: parsed.toString(),
      videoId: videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId) ? videoId : null,
    };
  }

  if (TWITCH_HOSTS.has(host)) {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const videoId =
      parts[0] === 'videos' && parts[1] && /^\d+$/.test(parts[1])
        ? parts[1]
        : parts[0] || null;
    return {
      ok: true,
      platform: 'twitch',
      normalizedUrl: parsed.toString(),
      videoId,
    };
  }

  return {
    ok: false,
    error: 'Only supported YouTube and Twitch URLs are allowed here. For other sources, upload a local video file.',
  };
}

export function validateAiEndpointUrl(
  rawUrl: string,
  provider: string
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: 'Invalid endpoint URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Endpoint URL must start with https:// or http://.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isOllamaLocal =
    provider === 'ollama' &&
    process.env.ALLOW_LOCAL_OLLAMA === 'true' &&
    (host === 'localhost' || host === '127.0.0.1');

  if (!isOllamaLocal && isPrivateOrBlockedHost(host)) {
    return {
      ok: false,
      error:
        provider === 'ollama'
          ? 'Local Ollama connections require ALLOW_LOCAL_OLLAMA=true in server environment variables (supported when self-hosting).'
          : 'Private or loopback network endpoints are blocked for security.',
    };
  }

  return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/, '') };
}
