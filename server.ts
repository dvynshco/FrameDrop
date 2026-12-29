import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  db,
  initDatabase,
  newId,
  logProcessingEvent,
  UPLOADS_DIR,
  EXPORTS_DIR,
  THUMBS_DIR,
  AUDIO_UPLOADS_DIR,
} from './server/db.ts';
import {
  hashPassword,
  verifyPassword,
  encryptSecret,
  decryptSecret,
  maskSecret,
  generateSessionToken,
  hashSessionToken,
  resolveSafeChildPath,
  validateVideoSourceUrl,
  validateAiEndpointUrl,
} from './server/security.ts';
import {
  classifyAudioFile,
  deriveDisplayName,
  deriveAudioTags,
  getAudioLibraryDir,
  scanAudioDirectory,
  SUPPORTED_AUDIO_EXTENSIONS,
} from './server/audio.ts';
import {
  probeVideoFile,
  extractThumbnail,
  generateSampleSourceVideo,
  buildSrtContent,
  buildAssContent,
  renderClipWithFfmpeg,
  type SubtitleCue,
  type ClipStyleConfig,
  type MusicConfig,
  type SfxEvent,
} from './server/ffmpeg.ts';
import {
  testAiProviderConnection,
  detectHighlightsWithAi,
  selectAudioWithAi,
  generateNicheResearchWithAi,
  type ProviderConfig,
  type SupportedProvider,
} from './server/ai.ts';

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userEmail?: string;
    }
  }
}

const PORT = Number(process.env.PORT || 3000);
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi']);
const MAX_VIDEO_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB
const MAX_AUDIO_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

initDatabase();

async function syncSharedAudioLibrary(): Promise<number> {
  const dir = getAudioLibraryDir();
  const scanned = await scanAudioDirectory(dir);
  const existingRows = db
    .prepare(`SELECT id, file_path FROM audio_assets WHERE is_shared_library = 1`)
    .all() as Array<{ id: string; file_path: string }>;
  const existingByPath = new Map(existingRows.map((r) => [r.file_path, r.id]));

  const insertStmt = db.prepare(`
    INSERT INTO audio_assets (
      id, user_id, filename, display_name, category, file_path, public_url,
      duration, size_bytes, format, sample_rate, tags_json, is_shared_library, created_at
    ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);
  const updateStmt = db.prepare(`
    UPDATE audio_assets
    SET display_name = ?, category = ?, public_url = ?, duration = ?, size_bytes = ?, format = ?, sample_rate = ?, tags_json = ?
    WHERE id = ?
  `);

  const now = new Date().toISOString();
  for (const item of scanned) {
    const existingId = existingByPath.get(item.filePath);
    if (existingId) {
      updateStmt.run(
        item.displayName,
        item.category,
        item.publicUrl,
        item.duration,
        item.sizeBytes,
        item.format,
        item.sampleRate,
        JSON.stringify(item.tags),
        existingId
      );
    } else {
      insertStmt.run(
        newId('aud'),
        item.filename,
        item.displayName,
        item.category,
        item.filePath,
        item.publicUrl,
        item.duration,
        item.sizeBytes,
        item.format,
        item.sampleRate,
        JSON.stringify(item.tags),
        now
      );
    }
  }
  return scanned.length;
}

// Initial audio library scan on boot
void syncSharedAudioLibrary().catch((err) => {
  console.error('Initial audio scan failed:', err);
});

const app = express();
app.set('trust proxy', 1);

// Strict same-origin / configured APP_URL CORS policy (never wildcard with auth)
const allowedOrigins = new Set<string>();
if (process.env.APP_URL) {
  try {
    allowedOrigins.add(new URL(process.env.APP_URL).origin);
  } catch {
    // ignore invalid env URL
  }
}
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.has(origin) || origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:')) {
        return cb(null, true);
      }
      return cb(null, false);
    },
    credentials: false,
  })
);
app.use(express.json({ limit: '5mb' }));

// Upload handlers
const videoStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = VIDEO_EXTS.has(ext) ? ext : '.mp4';
    cb(null, `${newId('vid')}${safeExt}`);
  },
});

const uploadVideo = multer({
  storage: videoStorage,
  limits: { fileSize: MAX_VIDEO_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!VIDEO_EXTS.has(ext)) {
      return cb(new Error('Unsupported video format. Allowed: MP4, MOV, MKV, WebM, AVI.'));
    }
    cb(null, true);
  },
});

const audioStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, AUDIO_UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9 _-]/g, '')
      .trim()
      .slice(0, 60) || 'audio';
    const safeExt = SUPPORTED_AUDIO_EXTENSIONS.has(ext) ? ext : '.mp3';
    // Append short unique ID so original files are never overwritten
    cb(null, `${safeBase}_${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const uploadAudio = multer({
  storage: audioStorage,
  limits: { fileSize: MAX_AUDIO_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!SUPPORTED_AUDIO_EXTENSIONS.has(ext)) {
      return cb(new Error('Unsupported audio format. Allowed: WAV, MP3, M4A, AAC, OGG, FLAC.'));
    }
    cb(null, true);
  },
});

// Auth helpers
function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const authHeader = req.headers.authorization || '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

  if (!rawToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.user_id, s.expires_at, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as { user_id: string; expires_at: string; email: string } | undefined;

  if (!row || new Date(row.expires_at).getTime() <= Date.now()) {
    if (row) {
      db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    }
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  req.userId = row.user_id;
  req.userEmail = row.email;
  next();
}

function getActiveAiProvider(userId: string): ProviderConfig | null {
  const row = db
    .prepare(
      `SELECT provider, endpoint, encrypted_api_key, model, temperature, max_tokens, timeout_seconds
       FROM ai_providers
       WHERE user_id = ?
       ORDER BY is_active DESC, updated_at DESC
       LIMIT 1`
    )
    .get(userId) as
    | {
        provider: SupportedProvider;
        endpoint: string;
        encrypted_api_key: string;
        model: string;
        temperature: number;
        max_tokens: number;
        timeout_seconds: number;
      }
    | undefined;

  if (!row) return null;
  let apiKey = '';
  if (row.encrypted_api_key) {
    try {
      apiKey = decryptSecret(row.encrypted_api_key);
    } catch {
      return null;
    }
  }
  return {
    provider: row.provider,
    endpoint: row.endpoint,
    apiKey,
    model: row.model,
    temperature: row.temperature,
    maxTokens: row.max_tokens,
    timeoutSeconds: row.timeout_seconds,
  };
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function streamFileWithRanges(
  req: express.Request,
  res: express.Response,
  filePath: string,
  contentType: string
): void {
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Media file not found.' });
    return;
  }
  const stat = fs.statSync(filePath);
  const range = req.headers.range;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start >= 0 && start <= end && end < stat.size) {
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }
  }

  res.setHeader('Content-Length', String(stat.size));
  fs.createReadStream(filePath).pipe(res);
}

// ==========================================
// PUBLIC HEALTH & AUTH ROUTES
// ==========================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'FrameDrop', time: new Date().toISOString() });
});

app.get('/api/auth/bootstrap-status', (_req, res) => {
  const countRow = db.prepare(`SELECT COUNT(*) as count FROM users`).get() as { count: number };
  res.json({ hasUsers: countRow.count > 0 });
});

const registerSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(80).optional(),
});

app.post('/api/auth/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration details.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = newId('usr');
  const now = new Date().toISOString();
  const displayName = parsed.data.displayName?.trim() || email.split('@')[0];
  db.prepare(`
    INSERT INTO users (id, email, display_name, password_hash, auto_optimise, default_timezone, created_at)
    VALUES (?, ?, ?, ?, 0, 'UTC', ?)
  `).run(userId, email, displayName, hashPassword(parsed.data.password), now);

  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(newId('ses'), hashSessionToken(token), userId, expiresAt, now);

  res.status(201).json({
    token,
    user: { id: userId, email, displayName, autoOptimise: false, defaultTimezone: 'UTC' },
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }

  const email = parsed.data.email.trim().toLowerCase();
  const user = db
    .prepare(
      `SELECT id, email, display_name, password_hash, auto_optimise, default_timezone
       FROM users WHERE email = ?`
    )
    .get(email) as
    | {
        id: string;
        email: string;
        display_name: string;
        password_hash: string;
        auto_optimise: number;
        default_timezone: string;
      }
    | undefined;

  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    res.status(401).json({ error: 'Incorrect email or password.' });
    return;
  }

  const token = generateSessionToken();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (id, token_hash, user_id, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(newId('ses'), hashSessionToken(token), user.id, expiresAt, now);

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      autoOptimise: Boolean(user.auto_optimise),
      defaultTimezone: user.default_timezone,
    },
  });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  const authHeader = req.headers.authorization || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (rawToken) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(hashSessionToken(rawToken));
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db
    .prepare(`SELECT id, email, display_name, auto_optimise, default_timezone, created_at FROM users WHERE id = ?`)
    .get(req.userId!) as {
    id: string;
    email: string;
    display_name: string;
    auto_optimise: number;
    default_timezone: string;
    created_at: string;
  };
  res.json({
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    autoOptimise: Boolean(user.auto_optimise),
    defaultTimezone: user.default_timezone,
    createdAt: user.created_at,
  });
});

