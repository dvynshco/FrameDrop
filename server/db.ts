import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const EXPORTS_DIR = path.resolve(DATA_DIR, 'exports');
export const THUMBS_DIR = path.resolve(DATA_DIR, 'thumbnails');
export const AUDIO_UPLOADS_DIR = path.resolve(DATA_DIR, 'audio_uploads');

for (const dir of [DATA_DIR, UPLOADS_DIR, EXPORTS_DIR, THUMBS_DIR, AUDIO_UPLOADS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

const DB_PATH = path.resolve(DATA_DIR, 'framedrop.sqlite');
export const db = new DatabaseSync(DB_PATH);

export function newId(prefix = ''): string {
  const id = crypto.randomUUID();
  return prefix ? `${prefix}_${id}` : id;
}

export function initDatabase(): void {
  db.exec(`PRAGMA journal_mode = WAL;`);
  db.exec(`PRAGMA foreign_keys = ON;`);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      auto_optimise INTEGER NOT NULL DEFAULT 0,
      default_timezone TEXT NOT NULL DEFAULT 'UTC',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS streamers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      avatar_url TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      youtube_url TEXT NOT NULL DEFAULT '',
      twitch_url TEXT NOT NULL DEFAULT '',
      niche TEXT NOT NULL DEFAULT 'Gaming',
      configuration_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS videos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      streamer_id TEXT,
      source_type TEXT NOT NULL,
      source_url TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      duration REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      fps REAL NOT NULL DEFAULT 0,
      local_path TEXT NOT NULL DEFAULT '',
      thumbnail_path TEXT NOT NULL DEFAULT '',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      processing_status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (streamer_id) REFERENCES streamers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transcripts (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'en',
      full_text TEXT NOT NULL DEFAULT '',
      segments_json TEXT NOT NULL DEFAULT '[]',
      words_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS editing_presets (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      name TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      settings_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clips (
      id TEXT PRIMARY KEY,
      video_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      streamer_id TEXT,
      start_time REAL NOT NULL,
      end_time REAL NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Highlight',
      ai_explanation TEXT NOT NULL DEFAULT '',
      confidence_score REAL NOT NULL DEFAULT 0,
      hook_mode TEXT NOT NULL DEFAULT 'auto',
      hook_start REAL,
      hook_end REAL,
      hook_overlay_text TEXT NOT NULL DEFAULT '',
      editing_preset TEXT NOT NULL DEFAULT 'Gaming Fast',
      aspect_ratio TEXT NOT NULL DEFAULT '9:16',
      custom_width INTEGER NOT NULL DEFAULT 1080,
      custom_height INTEGER NOT NULL DEFAULT 1920,
      resolution TEXT NOT NULL DEFAULT '1080p',
      export_format TEXT NOT NULL DEFAULT 'mp4',
      fps INTEGER NOT NULL DEFAULT 30,
      crf INTEGER NOT NULL DEFAULT 22,
      subtitles_json TEXT NOT NULL DEFAULT '[]',
      style_json TEXT NOT NULL DEFAULT '{}',
      music_config_json TEXT NOT NULL DEFAULT '{}',
      sfx_events_json TEXT NOT NULL DEFAULT '[]',
      output_path TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'candidate',
      export_progress INTEGER NOT NULL DEFAULT 0,
      error_message TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (video_id) REFERENCES videos(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (streamer_id) REFERENCES streamers(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS audio_assets (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      filename TEXT NOT NULL,
      display_name TEXT NOT NULL,
      category TEXT NOT NULL,
      file_path TEXT NOT NULL,
      public_url TEXT NOT NULL,
      duration REAL NOT NULL DEFAULT 0,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      format TEXT NOT NULL DEFAULT 'mp3',
      sample_rate INTEGER,
      tags_json TEXT NOT NULL DEFAULT '[]',
      is_shared_library INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_providers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      provider TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      encrypted_api_key TEXT NOT NULL DEFAULT '',
      key_preview TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL,
      temperature REAL NOT NULL DEFAULT 0.4,
      max_tokens INTEGER NOT NULL DEFAULT 2048,
      timeout_seconds INTEGER NOT NULL DEFAULT 45,
      is_active INTEGER NOT NULL DEFAULT 0,
      last_test_status TEXT NOT NULL DEFAULT '',
      last_test_message TEXT NOT NULL DEFAULT '',
      last_tested_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS youtube_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      channel_title TEXT NOT NULL,
      channel_handle TEXT NOT NULL DEFAULT '',
      encrypted_credentials TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'connected',
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS scheduled_posts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      clip_id TEXT NOT NULL,
      streamer_id TEXT,
      youtube_account_id TEXT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      visibility TEXT NOT NULL DEFAULT 'private',
      scheduled_at TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      status TEXT NOT NULL DEFAULT 'scheduled',
      attempts INTEGER NOT NULL DEFAULT 0,
      youtube_video_id TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      published_at TEXT,
      idempotency_key TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE,
      FOREIGN KEY (streamer_id) REFERENCES streamers(id) ON DELETE SET NULL,
      FOREIGN KEY (youtube_account_id) REFERENCES youtube_accounts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS video_analytics (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      clip_id TEXT NOT NULL,
      youtube_video_id TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      views INTEGER,
      likes INTEGER,
      comments INTEGER,
      shares INTEGER,
      avg_view_duration REAL,
      watch_time_minutes REAL,
      retention_json TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (clip_id) REFERENCES clips(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS research_reports (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      niche TEXT NOT NULL,
      report_date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'local_analysis',
      report_data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS processing_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_videos_user ON videos(user_id);
    CREATE INDEX IF NOT EXISTS idx_clips_user ON clips(user_id);
    CREATE INDEX IF NOT EXISTS idx_clips_video ON clips(video_id);
    CREATE INDEX IF NOT EXISTS idx_streamers_user ON streamers(user_id);
    CREATE INDEX IF NOT EXISTS idx_posts_user ON scheduled_posts(user_id);
    CREATE INDEX IF NOT EXISTS idx_posts_status_time ON scheduled_posts(status, scheduled_at);
    CREATE INDEX IF NOT EXISTS idx_analytics_user ON video_analytics(user_id);
  `);

  seedSystemPresets();
}

const STARTER_PRESETS = [
  {
    id: 'preset_gaming_fast',
    name: 'Gaming Fast',
    settings: {
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 58,
      fontWeight: 800,
      captionColor: '#FFFFFF',
      highlightColor: '#8B5CF6',
      outlineColor: '#000000',
      outlineThickness: 4,
      shadow: true,
      backgroundColor: 'transparent',
      position: 'lower_third',
      alignment: 'center',
      animation: 'karaoke_pop',
      captionMode: 'word_by_word',
      maxWordsPerLine: 3,
      maxCharsPerLine: 22,
      videoCrop: 'fill',
      zoomIntensity: 1.08,
      transitionStyle: 'cut',
      sfxIntensity: 'high',
      musicVolume: 0.16,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_podcast_clean',
    name: 'Podcast Clean',
    settings: {
      fontFamily: 'DM Sans',
      fontSize: 44,
      fontWeight: 600,
      captionColor: '#F4F4F7',
      highlightColor: '#C4B5FD',
      outlineColor: '#0B0B0F',
      outlineThickness: 2,
      shadow: true,
      backgroundColor: 'rgba(11,11,15,0.55)',
      position: 'bottom_safe',
      alignment: 'center',
      animation: 'fade',
      captionMode: 'sentence',
      maxWordsPerLine: 6,
      maxCharsPerLine: 38,
      videoCrop: 'fit_blur',
      zoomIntensity: 1.02,
      transitionStyle: 'dissolve',
      sfxIntensity: 'low',
      musicVolume: 0.08,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_dynamic_bold',
    name: 'MrBeast-Inspired Dynamic',
    settings: {
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 64,
      fontWeight: 800,
      captionColor: '#FFFFFF',
      highlightColor: '#FACC15',
      outlineColor: '#000000',
      outlineThickness: 5,
      shadow: true,
      backgroundColor: 'transparent',
      position: 'center_low',
      alignment: 'center',
      animation: 'bounce',
      captionMode: 'word_by_word',
      maxWordsPerLine: 2,
      maxCharsPerLine: 18,
      videoCrop: 'fill',
      zoomIntensity: 1.15,
      transitionStyle: 'punch',
      sfxIntensity: 'high',
      musicVolume: 0.18,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_minimal_white',
    name: 'Minimal White',
    settings: {
      fontFamily: 'DM Sans',
      fontSize: 42,
      fontWeight: 500,
      captionColor: '#FFFFFF',
      highlightColor: '#E4E4E7',
      outlineColor: '#000000',
      outlineThickness: 1,
      shadow: true,
      backgroundColor: 'transparent',
      position: 'bottom_safe',
      alignment: 'center',
      animation: 'static',
      captionMode: 'two_line',
      maxWordsPerLine: 7,
      maxCharsPerLine: 40,
      videoCrop: 'fill',
      zoomIntensity: 1.0,
      transitionStyle: 'cut',
      sfxIntensity: 'none',
      musicVolume: 0.06,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_cinematic',
    name: 'Cinematic',
    settings: {
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 38,
      fontWeight: 500,
      captionColor: '#F4F4F7',
      highlightColor: '#A78BFA',
      outlineColor: '#000000',
      outlineThickness: 1,
      shadow: true,
      backgroundColor: 'rgba(0,0,0,0.4)',
      position: 'bottom_safe',
      alignment: 'center',
      animation: 'fade',
      captionMode: 'sentence',
      maxWordsPerLine: 8,
      maxCharsPerLine: 44,
      videoCrop: 'fit_bars',
      zoomIntensity: 1.04,
      transitionStyle: 'dissolve',
      sfxIntensity: 'low',
      musicVolume: 0.2,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_meme_style',
    name: 'Meme Style',
    settings: {
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 60,
      fontWeight: 800,
      captionColor: '#FFFFFF',
      highlightColor: '#F43F5E',
      outlineColor: '#000000',
      outlineThickness: 5,
      shadow: true,
      backgroundColor: 'transparent',
      position: 'center_low',
      alignment: 'center',
      animation: 'pop',
      captionMode: 'word_by_word',
      maxWordsPerLine: 3,
      maxCharsPerLine: 20,
      videoCrop: 'fill',
      zoomIntensity: 1.2,
      transitionStyle: 'punch',
      sfxIntensity: 'high',
      musicVolume: 0.14,
      duckingEnabled: true,
    },
  },
  {
    id: 'preset_custom',
    name: 'Custom',
    settings: {
      fontFamily: 'DM Sans',
      fontSize: 48,
      fontWeight: 700,
      captionColor: '#FFFFFF',
      highlightColor: '#8B5CF6',
      outlineColor: '#000000',
      outlineThickness: 3,
      shadow: true,
      backgroundColor: 'transparent',
      position: 'lower_third',
      alignment: 'center',
      animation: 'static',
      captionMode: 'two_line',
      maxWordsPerLine: 4,
      maxCharsPerLine: 26,
      videoCrop: 'fill',
      zoomIntensity: 1.0,
      transitionStyle: 'cut',
      sfxIntensity: 'medium',
      musicVolume: 0.15,
      duckingEnabled: true,
    },
  },
];

function seedSystemPresets(): void {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO editing_presets (id, user_id, name, is_system, settings_json, created_at)
    VALUES (?, NULL, ?, 1, ?, ?)
  `);
  const now = new Date().toISOString();
  for (const preset of STARTER_PRESETS) {
    stmt.run(preset.id, preset.name, JSON.stringify(preset.settings), now);
  }
}

export function logProcessingEvent(
  userId: string,
  entityType: string,
  entityId: string,
  message: string,
  level: 'info' | 'warn' | 'error' = 'info'
): void {
  db.prepare(`
    INSERT INTO processing_logs (id, user_id, entity_type, entity_id, level, message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(newId('log'), userId, entityType, entityId, level, message, new Date().toISOString());
}
