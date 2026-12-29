import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const SUPPORTED_AUDIO_EXTENSIONS = new Set([
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
]);

// Mandatory strict classification per FrameDrop blueprint:
// Only these 3 tracks are background music; every other audio file is a sound effect.
const BACKGROUND_MUSIC_PATTERNS = ['tamar', 'say goodbye', 'say_goodbye', 'ts pmo', 'ts_pmo'];

export type AudioCategory = 'background_music' | 'sound_effect';

export function classifyAudioFile(filename: string): AudioCategory {
  const normalized = filename.toLowerCase().replace(/[-_]+/g, ' ');
  for (const pattern of BACKGROUND_MUSIC_PATTERNS) {
    const cleanPattern = pattern.replace(/[-_]+/g, ' ');
    if (normalized.includes(cleanPattern)) {
      return 'background_music';
    }
  }
  return 'sound_effect';
}

export function deriveDisplayName(filename: string): string {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  // Remove trailing 8-char hex upload suffix if present
  const stripped = base.replace(/_[a-f0-9]{8}$/i, '');
  return stripped
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deriveAudioTags(filename: string, category: AudioCategory): string[] {
  const lower = filename.toLowerCase();
  if (category === 'background_music') {
    if (lower.includes('tamar')) return ['r&b', 'smooth', 'emotional', 'storytelling'];
    if (lower.includes('say_goodbye') || lower.includes('say goodbye')) {
      return ['upbeat', 'melodic', 'outro', 'energetic'];
    }
    if (lower.includes('ts_pmo') || lower.includes('ts pmo')) {
      return ['chill', 'ambient', 'gaming', 'commentary'];
    }
    return ['music', 'background'];
  }

  const tags: string[] = [];
  if (/(boom|explosion|nuke|gunshot)/.test(lower)) tags.push('impact', 'dramatic', 'climax');
  if (/(vine)/.test(lower)) tags.push('reaction', 'comedic', 'emphasis');
  if (/(cash|shopify|ding)/.test(lower)) tags.push('achievement', 'reward', 'win');
  if (/(duck|faaah|ack|yooo)/.test(lower)) tags.push('funny', 'meme', 'reaction');
  if (/(alert|metal)/.test(lower)) tags.push('surprise', 'reveal', 'transition');
  if (/(bone|crack)/.test(lower)) tags.push('fail', 'ouch', 'gaming');
  if (/(rizz)/.test(lower)) tags.push('smooth', 'comedic', 'quote');
  if (tags.length === 0) tags.push('sfx', 'accent');
  return tags;
}

export interface ScannedAudioFile {
  filename: string;
  displayName: string;
  category: AudioCategory;
  filePath: string;
  publicUrl: string;
  duration: number;
  sizeBytes: number;
  format: string;
  sampleRate: number | null;
  tags: string[];
}

async function probeAudio(absPath: string): Promise<{ duration: number; format: string; sampleRate: number | null }> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'a:0',
      '-show_entries',
      'format=duration,format_name:stream=sample_rate',
      '-of',
      'json',
      absPath,
    ]);
    const data = JSON.parse(stdout);
    const duration = Number(data?.format?.duration ?? 0);
    const format = String(data?.format?.format_name ?? path.extname(absPath).slice(1)).split(',')[0];
    const sampleRate = data?.streams?.[0]?.sample_rate ? Number(data.streams[0].sample_rate) : null;
    return {
      duration: Number.isFinite(duration) ? duration : 0,
      format,
      sampleRate: Number.isFinite(sampleRate ?? NaN) ? sampleRate : null,
    };
  } catch {
    return {
      duration: 0,
      format: path.extname(absPath).slice(1).toLowerCase(),
      sampleRate: null,
    };
  }
}

export function getAudioLibraryDir(): string {
  const configured = process.env.AUDIO_LIBRARY_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
}

export async function scanAudioDirectory(dirPath: string): Promise<ScannedAudioFile[]> {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const results: ScannedAudioFile[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!SUPPORTED_AUDIO_EXTENSIONS.has(ext)) continue;

    const absPath = path.join(dirPath, entry.name);
    const stat = fs.statSync(absPath);
    const probed = await probeAudio(absPath);
    const category = classifyAudioFile(entry.name);
    const isDefaultPublicDir = path.resolve(dirPath) === path.resolve(process.cwd(), 'public', 'assets', 'aistudio');

    results.push({
      filename: entry.name,
      displayName: deriveDisplayName(entry.name),
      category,
      filePath: absPath,
      publicUrl: isDefaultPublicDir ? `/assets/aistudio/${encodeURIComponent(entry.name)}` : `/api/audio/stream/${encodeURIComponent(entry.name)}`,
      duration: probed.duration,
      sizeBytes: stat.size,
      format: probed.format,
      sampleRate: probed.sampleRate,
      tags: deriveAudioTags(entry.name, category),
    });
  }

  // Sort background music first, then alphabetically
  results.sort((a, b) => {
    if (a.category !== b.category) {
      return a.category === 'background_music' ? -1 : 1;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return results;
}