app.patch('/api/auth/preferences', requireAuth, (req, res) => {
  const schema = z.object({
    displayName: z.string().min(1).max(80).optional(),
    autoOptimise: z.boolean().optional(),
    defaultTimezone: z.string().min(1).max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences.' });
    return;
  }
  const current = db
    .prepare(`SELECT display_name, auto_optimise, default_timezone FROM users WHERE id = ?`)
    .get(req.userId!) as { display_name: string; auto_optimise: number; default_timezone: string };

  const displayName = parsed.data.displayName ?? current.display_name;
  const autoOptimise = parsed.data.autoOptimise !== undefined ? (parsed.data.autoOptimise ? 1 : 0) : current.auto_optimise;
  const defaultTimezone = parsed.data.defaultTimezone ?? current.default_timezone;

  db.prepare(`UPDATE users SET display_name = ?, auto_optimise = ?, default_timezone = ? WHERE id = ?`).run(
    displayName,
    autoOptimise,
    defaultTimezone,
    req.userId!
  );
  res.json({ displayName, autoOptimise: Boolean(autoOptimise), defaultTimezone });
});

// ==========================================
// DASHBOARD (100% REAL DB COUNTS)
// ==========================================

app.get('/api/dashboard', requireAuth, (req, res) => {
  const uid = req.userId!;
  const videosProcessed = (db.prepare(`SELECT COUNT(*) as c FROM videos WHERE user_id = ?`).get(uid) as { c: number }).c;
  const clipsGenerated = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ?`).get(uid) as { c: number }).c;
  const publishedVideos = (db.prepare(`SELECT COUNT(*) as c FROM scheduled_posts WHERE user_id = ? AND status = 'published'`).get(uid) as { c: number }).c;
  const scheduledUploads = (db.prepare(`SELECT COUNT(*) as c FROM scheduled_posts WHERE user_id = ? AND status = 'scheduled'`).get(uid) as { c: number }).c;
  const awaitingApproval = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ? AND status = 'candidate'`).get(uid) as { c: number }).c;
  const streamerCount = (db.prepare(`SELECT COUNT(*) as c FROM streamers WHERE user_id = ?`).get(uid) as { c: number }).c;

  const viewsRow = db
    .prepare(
      `SELECT SUM(views) as total_views, COUNT(views) as metric_count
       FROM video_analytics
       WHERE user_id = ? AND views IS NOT NULL`
    )
    .get(uid) as { total_views: number | null; metric_count: number };

  const totalViews = viewsRow.metric_count > 0 ? Number(viewsRow.total_views ?? 0) : null;
  const avgViews =
    totalViews !== null && publishedVideos > 0 ? Math.round(totalViews / publishedVideos) : null;

  const processingQueue = db
    .prepare(
      `SELECT id, title, processing_status as status, progress, updated_at as updatedAt, 'video' as type
       FROM videos
       WHERE user_id = ? AND processing_status NOT IN ('completed', 'failed')
       ORDER BY updated_at DESC LIMIT 8`
    )
    .all(uid);

  const recentActivity = db
    .prepare(
      `SELECT id, entity_type as entityType, entity_id as entityId, level, message, created_at as createdAt
       FROM processing_logs
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 12`
    )
    .all(uid);

  const recentClips = db
    .prepare(
      `SELECT c.id, c.title, c.status, c.aspect_ratio as aspectRatio, c.start_time as startTime,
              c.end_time as endTime, c.editing_preset as editingPreset, c.created_at as createdAt,
              s.name as streamerName
       FROM clips c
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC LIMIT 6`
    )
    .all(uid);

  const recentPublished = db
    .prepare(
      `SELECT id, title, status, scheduled_at as scheduledAt, published_at as publishedAt,
              youtube_video_id as youtubeVideoId, visibility
       FROM scheduled_posts
       WHERE user_id = ? AND status = 'published'
       ORDER BY published_at DESC LIMIT 5`
    )
    .all(uid);

  const youtubeConnected =
    (db.prepare(`SELECT COUNT(*) as c FROM youtube_accounts WHERE user_id = ?`).get(uid) as { c: number }).c > 0;
  const aiConfigured = getActiveAiProvider(uid) !== null;

  res.json({
    metrics: {
      videosProcessed,
      clipsGenerated,
      publishedVideos,
      totalViews,
      avgViews,
      awaitingApproval,
      scheduledUploads,
      streamerCount,
    },
    youtubeConnected,
    aiConfigured,
    processingQueue,
    recentActivity,
    recentClips,
    recentPublished,
  });
});

// ==========================================
// STREAMERS CRUD
// ==========================================

const streamerConfigSchema = z.object({
  preferredDuration: z.number().min(10).max(180).default(45),
  preferredAspectRatio: z.string().default('9:16'),
  captionStyle: z.string().default('word_by_word'),
  subtitleColor: z.string().default('#FFFFFF'),
  highlightColor: z.string().default('#8B5CF6'),
  musicPreference: z.string().default('auto'),
  sfxIntensity: z.string().default('medium'),
  hookPreference: z.string().default('auto'),
  defaultTemplate: z.string().default('Gaming Fast'),
  publishingDestination: z.string().default(''),
  brandingText: z.string().default(''),
});

const streamerSchema = z.object({
  name: z.string().min(1).max(100),
  avatarUrl: z.string().max(500).default(''),
  description: z.string().max(600).default(''),
  youtubeUrl: z.string().max(300).default(''),
  twitchUrl: z.string().max(300).default(''),
  niche: z.string().min(1).max(80).default('Gaming'),
  configuration: streamerConfigSchema.default({
    preferredDuration: 45,
    preferredAspectRatio: '9:16',
    captionStyle: 'word_by_word',
    subtitleColor: '#FFFFFF',
    highlightColor: '#8B5CF6',
    musicPreference: 'auto',
    sfxIntensity: 'medium',
    hookPreference: 'auto',
    defaultTemplate: 'Gaming Fast',
    publishingDestination: '',
    brandingText: '',
  }),
});

function formatStreamerRow(row: Record<string, unknown>) {
  return {
    id: row.id,
    name: row.name,
    avatarUrl: row.avatar_url,
    description: row.description,
    youtubeUrl: row.youtube_url,
    twitchUrl: row.twitch_url,
    niche: row.niche,
    configuration: safeJsonParse(row.configuration_json as string, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    clipCount: Number(row.clip_count ?? 0),
    videoCount: Number(row.video_count ?? 0),
  };
}

app.get('/api/streamers', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM clips c WHERE c.streamer_id = s.id AND c.user_id = s.user_id) as clip_count,
        (SELECT COUNT(*) FROM videos v WHERE v.streamer_id = s.id AND v.user_id = s.user_id) as video_count
       FROM streamers s
       WHERE s.user_id = ?
       ORDER BY s.created_at DESC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(rows.map(formatStreamerRow));
});

app.post('/api/streamers', requireAuth, (req, res) => {
  const parsed = streamerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid streamer profile.' });
    return;
  }
  const id = newId('str');
  const now = new Date().toISOString();
  const d = parsed.data;
  db.prepare(`
    INSERT INTO streamers (id, user_id, name, avatar_url, description, youtube_url, twitch_url, niche, configuration_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.userId!, d.name, d.avatarUrl, d.description, d.youtubeUrl, d.twitchUrl, d.niche, JSON.stringify(d.configuration), now, now);

  logProcessingEvent(req.userId!, 'streamer', id, `Created streamer profile "${d.name}" (${d.niche}).`);
  const created = db.prepare(`SELECT * FROM streamers WHERE id = ?`).get(id) as Record<string, unknown>;
  res.status(201).json(formatStreamerRow(created));
});

app.patch('/api/streamers/:id', requireAuth, (req, res) => {
  const existing = db
    .prepare(`SELECT * FROM streamers WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Streamer profile not found.' });
    return;
  }
  const parsed = streamerSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid streamer update payload.' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();
  const mergedConfig = d.configuration
    ? { ...safeJsonParse(existing.configuration_json as string, {}), ...d.configuration }
    : safeJsonParse(existing.configuration_json as string, {});

  db.prepare(`
    UPDATE streamers
    SET name = ?, avatar_url = ?, description = ?, youtube_url = ?, twitch_url = ?, niche = ?, configuration_json = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    d.name ?? String(existing.name ?? ''),
    d.avatarUrl ?? String(existing.avatar_url ?? ''),
    d.description ?? String(existing.description ?? ''),
    d.youtubeUrl ?? String(existing.youtube_url ?? ''),
    d.twitchUrl ?? String(existing.twitch_url ?? ''),
    d.niche ?? String(existing.niche ?? 'Gaming'),
    JSON.stringify(mergedConfig),
    now,
    req.params.id,
    req.userId!
  );
  const updated = db.prepare(`SELECT * FROM streamers WHERE id = ?`).get(req.params.id) as Record<string, unknown>;
  res.json(formatStreamerRow(updated));
});

app.post('/api/streamers/:id/duplicate', requireAuth, (req, res) => {
  const existing = db
    .prepare(`SELECT * FROM streamers WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Streamer profile not found.' });
    return;
  }
  const id = newId('str');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO streamers (id, user_id, name, avatar_url, description, youtube_url, twitch_url, niche, configuration_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.userId!,
    `${String(existing.name ?? '')} (Copy)`,
    String(existing.avatar_url ?? ''),
    String(existing.description ?? ''),
    String(existing.youtube_url ?? ''),
    String(existing.twitch_url ?? ''),
    String(existing.niche ?? 'Gaming'),
    String(existing.configuration_json ?? '{}'),
    now,
    now
  );
  const copy = db.prepare(`SELECT * FROM streamers WHERE id = ?`).get(id) as Record<string, unknown>;
  res.status(201).json(formatStreamerRow(copy));
});

app.delete('/api/streamers/:id', requireAuth, (req, res) => {
  const result = db.prepare(`DELETE FROM streamers WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Streamer profile not found.' });
    return;
  }
  res.json({ ok: true });
});

// ==========================================
// EDITING PRESETS
// ==========================================

app.get('/api/presets', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, name, is_system as isSystem, settings_json, created_at as createdAt
       FROM editing_presets
       WHERE is_system = 1 OR user_id = ?
       ORDER BY is_system DESC, name ASC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      isSystem: Boolean(r.isSystem),
      settings: safeJsonParse(r.settings_json as string, {}),
      createdAt: r.createdAt,
    }))
  );
});

app.post('/api/presets', requireAuth, (req, res) => {
  const schema = z.object({
    name: z.string().min(1).max(80),
    settings: z.record(z.string(), z.unknown()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preset payload.' });
    return;
  }
  const id = newId('pre');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO editing_presets (id, user_id, name, is_system, settings_json, created_at)
    VALUES (?, ?, ?, 0, ?, ?)
  `).run(id, req.userId!, parsed.data.name, JSON.stringify(parsed.data.settings), now);
  res.status(201).json({
    id,
    name: parsed.data.name,
    isSystem: false,
    settings: parsed.data.settings,
    createdAt: now,
  });
});

app.delete('/api/presets/:id', requireAuth, (req, res) => {
  const result = db
    .prepare(`DELETE FROM editing_presets WHERE id = ? AND user_id = ? AND is_system = 0`)
    .run(req.params.id, req.userId!);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Custom preset not found.' });
    return;
  }
  res.json({ ok: true });
});

// ==========================================
// AUDIO LIBRARY (STRICT 3 BGM vs SFX RULE)
// ==========================================

function formatAudioRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    filename: r.filename,
    displayName: r.display_name,
    category: r.category,
    publicUrl: r.public_url,
    duration: Number(r.duration ?? 0),
    sizeBytes: Number(r.size_bytes ?? 0),
    format: r.format,
    sampleRate: r.sample_rate ?? null,
    tags: safeJsonParse<string[]>(r.tags_json as string, []),
    isSharedLibrary: Boolean(r.is_shared_library),
    createdAt: r.created_at,
  };
}

app.get('/api/audio', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT * FROM audio_assets
       WHERE is_shared_library = 1 OR user_id = ?
       ORDER BY CASE WHEN category = 'background_music' THEN 0 ELSE 1 END, display_name ASC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(rows.map(formatAudioRow));
});

app.post('/api/audio/scan', requireAuth, async (req, res) => {
  try {
    const count = await syncSharedAudioLibrary();
    logProcessingEvent(req.userId!, 'audio', 'library', `Scanned audio folder (${count} audio files indexed).`);
    const rows = db
      .prepare(
        `SELECT * FROM audio_assets
         WHERE is_shared_library = 1 OR user_id = ?
         ORDER BY CASE WHEN category = 'background_music' THEN 0 ELSE 1 END, display_name ASC`
      )
      .all(req.userId!) as Array<Record<string, unknown>>;
    res.json({ scannedCount: count, assets: rows.map(formatAudioRow) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Audio scan failed.' });
  }
});

app.post('/api/audio/upload', requireAuth, uploadAudio.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please select an audio file to upload.' });
      return;
    }
    const category = classifyAudioFile(req.file.originalname);
    const displayName = deriveDisplayName(req.file.originalname);
    const tags = deriveAudioTags(req.file.originalname, category);
    const id = newId('aud');
    const now = new Date().toISOString();
    const publicUrl = `/api/audio/stream/${encodeURIComponent(req.file.filename)}`;

    db.prepare(`
      INSERT INTO audio_assets (
        id, user_id, filename, display_name, category, file_path, public_url,
        duration, size_bytes, format, sample_rate, tags_json, is_shared_library, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, ?, 0, ?)
    `).run(
      id,
      req.userId!,
      req.file.filename,
      displayName,
      category,
      req.file.path,
      publicUrl,
      req.file.size,
      path.extname(req.file.filename).slice(1).toLowerCase(),
      JSON.stringify(tags),
      now
    );

    logProcessingEvent(req.userId!, 'audio', id, `Added "${displayName}" to ${category === 'background_music' ? 'Background Music' : 'Sound Effects'}.`);
    const row = db.prepare(`SELECT * FROM audio_assets WHERE id = ?`).get(id) as Record<string, unknown>;
    res.status(201).json(formatAudioRow(row));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Audio upload failed.' });
  }
});

app.get('/api/audio/stream/:filename', (req, res) => {
  try {
    const filename = path.basename(req.params.filename);
    const sharedCandidate = resolveSafeChildPath(getAudioLibraryDir(), filename);
    const uploadedCandidate = resolveSafeChildPath(AUDIO_UPLOADS_DIR, filename);
    const target = fs.existsSync(sharedCandidate)
      ? sharedCandidate
      : fs.existsSync(uploadedCandidate)
        ? uploadedCandidate
        : '';
    if (!target) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const ext = path.extname(target).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.m4a': 'audio/mp4',
      '.aac': 'audio/aac',
      '.ogg': 'audio/ogg',
      '.flac': 'audio/flac',
    };
    streamFileWithRanges(req, res, target, mimeMap[ext] || 'audio/mpeg');
  } catch {
    res.status(400).json({ error: 'Invalid audio file path.' });
  }
});

// ==========================================
// VIDEO IMPORT, LIBRARY & TRANSCRIPTS
// ==========================================

function formatVideoRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    streamerId: r.streamer_id,
    streamerName: r.streamer_name ?? null,
    sourceType: r.source_type,
    sourceUrl: r.source_url,
    title: r.title,
    description: r.description,
    duration: Number(r.duration ?? 0),
    width: Number(r.width ?? 0),
    height: Number(r.height ?? 0),
    fps: Number(r.fps ?? 0),
    sizeBytes: Number(r.size_bytes ?? 0),
    hasLocalMedia: Boolean(r.local_path && fs.existsSync(r.local_path as string)),
    hasThumbnail: Boolean(r.thumbnail_path && fs.existsSync(r.thumbnail_path as string)),
    processingStatus: r.processing_status,
    progress: Number(r.progress ?? 0),
    errorMessage: r.error_message || '',
    clipCount: Number(r.clip_count ?? 0),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

app.get('/api/videos', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT v.*, s.name as streamer_name,
        (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.user_id = v.user_id) as clip_count
       FROM videos v
       LEFT JOIN streamers s ON s.id = v.streamer_id
       WHERE v.user_id = ?
       ORDER BY v.created_at DESC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(rows.map(formatVideoRow));
});

app.get('/api/videos/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(
      `SELECT v.*, s.name as streamer_name,
        (SELECT COUNT(*) FROM clips c WHERE c.video_id = v.id AND c.user_id = v.user_id) as clip_count
       FROM videos v
       LEFT JOIN streamers s ON s.id = v.streamer_id
       WHERE v.id = ? AND v.user_id = ?`
    )
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  const transcript = db
    .prepare(`SELECT id, language, full_text, segments_json, words_json, created_at FROM transcripts WHERE video_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;

  res.json({
    ...formatVideoRow(row),
    transcript: transcript
      ? {
          id: transcript.id,
          language: transcript.language,
          fullText: transcript.full_text,
          segments: safeJsonParse(transcript.segments_json as string, []),
          words: safeJsonParse(transcript.words_json as string, []),
          createdAt: transcript.created_at,
        }
      : null,
  });
});

app.post('/api/videos/upload', requireAuth, uploadVideo.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Please select a video file to upload.' });
      return;
    }
    const videoId = newId('vid');
    const title = (typeof req.body?.title === 'string' && req.body.title.trim()) || path.basename(req.file.originalname, path.extname(req.file.originalname));
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const streamerId = typeof req.body?.streamerId === 'string' && req.body.streamerId.trim() ? req.body.streamerId.trim() : null;
    const now = new Date().toISOString();

    // Probe real video metadata with FFprobe
    const probed = await probeVideoFile(req.file.path);
    const thumbPath = await extractThumbnail(req.file.path, videoId, Math.min(2, probed.duration / 3));

    db.prepare(`
      INSERT INTO videos (
        id, user_id, streamer_id, source_type, source_url, title, description,
        duration, width, height, fps, local_path, thumbnail_path, size_bytes,
        processing_status, progress, error_message, created_at, updated_at
      ) VALUES (?, ?, ?, 'upload', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', 100, '', ?, ?)
    `).run(
      videoId,
      req.userId!,
      streamerId,
      title,
      description,
      probed.duration,
      probed.width,
      probed.height,
      probed.fps,
      req.file.path,
      thumbPath,
      req.file.size,
      now,
      now
    );

    logProcessingEvent(req.userId!, 'video', videoId, `Uploaded and probed "${title}" (${probed.width}x${probed.height}, ${probed.duration.toFixed(1)}s).`);
    const created = db.prepare(`SELECT v.*, s.name as streamer_name FROM videos v LEFT JOIN streamers s ON s.id = v.streamer_id WHERE v.id = ?`).get(videoId) as Record<string, unknown>;
    res.status(201).json(formatVideoRow(created));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Video upload failed.' });
  }
});

// Generate a real FFmpeg test pattern source video for immediate live editing/rendering tests
app.post('/api/videos/generate-sample', requireAuth, async (req, res) => {
  try {
    const schema = z.object({
      title: z.string().min(1).max(120).optional(),
      streamerId: z.string().nullable().optional(),
      duration: z.number().min(15).max(90).default(30),
    });
    const parsed = schema.safeParse(req.body ?? {});
    const videoId = newId('vid');
    const outPath = path.join(UPLOADS_DIR, `${videoId}.mp4`);
    const title = parsed.success && parsed.data.title ? parsed.data.title : 'FFmpeg Sample Source (30s)';
    const duration = parsed.success ? parsed.data.duration : 30;
    const streamerId = parsed.success ? parsed.data.streamerId ?? null : null;

    const probed = await generateSampleSourceVideo(outPath, duration);
    const thumbPath = await extractThumbnail(outPath, videoId, 2);
    const stat = fs.statSync(outPath);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO videos (
        id, user_id, streamer_id, source_type, source_url, title, description,
        duration, width, height, fps, local_path, thumbnail_path, size_bytes,
        processing_status, progress, error_message, created_at, updated_at
      ) VALUES (?, ?, ?, 'sample_ffmpeg', '', ?, 'Locally generated FFmpeg testsrc2 video for testing trimming, captions, audio mixing, and exports.', ?, ?, ?, ?, ?, ?, ?, 'completed', 100, '', ?, ?)
    `).run(
      videoId,
      req.userId!,
      streamerId,
      title,
      probed.duration,
      probed.width,
      probed.height,
      probed.fps,
      outPath,
      thumbPath,
      stat.size,
      now,
      now
    );

    // Seed an editable sample transcript aligned to the FFmpeg test source duration
    const cues = [
      { id: newId('seg'), start: 0.5, end: 4.5, text: 'Welcome back everyone, watch this next play carefully.' },
      { id: newId('seg'), start: 4.8, end: 9.2, text: 'I did not expect that timing to work at all.' },
      { id: newId('seg'), start: 9.6, end: 14.5, text: 'Here comes the moment the whole chat waited for.' },
      { id: newId('seg'), start: 15.0, end: 20.5, text: 'Wait for what happens right after the corner turn.' },
      { id: newId('seg'), start: 21.0, end: Math.min(28.5, probed.duration - 0.5), text: 'Clean finish—let us lock that clip in for Shorts.' },
    ];
    db.prepare(`
      INSERT INTO transcripts (id, video_id, user_id, language, full_text, segments_json, words_json, created_at)
      VALUES (?, ?, ?, 'en', ?, ?, '[]', ?)
    `).run(
      newId('trn'),
      videoId,
      req.userId!,
      cues.map((c) => c.text).join(' '),
      JSON.stringify(cues),
      now
    );

    logProcessingEvent(req.userId!, 'video', videoId, `Generated FFmpeg sample source "${title}" (${probed.duration.toFixed(1)}s).`);
    const created = db.prepare(`SELECT v.*, s.name as streamer_name FROM videos v LEFT JOIN streamers s ON s.id = v.streamer_id WHERE v.id = ?`).get(videoId) as Record<string, unknown>;
    res.status(201).json(formatVideoRow(created));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate FFmpeg sample video.' });
  }
});

// Authorised URL import (validates YouTube/Twitch URLs with SSRF protection, respects DRM/terms)
app.post('/api/videos/import-url', requireAuth, async (req, res) => {
  const schema = z.object({
    url: z.string().min(5).max(500),
    title: z.string().max(160).optional(),
    streamerId: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid URL.' });
    return;
  }

  const check = validateVideoSourceUrl(parsed.data.url);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }

  let fetchedTitle = parsed.data.title?.trim() || `${check.platform === 'youtube' ? 'YouTube' : 'Twitch'} Import ${check.videoId ?? ''}`.trim();
  let message = '';

  // Authorised public oEmbed metadata fetch for YouTube (strictly no DRM bypass or scraping)
  if (check.platform === 'youtube') {
    try {
      const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(check.normalizedUrl)}&format=json`;
      const oRes = await fetch(oembedUrl, { signal: AbortSignal.timeout(8000) });
      if (oRes.ok) {
        const meta = (await oRes.json()) as { title?: string; author_name?: string };
        if (meta.title && !parsed.data.title) {
          fetchedTitle = meta.title;
        }
        message = `Verified metadata via YouTube oEmbed${meta.author_name ? ` (${meta.author_name})` : ''}. Attach your authorised local source file in Video Library to render clips with FFmpeg.`;
      }
    } catch {
      message = 'URL validated. Metadata could not be fetched automatically; attach your authorised local video file to run FFmpeg rendering.';
    }
  } else {
    message = process.env.TWITCH_CLIENT_ID
      ? 'Twitch URL validated. Configure creator-authorised VOD access or upload the downloaded recording to render clips.'
      : 'Twitch URL validated. Add TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in server environment variables for API metadata, or upload your VOD file directly.';
  }

  const videoId = newId('vid');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO videos (
      id, user_id, streamer_id, source_type, source_url, title, description,
      duration, width, height, fps, local_path, thumbnail_path, size_bytes,
      processing_status, progress, error_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, '', '', 0, 'queued', 0, ?, ?, ?)
  `).run(
    videoId,
    req.userId!,
    parsed.data.streamerId ?? null,
    check.platform,
    check.normalizedUrl,
    fetchedTitle,
    message,
    message,
    now,
    now
  );

  logProcessingEvent(req.userId!, 'video', videoId, `Imported ${check.platform} URL: ${fetchedTitle}`);
  const created = db.prepare(`SELECT v.*, s.name as streamer_name FROM videos v LEFT JOIN streamers s ON s.id = v.streamer_id WHERE v.id = ?`).get(videoId) as Record<string, unknown>;
  res.status(201).json(formatVideoRow(created));
});

app.put('/api/videos/:id/transcript', requireAuth, (req, res) => {
  const video = db.prepare(`SELECT id FROM videos WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!);
  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  const schema = z.object({
    language: z.string().default('en'),
    segments: z.array(
      z.object({
        id: z.string().optional(),
        start: z.number().nonnegative(),
        end: z.number().positive(),
        text: z.string(),
      })
    ),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid transcript segments.' });
    return;
  }
  const cleanSegments = parsed.data.segments.map((s) => ({
    id: s.id || newId('seg'),
    start: s.start,
    end: s.end,
    text: s.text,
  }));
  const fullText = cleanSegments.map((s) => s.text).join(' ');
  const now = new Date().toISOString();
  db.prepare(`DELETE FROM transcripts WHERE video_id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  db.prepare(`
    INSERT INTO transcripts (id, video_id, user_id, language, full_text, segments_json, words_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '[]', ?)
  `).run(newId('trn'), req.params.id, req.userId!, parsed.data.language, fullText, JSON.stringify(cleanSegments), now);

  logProcessingEvent(req.userId!, 'video', req.params.id, `Saved transcript (${cleanSegments.length} segments).`);
  res.json({ language: parsed.data.language, fullText, segments: cleanSegments });
});

app.post('/api/videos/:id/analyze', requireAuth, async (req, res) => {
  const video = db
    .prepare(`SELECT v.*, s.niche as streamer_niche, s.configuration_json as streamer_config FROM videos v LEFT JOIN streamers s ON s.id = v.streamer_id WHERE v.id = ? AND v.user_id = ?`)
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;

  if (!video) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }

  const transcript = db
    .prepare(`SELECT full_text, segments_json FROM transcripts WHERE video_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(req.params.id, req.userId!) as { full_text: string; segments_json: string } | undefined;

  const duration = Math.max(10, Number(video.duration ?? 30));
  const streamerCfg = safeJsonParse<Record<string, unknown>>(video.streamer_config as string, {});
  const niche = String(video.streamer_niche || 'Gaming');
  const preferredDuration = Number(streamerCfg.preferredDuration || 30);
  const defaultTemplate = String(streamerCfg.defaultTemplate || 'Gaming Fast');
  const defaultAspectRatio = String(streamerCfg.preferredAspectRatio || '9:16');

  const presetRow = db
    .prepare(`SELECT settings_json FROM editing_presets WHERE name = ? AND (is_system = 1 OR user_id = ?) LIMIT 1`)
    .get(defaultTemplate, req.userId!) as { settings_json: string } | undefined;
  const baseStyle = presetRow ? safeJsonParse<ClipStyleConfig>(presetRow.settings_json, {}) : {};

  const aiCfg = getActiveAiProvider(req.userId!);
  let usedMode: 'ai' | 'local_segmentation' = 'local_segmentation';
  let candidates: Array<{
    startTime: number;
    endTime: number;
    title: string;
    description: string;
    category: string;
    aiExplanation: string;
    confidenceScore: number;
    hookStart: number | null;
    hookEnd: number | null;
    hookOverlayText: string;
    suggestedCaptionStyle: string;
  }> = [];

  if (aiCfg && transcript?.full_text) {
    try {
      const segs = safeJsonParse<SubtitleCue[]>(transcript.segments_json, []);
      const formattedTranscript = segs
        .map((s) => `[${s.start.toFixed(1)}s - ${s.end.toFixed(1)}s] ${s.text}`)
        .join('\n');
      const result = await detectHighlightsWithAi(aiCfg, formattedTranscript || transcript.full_text, duration, niche, preferredDuration);
      candidates = result.highlights.map((h) => ({
        startTime: Math.max(0, Math.min(h.startTime, duration - 2)),
        endTime: Math.max(h.startTime + 2, Math.min(h.endTime, duration)),
        title: h.title,
        description: h.description,
        category: h.category,
        aiExplanation: h.aiExplanation,
        confidenceScore: h.confidenceScore,
        hookStart: h.hookStart ?? null,
        hookEnd: h.hookEnd ?? null,
        hookOverlayText: h.hookOverlayText,
        suggestedCaptionStyle: h.suggestedCaptionStyle || defaultTemplate,
      }));
      usedMode = 'ai';
    } catch (err) {
      logProcessingEvent(
        req.userId!,
        'video',
        req.params.id,
        `AI highlight detection failed (${err instanceof Error ? err.message : 'unknown error'}); fell back to local timeline segmentation.`,
        'warn'
      );
    }
  }

  if (candidates.length === 0) {
    const windowSize = Math.min(duration, Math.max(8, Math.min(preferredDuration, Math.round(duration / 2))));
    const firstEnd = Math.min(duration, windowSize);
    candidates.push({
      startTime: 0,
      endTime: firstEnd,
      title: `${video.title} — Opening Segment`,
      description: 'Generated via local timeline segmentation. Connect an AI provider in AI Settings for transcript-aware highlight scoring.',
      category: 'Manual Cut',
      aiExplanation: aiCfg
        ? 'No transcript was available for AI scoring; created an editable starting segment.'
        : 'No AI provider is configured; created an editable starting segment for manual refinement.',
      confidenceScore: 0,
      hookStart: firstEnd > 8 ? Number((firstEnd * 0.6).toFixed(1)) : null,
      hookEnd: firstEnd > 8 ? Number(Math.min(firstEnd, firstEnd * 0.6 + 3).toFixed(1)) : null,
      hookOverlayText: '',
      suggestedCaptionStyle: defaultTemplate,
    });
    if (duration >= 20) {
      const s2 = Math.max(0, duration - windowSize);
      candidates.push({
        startTime: Number(s2.toFixed(1)),
        endTime: Number(duration.toFixed(1)),
        title: `${video.title} — Closing Moment`,
        description: 'Second candidate window extracted locally so you can trim, style, and export immediately.',
        category: 'Manual Cut',
        aiExplanation: 'Local segmentation candidate ready for manual review and timing adjustments.',
        confidenceScore: 0,
        hookStart: null,
        hookEnd: null,
        hookOverlayText: '',
        suggestedCaptionStyle: defaultTemplate,
      });
    }
  }

  const transcriptSegments = transcript ? safeJsonParse<SubtitleCue[]>(transcript.segments_json, []) : [];
  const createdClips: Array<Record<string, unknown>> = [];
  const now = new Date().toISOString();

  for (const c of candidates) {
    const clipId = newId('clp');
    const alignedSubs = transcriptSegments
      .filter((seg) => seg.end > c.startTime && seg.start < c.endTime)
      .map((seg) => ({
        id: newId('sub'),
        start: Number(Math.max(0, seg.start - c.startTime).toFixed(2)),
        end: Number(Math.min(c.endTime - c.startTime, seg.end - c.startTime).toFixed(2)),
        text: seg.text,
      }));

    db.prepare(`
      INSERT INTO clips (
        id, video_id, user_id, streamer_id, start_time, end_time, title, description,
        category, ai_explanation, confidence_score, hook_mode, hook_start, hook_end,
        hook_overlay_text, editing_preset, aspect_ratio, custom_width, custom_height,
        resolution, export_format, fps, crf, subtitles_json, style_json, music_config_json,
        sfx_events_json, output_path, status, export_progress, error_message, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, ?, ?, ?, ?, 1080, 1920, '1080p', 'mp4', 30, 22, ?, ?, '{}', '[]', '', 'candidate', 0, '', ?, ?)
    `).run(
      clipId,
      req.params.id,
      req.userId!,
      video.streamer_id ? String(video.streamer_id) : null,
      c.startTime,
      c.endTime,
      c.title,
      c.description,
      c.category,
      c.aiExplanation,
      c.confidenceScore,
      c.hookStart,
      c.hookEnd,
      c.hookOverlayText,
      c.suggestedCaptionStyle,
      defaultAspectRatio,
      JSON.stringify(alignedSubs),
      JSON.stringify(baseStyle),
      now,
      now
    );
    const created = db.prepare(`SELECT c.*, v.title as video_title, s.name as streamer_name FROM clips c LEFT JOIN videos v ON v.id = c.video_id LEFT JOIN streamers s ON s.id = c.streamer_id WHERE c.id = ?`).get(clipId) as Record<string, unknown>;
    createdClips.push(formatClipRow(created));
  }

  logProcessingEvent(
    req.userId!,
    'video',
    req.params.id,
    `Generated ${createdClips.length} candidate clips (${usedMode === 'ai' ? 'AI provider' : 'local segmentation'}).`
  );

  res.json({ mode: usedMode, clips: createdClips });
});

app.delete('/api/videos/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(`SELECT local_path, thumbnail_path FROM videos WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as { local_path: string; thumbnail_path: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Video not found.' });
    return;
  }
  db.prepare(`DELETE FROM videos WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  if (row.thumbnail_path && fs.existsSync(row.thumbnail_path)) {
    try {
      fs.unlinkSync(row.thumbnail_path);
    } catch {
      // ignore cleanup error
    }
  }
  res.json({ ok: true });
});

// Media streaming (with Range support)
app.get('/api/media/video/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(`SELECT local_path FROM videos WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as { local_path: string } | undefined;
  if (!row?.local_path) {
    res.status(404).json({ error: 'Source video file not available.' });
    return;
  }
  try {
    const safePath = resolveSafeChildPath(UPLOADS_DIR, path.basename(row.local_path));
    const ext = path.extname(safePath).toLowerCase();
    const mime = ext === '.webm' ? 'video/webm' : ext === '.mov' ? 'video/quicktime' : 'video/mp4';
    streamFileWithRanges(req, res, safePath, mime);
  } catch {
    res.status(403).json({ error: 'Access denied.' });
  }
});

app.get('/api/media/thumbnail/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(`SELECT thumbnail_path FROM videos WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as { thumbnail_path: string } | undefined;
  if (!row?.thumbnail_path) {
    res.status(404).json({ error: 'Thumbnail not found.' });
    return;
  }
  try {
    const safePath = resolveSafeChildPath(THUMBS_DIR, path.basename(row.thumbnail_path));
    streamFileWithRanges(req, res, safePath, 'image/jpeg');
  } catch {
    res.status(403).json({ error: 'Access denied.' });
  }
});

app.get('/api/media/clip/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(`SELECT output_path, export_format FROM clips WHERE id = ? AND user_id = ?`)
    .get(req.params.id, req.userId!) as { output_path: string; export_format: string } | undefined;
  if (!row?.output_path) {
    res.status(404).json({ error: 'Exported clip file not found.' });
    return;
  }
  try {
    const safePath = resolveSafeChildPath(EXPORTS_DIR, path.basename(row.output_path));
    const mime = row.export_format === 'webm' ? 'video/webm' : row.export_format === 'mov' ? 'video/quicktime' : 'video/mp4';
    streamFileWithRanges(req, res, safePath, mime);
  } catch {
    res.status(403).json({ error: 'Access denied.' });
  }
});

// ==========================================
// CLIPS, EDITOR, SUBTITLES, AUTO-AUDIO, FFMPEG EXPORT
// ==========================================

function formatClipRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    videoId: r.video_id,
    videoTitle: r.video_title ?? '',
    videoDuration: Number(r.video_duration ?? 0),
    streamerId: r.streamer_id,
    streamerName: r.streamer_name ?? null,
    startTime: Number(r.start_time ?? 0),
    endTime: Number(r.end_time ?? 0),
    title: r.title,
    description: r.description,
    category: r.category,
    aiExplanation: r.ai_explanation,
    confidenceScore: Number(r.confidence_score ?? 0),
    hookMode: r.hook_mode,
    hookStart: r.hook_start ?? null,
    hookEnd: r.hook_end ?? null,
    hookOverlayText: r.hook_overlay_text ?? '',
    editingPreset: r.editing_preset,
    aspectRatio: r.aspect_ratio,
    customWidth: Number(r.custom_width ?? 1080),
    customHeight: Number(r.custom_height ?? 1920),
    resolution: r.resolution,
    exportFormat: r.export_format,
    fps: Number(r.fps ?? 30),
    crf: Number(r.crf ?? 22),
    subtitles: safeJsonParse<SubtitleCue[]>(r.subtitles_json as string, []),
    style: safeJsonParse<ClipStyleConfig>(r.style_json as string, {}),
    musicConfig: safeJsonParse<MusicConfig>(r.music_config_json as string, {}),
    sfxEvents: safeJsonParse<SfxEvent[]>(r.sfx_events_json as string, []),
    hasExportedFile: Boolean(r.output_path && fs.existsSync(r.output_path as string)),
    status: r.status,
    exportProgress: Number(r.export_progress ?? 0),
    errorMessage: r.error_message || '',
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

app.get('/api/clips', requireAuth, (req, res) => {
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
  const sql = statusFilter
    ? `SELECT c.*, v.title as video_title, v.duration as video_duration, s.name as streamer_name
       FROM clips c
       LEFT JOIN videos v ON v.id = c.video_id
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE c.user_id = ? AND c.status = ?
       ORDER BY c.created_at DESC`
    : `SELECT c.*, v.title as video_title, v.duration as video_duration, s.name as streamer_name
       FROM clips c
       LEFT JOIN videos v ON v.id = c.video_id
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE c.user_id = ?
       ORDER BY c.created_at DESC`;
  const rows = (statusFilter
    ? db.prepare(sql).all(req.userId!, statusFilter)
    : db.prepare(sql).all(req.userId!)) as Array<Record<string, unknown>>;
  res.json(rows.map(formatClipRow));
});

app.get('/api/clips/:id', requireAuth, (req, res) => {
  const row = db
    .prepare(
      `SELECT c.*, v.title as video_title, v.duration as video_duration, s.name as streamer_name
       FROM clips c
       LEFT JOIN videos v ON v.id = c.video_id
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE c.id = ? AND c.user_id = ?`
    )
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }
  res.json(formatClipRow(row));
});

app.post('/api/clips', requireAuth, (req, res) => {
  const schema = z.object({
    videoId: z.string().min(1),
    title: z.string().min(1).max(160),
    startTime: z.number().nonnegative().default(0),
    endTime: z.number().positive().default(15),
    streamerId: z.string().nullable().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid clip parameters.' });
    return;
  }
  const video = db.prepare(`SELECT id, duration, streamer_id FROM videos WHERE id = ? AND user_id = ?`).get(parsed.data.videoId, req.userId!) as
    | { id: string; duration: number; streamer_id: string | null }
    | undefined;
  if (!video) {
    res.status(404).json({ error: 'Source video not found.' });
    return;
  }
  const clipId = newId('clp');
  const now = new Date().toISOString();
  const endTime = video.duration > 0 ? Math.min(video.duration, parsed.data.endTime) : parsed.data.endTime;
  const preset = db.prepare(`SELECT settings_json FROM editing_presets WHERE id = 'preset_gaming_fast'`).get() as { settings_json: string } | undefined;

  db.prepare(`
    INSERT INTO clips (
      id, video_id, user_id, streamer_id, start_time, end_time, title, description,
      category, ai_explanation, confidence_score, hook_mode, hook_start, hook_end,
      hook_overlay_text, editing_preset, aspect_ratio, custom_width, custom_height,
      resolution, export_format, fps, crf, subtitles_json, style_json, music_config_json,
      sfx_events_json, output_path, status, export_progress, error_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '', 'Manual', '', 0, 'none', NULL, NULL, '', 'Gaming Fast', '9:16', 1080, 1920, '1080p', 'mp4', 30, 22, '[]', ?, '{}', '[]', '', 'approved', 0, '', ?, ?)
  `).run(
    clipId,
    video.id,
    req.userId!,
    parsed.data.streamerId ?? video.streamer_id,
    parsed.data.startTime,
    Math.max(parsed.data.startTime + 1, endTime),
    parsed.data.title,
    preset?.settings_json || '{}',
    now,
    now
  );

  const created = db
    .prepare(`SELECT c.*, v.title as video_title, v.duration as video_duration, s.name as streamer_name FROM clips c LEFT JOIN videos v ON v.id = c.video_id LEFT JOIN streamers s ON s.id = c.streamer_id WHERE c.id = ?`)
    .get(clipId) as Record<string, unknown>;
  res.status(201).json(formatClipRow(created));
});

app.patch('/api/clips/:id', requireAuth, (req, res) => {
  const existing = db.prepare(`SELECT * FROM clips WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }

  const schema = z.object({
    title: z.string().min(1).max(160).optional(),
    description: z.string().max(1000).optional(),
    streamerId: z.string().nullable().optional(),
    startTime: z.number().nonnegative().optional(),
    endTime: z.number().positive().optional(),
    hookMode: z.enum(['auto', 'manual', 'none']).optional(),
    hookStart: z.number().nonnegative().nullable().optional(),
    hookEnd: z.number().positive().nullable().optional(),
    hookOverlayText: z.string().max(120).optional(),
    editingPreset: z.string().max(80).optional(),
    aspectRatio: z.string().max(20).optional(),
    customWidth: z.number().min(128).max(3840).optional(),
    customHeight: z.number().min(128).max(3840).optional(),
    resolution: z.enum(['720p', '1080p', '1440p', '2160p']).optional(),
    exportFormat: z.enum(['mp4', 'mov', 'webm']).optional(),
    fps: z.number().min(24).max(60).optional(),
    crf: z.number().min(16).max(35).optional(),
    status: z.enum(['candidate', 'approved', 'rejected', 'editing', 'exporting', 'exported', 'failed']).optional(),
    subtitles: z.array(z.object({ id: z.string(), start: z.number(), end: z.number(), text: z.string() })).optional(),
    style: z.record(z.string(), z.unknown()).optional(),
    musicConfig: z.record(z.string(), z.unknown()).optional(),
    sfxEvents: z
      .array(
        z.object({
          id: z.string(),
          assetId: z.string(),
          timestamp: z.number().nonnegative(),
          volume: z.number().min(0).max(1.5),
          fadeOut: z.number().optional(),
        })
      )
      .optional(),
  });

  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid clip update.' });
    return;
  }
  const d = parsed.data;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE clips SET
      title = ?, description = ?, streamer_id = ?, start_time = ?, end_time = ?,
      hook_mode = ?, hook_start = ?, hook_end = ?, hook_overlay_text = ?,
      editing_preset = ?, aspect_ratio = ?, custom_width = ?, custom_height = ?,
      resolution = ?, export_format = ?, fps = ?, crf = ?, status = ?,
      subtitles_json = ?, style_json = ?, music_config_json = ?, sfx_events_json = ?,
      updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    d.title ?? String(existing.title ?? ''),
    d.description ?? String(existing.description ?? ''),
    d.streamerId !== undefined ? d.streamerId : existing.streamer_id ? String(existing.streamer_id) : null,
    d.startTime ?? Number(existing.start_time ?? 0),
    d.endTime ?? Number(existing.end_time ?? 0),
    d.hookMode ?? String(existing.hook_mode ?? 'auto'),
    d.hookStart !== undefined ? d.hookStart : typeof existing.hook_start === 'number' ? existing.hook_start : null,
    d.hookEnd !== undefined ? d.hookEnd : typeof existing.hook_end === 'number' ? existing.hook_end : null,
    d.hookOverlayText ?? String(existing.hook_overlay_text ?? ''),
    d.editingPreset ?? String(existing.editing_preset ?? 'Gaming Fast'),
    d.aspectRatio ?? String(existing.aspect_ratio ?? '9:16'),
    d.customWidth ?? Number(existing.custom_width ?? 1080),
    d.customHeight ?? Number(existing.custom_height ?? 1920),
    d.resolution ?? String(existing.resolution ?? '1080p'),
    d.exportFormat ?? String(existing.export_format ?? 'mp4'),
    d.fps ?? Number(existing.fps ?? 30),
    d.crf ?? Number(existing.crf ?? 22),
    d.status ?? String(existing.status ?? 'candidate'),
    d.subtitles ? JSON.stringify(d.subtitles) : String(existing.subtitles_json ?? '[]'),
    d.style ? JSON.stringify(d.style) : String(existing.style_json ?? '{}'),
    d.musicConfig ? JSON.stringify(d.musicConfig) : String(existing.music_config_json ?? '{}'),
    d.sfxEvents ? JSON.stringify(d.sfxEvents) : String(existing.sfx_events_json ?? '[]'),
    now,
    req.params.id,
    req.userId!
  );

  const updated = db
    .prepare(`SELECT c.*, v.title as video_title, v.duration as video_duration, s.name as streamer_name FROM clips c LEFT JOIN videos v ON v.id = c.video_id LEFT JOIN streamers s ON s.id = c.streamer_id WHERE c.id = ?`)
    .get(req.params.id) as Record<string, unknown>;
  res.json(formatClipRow(updated));
});

app.delete('/api/clips/:id', requireAuth, (req, res) => {
  const row = db.prepare(`SELECT output_path FROM clips WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as { output_path: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }
  db.prepare(`DELETE FROM clips WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  if (row.output_path && fs.existsSync(row.output_path)) {
    try {
      fs.unlinkSync(row.output_path);
    } catch {
      // ignore
    }
  }
  res.json({ ok: true });
});

app.get('/api/clips/:id/subtitles.srt', requireAuth, (req, res) => {
  const row = db.prepare(`SELECT title, subtitles_json FROM clips WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as { title: string; subtitles_json: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }
  const srt = buildSrtContent(safeJsonParse<SubtitleCue[]>(row.subtitles_json, []));
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${row.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.srt"`);
  res.send(srt);
});

app.get('/api/clips/:id/subtitles.ass', requireAuth, (req, res) => {
  const row = db.prepare(`SELECT title, subtitles_json, style_json, hook_overlay_text FROM clips WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as { title: string; subtitles_json: string; style_json: string; hook_overlay_text: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }
  const ass = buildAssContent(
    safeJsonParse<SubtitleCue[]>(row.subtitles_json, []),
    safeJsonParse<ClipStyleConfig>(row.style_json, {}),
    1080,
    1920,
    row.hook_overlay_text || '',
    3
  );
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${row.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.ass"`);
  res.send(ass);
});

// Smart audio selection using configured AI provider (or deterministic tag match fallback)
app.post('/api/clips/:id/auto-audio', requireAuth, async (req, res) => {
  const clip = db.prepare(`SELECT * FROM clips WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!clip) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }
  const assets = db
    .prepare(`SELECT * FROM audio_assets WHERE is_shared_library = 1 OR user_id = ?`)
    .all(req.userId!) as Array<Record<string, unknown>>;

  const bgm = assets.filter((a) => a.category === 'background_music');
  const sfx = assets.filter((a) => a.category === 'sound_effect');
  const clipDuration = Math.max(2, Number(clip.end_time) - Number(clip.start_time));

  const aiCfg = getActiveAiProvider(req.userId!);
  if (aiCfg && bgm.length > 0 && sfx.length > 0) {
    try {
      const suggestion = await selectAudioWithAi(
        aiCfg,
        String(clip.title),
        String(clip.description || ''),
        clipDuration,
        bgm.map((b) => ({ filename: String(b.filename), displayName: String(b.display_name), tags: safeJsonParse<string[]>(b.tags_json as string, []) })),
        sfx.map((s) => ({ filename: String(s.filename), displayName: String(s.display_name), tags: safeJsonParse<string[]>(s.tags_json as string, []) }))
      );

      const chosenBgm = bgm.find((b) => b.filename === suggestion.backgroundMusicFilename);
      const chosenSfx = suggestion.sfxSuggestions
        .map((ev) => {
          const asset = sfx.find((s) => s.filename === ev.filename);
          if (!asset) return null;
          return {
            id: newId('sfx'),
            assetId: String(asset.id),
            timestamp: Math.min(Math.max(0, ev.timestamp), Math.max(0, clipDuration - 0.5)),
            volume: ev.volume,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      res.json({
        mode: 'ai',
        reason: suggestion.musicReason,
        musicConfig: chosenBgm
          ? { assetId: String(chosenBgm.id), volume: 0.14, fadeIn: 1, fadeOut: 1.5, startOffset: 0, loop: true, ducking: true }
          : {},
        sfxEvents: chosenSfx,
      });
      return;
    } catch {
      // fall through to deterministic matcher
    }
  }

  // Deterministic content-tag match strictly respecting BGM vs SFX separation
  const text = `${clip.title} ${clip.description} ${clip.category}`.toLowerCase();
  const pickedBgm =
    text.includes('chill') || text.includes('gaming')
      ? bgm.find((b) => String(b.filename).toLowerCase().includes('ts_pmo')) || bgm[0]
      : text.includes('story') || text.includes('talk')
        ? bgm.find((b) => String(b.filename).toLowerCase().includes('tamar')) || bgm[0]
        : bgm.find((b) => String(b.filename).toLowerCase().includes('say_goodbye')) || bgm[0];

  const pickedSfx = sfx.find((s) => /vine|boom|alert|ding/.test(String(s.filename).toLowerCase())) || sfx[0];
  res.json({
    mode: 'tag_match',
    reason: pickedBgm
      ? `Selected "${pickedBgm.display_name}" from Background Music${pickedSfx ? ` and "${pickedSfx.display_name}" from Sound Effects` : ''} based on clip metadata tags.`
      : 'No background music tracks found in Audio Library.',
    musicConfig: pickedBgm
      ? { assetId: String(pickedBgm.id), volume: 0.14, fadeIn: 1, fadeOut: 1.5, startOffset: 0, loop: true, ducking: true }
      : {},
    sfxEvents: pickedSfx
      ? [{ id: newId('sfx'), assetId: String(pickedSfx.id), timestamp: Number(Math.min(2, clipDuration * 0.25).toFixed(1)), volume: 0.55 }]
      : [],
  });
});

// Real async FFmpeg export endpoint
app.post('/api/clips/:id/export', requireAuth, (req, res) => {
  const clip = db
    .prepare(
      `SELECT c.*, v.local_path as source_video_path
       FROM clips c
       JOIN videos v ON v.id = c.video_id
       WHERE c.id = ? AND c.user_id = ?`
    )
    .get(req.params.id, req.userId!) as Record<string, unknown> | undefined;

  if (!clip) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }

  const sourcePath = String(clip.source_video_path || '');
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    res.status(400).json({ error: 'Source video file is missing. Upload a local video or generate an FFmpeg sample source first.' });
    return;
  }

  const userId = req.userId!;
  const clipId = String(clip.id);
  const now = new Date().toISOString();

  db.prepare(`UPDATE clips SET status = 'exporting', export_progress = 10, error_message = '', updated_at = ? WHERE id = ? AND user_id = ?`).run(now, clipId, userId);
  logProcessingEvent(userId, 'clip', clipId, `Started FFmpeg render for "${clip.title}" (${clip.aspect_ratio}, ${clip.resolution}, ${String(clip.export_format).toUpperCase()}).`);

  // Run render asynchronously so the HTTP response does not block
  setImmediate(async () => {
    try {
      const musicCfg = safeJsonParse<MusicConfig>(clip.music_config_json as string, {});
      if (musicCfg.assetId) {
        const asset = db
          .prepare(`SELECT file_path, category FROM audio_assets WHERE id = ? AND (is_shared_library = 1 OR user_id = ?)`)
          .get(musicCfg.assetId, userId) as { file_path: string; category: string } | undefined;
        if (asset && asset.category === 'background_music') {
          musicCfg.filePath = asset.file_path;
        }
      }

      const rawSfx = safeJsonParse<SfxEvent[]>(clip.sfx_events_json as string, []);
      const resolvedSfx: SfxEvent[] = [];
      for (const sfx of rawSfx) {
        const asset = db
          .prepare(`SELECT file_path, category FROM audio_assets WHERE id = ? AND (is_shared_library = 1 OR user_id = ?)`)
          .get(sfx.assetId, userId) as { file_path: string; category: string } | undefined;
        if (asset && asset.category === 'sound_effect') {
          resolvedSfx.push({ ...sfx, filePath: asset.file_path });
        }
      }

      db.prepare(`UPDATE clips SET export_progress = 40, updated_at = ? WHERE id = ?`).run(new Date().toISOString(), clipId);

      const rendered = await renderClipWithFfmpeg({
        clipId,
        sourceVideoPath: sourcePath,
        startTime: Number(clip.start_time),
        endTime: Number(clip.end_time),
        hookMode: (clip.hook_mode as 'auto' | 'manual' | 'none') || 'none',
        hookStart: typeof clip.hook_start === 'number' ? clip.hook_start : null,
        hookEnd: typeof clip.hook_end === 'number' ? clip.hook_end : null,
        hookOverlayText: String(clip.hook_overlay_text || ''),
        aspectRatio: String(clip.aspect_ratio || '9:16'),
        resolution: String(clip.resolution || '1080p'),
        customWidth: Number(clip.custom_width || 1080),
        customHeight: Number(clip.custom_height || 1920),
        exportFormat: (clip.export_format as 'mp4' | 'mov' | 'webm') || 'mp4',
        fps: Number(clip.fps || 30),
        crf: Number(clip.crf || 22),
        style: safeJsonParse<ClipStyleConfig>(clip.style_json as string, {}),
        subtitles: safeJsonParse<SubtitleCue[]>(clip.subtitles_json as string, []),
        music: musicCfg,
        sfxEvents: resolvedSfx,
      });

      db.prepare(`UPDATE clips SET output_path = ?, status = 'exported', export_progress = 100, error_message = '', updated_at = ? WHERE id = ?`).run(
        rendered.outputPath,
        new Date().toISOString(),
        clipId
      );
      logProcessingEvent(userId, 'clip', clipId, `Exported "${clip.title}" (${(rendered.sizeBytes / 1024 / 1024).toFixed(2)} MB, ${rendered.duration.toFixed(1)}s).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'FFmpeg render failed.';
      db.prepare(`UPDATE clips SET status = 'failed', export_progress = 0, error_message = ?, updated_at = ? WHERE id = ?`).run(
        msg.slice(0, 500),
        new Date().toISOString(),
        clipId
      );
      logProcessingEvent(userId, 'clip', clipId, `FFmpeg export failed for "${clip.title}": ${msg.slice(0, 200)}`, 'error');
    }
  });

  res.status(202).json({ status: 'exporting', message: 'Render job started with FFmpeg.' });
});

// ==========================================
// AI PROVIDERS (PROVIDER-INDEPENDENT, NO GEMINI)
// ==========================================

app.get('/api/ai-providers', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, name, provider, endpoint, key_preview, encrypted_api_key, model,
              temperature, max_tokens, timeout_seconds, is_active,
              last_test_status, last_test_message, last_tested_at, created_at, updated_at
       FROM ai_providers
       WHERE user_id = ?
       ORDER BY is_active DESC, updated_at DESC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;

  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      provider: r.provider,
      endpoint: r.endpoint,
      hasApiKey: Boolean(r.encrypted_api_key),
      keyPreview: r.key_preview || '',
      model: r.model,
      temperature: Number(r.temperature),
      maxTokens: Number(r.max_tokens),
      timeoutSeconds: Number(r.timeout_seconds),
      isActive: Boolean(r.is_active),
      lastTestStatus: r.last_test_status || '',
      lastTestMessage: r.last_test_message || '',
      lastTestedAt: r.last_tested_at || null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))
  );
});

const aiProviderSchema = z.object({
  name: z.string().min(1).max(80),
  provider: z.enum(['openai_compatible', 'anthropic', 'ollama', 'custom']),
  endpoint: z.string().min(5).max(300),
  apiKey: z.string().max(400).optional(),
  model: z.string().min(1).max(120),
  temperature: z.number().min(0).max(2).default(0.4),
  maxTokens: z.number().min(128).max(16384).default(2048),
  timeoutSeconds: z.number().min(5).max(120).default(45),
  isActive: z.boolean().default(true),
});

app.post('/api/ai-providers', requireAuth, (req, res) => {
  const parsed = aiProviderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AI provider settings.' });
    return;
  }
  const check = validateAiEndpointUrl(parsed.data.endpoint, parsed.data.provider);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return;
  }
  const id = newId('aip');
  const now = new Date().toISOString();
  const apiKey = parsed.data.apiKey?.trim() || '';
  const encrypted = apiKey ? encryptSecret(apiKey) : '';
  const preview = apiKey ? maskSecret(apiKey) : '';

  if (parsed.data.isActive) {
    db.prepare(`UPDATE ai_providers SET is_active = 0 WHERE user_id = ?`).run(req.userId!);
  }

  db.prepare(`
    INSERT INTO ai_providers (
      id, user_id, name, provider, endpoint, encrypted_api_key, key_preview, model,
      temperature, max_tokens, timeout_seconds, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.userId!,
    parsed.data.name,
    parsed.data.provider,
    check.normalizedUrl,
    encrypted,
    preview,
    parsed.data.model,
    parsed.data.temperature,
    parsed.data.maxTokens,
    parsed.data.timeoutSeconds,
    parsed.data.isActive ? 1 : 0,
    now,
    now
  );

  logProcessingEvent(req.userId!, 'ai_provider', id, `Added AI provider "${parsed.data.name}" (${parsed.data.model}).`);
  res.status(201).json({ id, hasApiKey: Boolean(apiKey), keyPreview: preview });
});

app.patch('/api/ai-providers/:id', requireAuth, (req, res) => {
  const existing = db.prepare(`SELECT * FROM ai_providers WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'AI provider not found.' });
    return;
  }
  const parsed = aiProviderSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid provider update.' });
    return;
  }
  const d = parsed.data;
  const provider = d.provider ?? (existing.provider as SupportedProvider);
  let endpoint = existing.endpoint as string;
  if (d.endpoint) {
    const check = validateAiEndpointUrl(d.endpoint, provider);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    endpoint = check.normalizedUrl;
  }

  let encrypted = existing.encrypted_api_key as string;
  let preview = existing.key_preview as string;
  if (d.apiKey !== undefined) {
    const trimmed = d.apiKey.trim();
    encrypted = trimmed ? encryptSecret(trimmed) : '';
    preview = trimmed ? maskSecret(trimmed) : '';
  }

  if (d.isActive) {
    db.prepare(`UPDATE ai_providers SET is_active = 0 WHERE user_id = ?`).run(req.userId!);
  }

  db.prepare(`
    UPDATE ai_providers
    SET name = ?, provider = ?, endpoint = ?, encrypted_api_key = ?, key_preview = ?, model = ?,
        temperature = ?, max_tokens = ?, timeout_seconds = ?, is_active = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `).run(
    d.name ?? String(existing.name ?? ''),
    provider,
    endpoint,
    encrypted,
    preview,
    d.model ?? String(existing.model ?? ''),
    d.temperature ?? Number(existing.temperature ?? 0.4),
    d.maxTokens ?? Number(existing.max_tokens ?? 2048),
    d.timeoutSeconds ?? Number(existing.timeout_seconds ?? 45),
    d.isActive !== undefined ? (d.isActive ? 1 : 0) : Number(existing.is_active ?? 0),
    new Date().toISOString(),
    req.params.id,
    req.userId!
  );
  res.json({ ok: true, hasApiKey: Boolean(encrypted), keyPreview: preview });
});

app.post('/api/ai-providers/:id/activate', requireAuth, (req, res) => {
  const existing = db.prepare(`SELECT id FROM ai_providers WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!);
  if (!existing) {
    res.status(404).json({ error: 'AI provider not found.' });
    return;
  }
  db.prepare(`UPDATE ai_providers SET is_active = 0 WHERE user_id = ?`).run(req.userId!);
  db.prepare(`UPDATE ai_providers SET is_active = 1, updated_at = ? WHERE id = ? AND user_id = ?`).run(new Date().toISOString(), req.params.id, req.userId!);
  res.json({ ok: true });
});

app.post('/api/ai-providers/:id/test', requireAuth, async (req, res) => {
  const row = db.prepare(`SELECT * FROM ai_providers WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'AI provider not found.' });
    return;
  }
  let apiKey = '';
  if (row.encrypted_api_key) {
    try {
      apiKey = decryptSecret(row.encrypted_api_key as string);
    } catch {
      res.status(400).json({ ok: false, message: 'Stored API key could not be decrypted. Please re-enter it.' });
      return;
    }
  }
  const result = await testAiProviderConnection({
    provider: row.provider as SupportedProvider,
    endpoint: String(row.endpoint),
    apiKey,
    model: String(row.model),
    temperature: Number(row.temperature),
    maxTokens: Number(row.max_tokens),
    timeoutSeconds: Number(row.timeout_seconds),
  });
  db.prepare(`UPDATE ai_providers SET last_test_status = ?, last_test_message = ?, last_tested_at = ? WHERE id = ?`).run(
    result.ok ? 'success' : 'error',
    result.message.slice(0, 300),
    new Date().toISOString(),
    req.params.id
  );
  res.json(result);
});

app.delete('/api/ai-providers/:id', requireAuth, (req, res) => {
  db.prepare(`DELETE FROM ai_providers WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  res.json({ ok: true });
});

// ==========================================
// YOUTUBE ACCOUNT INTEGRATION (HONEST OAUTH 2.0)
// ==========================================

app.get('/api/youtube/status', requireAuth, (req, res) => {
  const accounts = db
    .prepare(`SELECT id, channel_id as channelId, channel_title as channelTitle, channel_handle as channelHandle, status, created_at as createdAt FROM youtube_accounts WHERE user_id = ?`)
    .all(req.userId!);
  const configured = Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET);
  res.json({
    oauthConfiguredOnServer: configured,
    redirectUri: process.env.YOUTUBE_REDIRECT_URI || `${process.env.APP_URL || 'http://localhost:3000'}/api/youtube/callback`,
    requiredEnvVars: ['YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET', 'YOUTUBE_REDIRECT_URI'],
    accounts,
  });
});

app.delete('/api/youtube/accounts/:id', requireAuth, (req, res) => {
  db.prepare(`DELETE FROM youtube_accounts WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  res.json({ ok: true });
});

// ==========================================
// PUBLISHING & SCHEDULED POSTS
// ==========================================

function formatPostRow(r: Record<string, unknown>) {
  return {
    id: r.id,
    clipId: r.clip_id,
    clipTitle: r.clip_title ?? r.title,
    streamerId: r.streamer_id,
    streamerName: r.streamer_name ?? null,
    youtubeAccountId: r.youtube_account_id,
    channelTitle: r.channel_title ?? null,
    title: r.title,
    description: r.description,
    tags: safeJsonParse<string[]>(r.tags_json as string, []),
    visibility: r.visibility,
    scheduledAt: r.scheduled_at,
    timezone: r.timezone,
    status: r.status,
    attempts: Number(r.attempts ?? 0),
    youtubeVideoId: r.youtube_video_id || '',
    errorMessage: r.error_message || '',
    publishedAt: r.published_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

app.get('/api/posts', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.*, c.title as clip_title, s.name as streamer_name, y.channel_title
       FROM scheduled_posts p
       LEFT JOIN clips c ON c.id = p.clip_id
       LEFT JOIN streamers s ON s.id = p.streamer_id
       LEFT JOIN youtube_accounts y ON y.id = p.youtube_account_id
       WHERE p.user_id = ?
       ORDER BY p.scheduled_at ASC`
    )
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(rows.map(formatPostRow));
});

app.post('/api/posts', requireAuth, (req, res) => {
  const schema = z.object({
    clipId: z.string().min(1),
    youtubeAccountId: z.string().nullable().optional(),
    title: z.string().min(1).max(100),
    description: z.string().max(5000).default(''),
    tags: z.array(z.string().max(40)).max(20).default([]),
    visibility: z.enum(['private', 'unlisted', 'public']).default('private'),
    scheduledAt: z.string().min(1),
    timezone: z.string().default('UTC'),
    idempotencyKey: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid scheduling payload.' });
    return;
  }
  const clip = db.prepare(`SELECT id, streamer_id, output_path FROM clips WHERE id = ? AND user_id = ?`).get(parsed.data.clipId, req.userId!) as
    | { id: string; streamer_id: string | null; output_path: string }
    | undefined;
  if (!clip) {
    res.status(404).json({ error: 'Clip not found.' });
    return;
  }

  const key = parsed.data.idempotencyKey || `${clip.id}:${parsed.data.scheduledAt}`;
  const duplicate = db.prepare(`SELECT id FROM scheduled_posts WHERE idempotency_key = ?`).get(key);
  if (duplicate) {
    res.status(409).json({ error: 'This clip is already scheduled for that exact timestamp (duplicate prevented).' });
    return;
  }

  const id = newId('pst');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO scheduled_posts (
      id, user_id, clip_id, streamer_id, youtube_account_id, title, description, tags_json,
      visibility, scheduled_at, timezone, status, attempts, youtube_video_id, error_message,
      published_at, idempotency_key, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 0, '', '', NULL, ?, ?, ?)
  `).run(
    id,
    req.userId!,
    clip.id,
    clip.streamer_id,
    parsed.data.youtubeAccountId ?? null,
    parsed.data.title,
    parsed.data.description,
    JSON.stringify(parsed.data.tags),
    parsed.data.visibility,
    parsed.data.scheduledAt,
    parsed.data.timezone,
    key,
    now,
    now
  );

  logProcessingEvent(req.userId!, 'post', id, `Scheduled "${parsed.data.title}" for ${new Date(parsed.data.scheduledAt).toUTCString()}.`);
  const created = db
    .prepare(`SELECT p.*, c.title as clip_title, s.name as streamer_name, y.channel_title FROM scheduled_posts p LEFT JOIN clips c ON c.id = p.clip_id LEFT JOIN streamers s ON s.id = p.streamer_id LEFT JOIN youtube_accounts y ON y.id = p.youtube_account_id WHERE p.id = ?`)
    .get(id) as Record<string, unknown>;
  res.status(201).json(formatPostRow(created));
});

app.patch('/api/posts/:id', requireAuth, (req, res) => {
  const existing = db.prepare(`SELECT * FROM scheduled_posts WHERE id = ? AND user_id = ?`).get(req.params.id, req.userId!) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Scheduled post not found.' });
    return;
  }
  const schema = z.object({
    title: z.string().min(1).max(100).optional(),
    description: z.string().max(5000).optional(),
    visibility: z.enum(['private', 'unlisted', 'public']).optional(),
    scheduledAt: z.string().optional(),
    status: z.enum(['scheduled', 'cancelled']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid post update.' });
    return;
  }
  const d = parsed.data;
  db.prepare(`UPDATE scheduled_posts SET title = ?, description = ?, visibility = ?, scheduled_at = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
    d.title ?? String(existing.title ?? ''),
    d.description ?? String(existing.description ?? ''),
    d.visibility ?? String(existing.visibility ?? 'private'),
    d.scheduledAt ?? String(existing.scheduled_at ?? ''),
    d.status ?? String(existing.status ?? 'scheduled'),
    new Date().toISOString(),
    req.params.id,
    req.userId!
  );
  const updated = db
    .prepare(`SELECT p.*, c.title as clip_title, s.name as streamer_name, y.channel_title FROM scheduled_posts p LEFT JOIN clips c ON c.id = p.clip_id LEFT JOIN streamers s ON s.id = p.streamer_id LEFT JOIN youtube_accounts y ON y.id = p.youtube_account_id WHERE p.id = ?`)
    .get(req.params.id) as Record<string, unknown>;
  res.json(formatPostRow(updated));
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  db.prepare(`DELETE FROM scheduled_posts WHERE id = ? AND user_id = ?`).run(req.params.id, req.userId!);
  res.json({ ok: true });
});

// Background scheduler check: never fabricates YouTube uploads; marks due posts without OAuth as failed with clear reason
setInterval(() => {
  try {
    const nowIso = new Date().toISOString();
    const due = db
      .prepare(`SELECT id, user_id, title, youtube_account_id FROM scheduled_posts WHERE status = 'scheduled' AND scheduled_at <= ?`)
      .all(nowIso) as Array<{ id: string; user_id: string; title: string; youtube_account_id: string | null }>;

    for (const post of due) {
      if (!post.youtube_account_id || !process.env.YOUTUBE_CLIENT_ID) {
        const msg = 'YouTube OAuth 2.0 is not configured on this server. Connect your channel with YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to enable automatic uploads.';
        db.prepare(`UPDATE scheduled_posts SET status = 'failed', attempts = attempts + 1, error_message = ?, updated_at = ? WHERE id = ?`).run(msg, nowIso, post.id);
        logProcessingEvent(post.user_id, 'post', post.id, `Upload blocked for "${post.title}": YouTube OAuth not connected.`, 'warn');
      }
    }
  } catch {
    // ignore transient timer errors
  }
}, 30_000);

// ==========================================
// ANALYTICS (ZERO FABRICATED METRICS)
// ==========================================

app.get('/api/analytics/overview', requireAuth, (req, res) => {
  const uid = req.userId!;
  const youtubeConnected = (db.prepare(`SELECT COUNT(*) as c FROM youtube_accounts WHERE user_id = ?`).get(uid) as { c: number }).c > 0;
  const totalUploads = (db.prepare(`SELECT COUNT(*) as c FROM scheduled_posts WHERE user_id = ? AND status = 'published'`).get(uid) as { c: number }).c;
  const totalClips = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ?`).get(uid) as { c: number }).c;
  const exportedClips = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ? AND status = 'exported'`).get(uid) as { c: number }).c;

  const analyticsRows = db
    .prepare(
      `SELECT va.*, c.title as clip_title, c.editing_preset as editing_preset, s.name as streamer_name
       FROM video_analytics va
       JOIN clips c ON c.id = va.clip_id
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE va.user_id = ?
       ORDER BY va.recorded_at ASC`
    )
    .all(uid) as Array<Record<string, unknown>>;

  const clipsByPreset = db
    .prepare(`SELECT editing_preset as name, COUNT(*) as clips FROM clips WHERE user_id = ? GROUP BY editing_preset ORDER BY clips DESC`)
    .all(uid) as Array<{ name: string; clips: number }>;

  const clipsByStreamer = db
    .prepare(
      `SELECT COALESCE(s.name, 'Unassigned') as name, COUNT(c.id) as clips
       FROM clips c
       LEFT JOIN streamers s ON s.id = c.streamer_id
       WHERE c.user_id = ?
       GROUP BY COALESCE(s.name, 'Unassigned')
       ORDER BY clips DESC`
    )
    .all(uid) as Array<{ name: string; clips: number }>;

  const hasRemoteMetrics = analyticsRows.length > 0;
  const totalViews = hasRemoteMetrics ? analyticsRows.reduce((sum, r) => sum + Number(r.views ?? 0), 0) : null;
  const totalLikes = hasRemoteMetrics ? analyticsRows.reduce((sum, r) => sum + Number(r.likes ?? 0), 0) : null;

  res.json({
    youtubeConnected,
    hasRemoteMetrics,
    summary: {
      totalUploads,
      totalClips,
      exportedClips,
      totalViews,
      totalLikes,
      avgViewsPerUpload: totalViews !== null && totalUploads > 0 ? Math.round(totalViews / totalUploads) : null,
    },
    timeSeries: analyticsRows.map((r) => ({
      date: String(r.recorded_at).slice(0, 10),
      views: r.views ?? null,
      likes: r.likes ?? null,
      comments: r.comments ?? null,
      watchTimeMinutes: r.watch_time_minutes ?? null,
      clipTitle: r.clip_title,
      streamerName: r.streamer_name,
      editingPreset: r.editing_preset,
    })),
    clipsByPreset,
    clipsByStreamer,
  });
});

// ==========================================
// WEEKLY NICHE RESEARCH
// ==========================================

app.get('/api/research', requireAuth, (req, res) => {
  const rows = db
    .prepare(`SELECT id, niche, report_date as reportDate, source, report_data_json, created_at as createdAt FROM research_reports WHERE user_id = ? ORDER BY created_at DESC`)
    .all(req.userId!) as Array<Record<string, unknown>>;
  res.json(
    rows.map((r) => ({
      id: r.id,
      niche: r.niche,
      reportDate: r.reportDate,
      source: r.source,
      reportData: safeJsonParse(r.report_data_json as string, {}),
      createdAt: r.createdAt,
    }))
  );
});

app.post('/api/research/generate', requireAuth, async (req, res) => {
  const schema = z.object({ niche: z.string().min(1).max(80) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please specify a content niche.' });
    return;
  }
  const niche = parsed.data.niche.trim();
  const uid = req.userId!;
  const aiCfg = getActiveAiProvider(uid);

  const clipCount = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ?`).get(uid) as { c: number }).c;
  const exportedCount = (db.prepare(`SELECT COUNT(*) as c FROM clips WHERE user_id = ? AND status = 'exported'`).get(uid) as { c: number }).c;
  const topPresets = db
    .prepare(`SELECT editing_preset, COUNT(*) as c FROM clips WHERE user_id = ? GROUP BY editing_preset ORDER BY c DESC LIMIT 3`)
    .all(uid) as Array<{ editing_preset: string; c: number }>;

  const channelSummary = `Clips created: ${clipCount}, Exported: ${exportedCount}, Most used presets: ${topPresets.map((p) => `${p.editing_preset} (${p.c})`).join(', ') || 'None yet'}. Remote YouTube Analytics connected: ${(db.prepare(`SELECT COUNT(*) as c FROM youtube_accounts WHERE user_id = ?`).get(uid) as { c: number }).c > 0 ? 'Yes' : 'No'}.`;

  let reportData: Record<string, unknown>;
  let source = 'local_checklist';

  if (aiCfg) {
    try {
      reportData = await generateNicheResearchWithAi(aiCfg, niche, channelSummary);
      source = `ai:${aiCfg.model}`;
    } catch (err) {
      res.status(502).json({ error: `AI research request failed: ${err instanceof Error ? err.message : 'Unknown error'}` });
      return;
    }
  } else {
    res.status(400).json({
      error: 'Connect an AI provider in AI Settings first to generate weekly niche research reports.',
    });
    return;
  }

  const id = newId('rep');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO research_reports (id, user_id, niche, report_date, source, report_data_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, uid, niche, now.slice(0, 10), source, JSON.stringify(reportData), now);

  logProcessingEvent(uid, 'research', id, `Generated weekly niche research report for "${niche}".`);
  res.status(201).json({
    id,
    niche,
    reportDate: now.slice(0, 10),
    source,
    reportData,
    createdAt: now,
  });
});

// ==========================================
// LOGS & SYSTEM INFO
// ==========================================

app.get('/api/logs', requireAuth, (req, res) => {
  const rows = db
    .prepare(`SELECT id, entity_type as entityType, entity_id as entityId, level, message, created_at as createdAt FROM processing_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 60`)
    .all(req.userId!);
  res.json(rows);
});

app.get('/api/system/info', requireAuth, (_req, res) => {
  res.json({
    audioLibraryDir: getAudioLibraryDir(),
    ffmpegAvailable: true,
    allowLocalOllama: process.env.ALLOW_LOCAL_OLLAMA === 'true',
    youtubeOAuthConfigured: Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET),
    twitchApiConfigured: Boolean(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET),
    maxUploadMb: Math.round(MAX_VIDEO_SIZE_BYTES / 1024 / 1024),
  });
});

// Global error handler for multer / JSON parsing errors
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  res.status(400).json({ error: err.message || 'Request failed.' });
});

// Mount Vite in dev, or serve static dist/ in production
const isProd = process.env.NODE_ENV === 'production';

async function start() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FrameDrop server running on http://localhost:${PORT}`);
  });
}

void start();
