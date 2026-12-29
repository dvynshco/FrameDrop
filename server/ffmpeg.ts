import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { EXPORTS_DIR, THUMBS_DIR } from './db.ts';

const execFileAsync = promisify(execFile);

export interface ProbedVideo {
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export async function probeVideoFile(absPath: string): Promise<ProbedVideo> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration:stream=codec_type,width,height,r_frame_rate',
    '-of',
    'json',
    absPath,
  ]);
  const parsed = JSON.parse(stdout);
  const streams: Array<{ codec_type?: string; width?: number; height?: number; r_frame_rate?: string }> =
    parsed?.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const hasAudio = streams.some((s) => s.codec_type === 'audio');

  let fps = 30;
  if (videoStream?.r_frame_rate && videoStream.r_frame_rate.includes('/')) {
    const [num, den] = videoStream.r_frame_rate.split('/').map(Number);
    if (den > 0 && Number.isFinite(num / den)) {
      fps = Math.round((num / den) * 100) / 100;
    }
  }

  return {
    duration: Number(parsed?.format?.duration ?? 0) || 0,
    width: Number(videoStream?.width ?? 1280) || 1280,
    height: Number(videoStream?.height ?? 720) || 720,
    fps,
    hasAudio,
  };
}

export async function extractThumbnail(videoAbsPath: string, videoId: string, atSecond = 1): Promise<string> {
  const outPath = path.join(THUMBS_DIR, `${videoId}.jpg`);
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-ss',
      String(Math.max(0, atSecond)),
      '-i',
      videoAbsPath,
      '-frames:v',
      '1',
      '-q:v',
      '3',
      outPath,
    ]);
    return outPath;
  } catch {
    // Fallback to frame 0 if seek past end
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i',
        videoAbsPath,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        outPath,
      ]);
      return outPath;
    } catch {
      return '';
    }
  }
}

export async function generateSampleSourceVideo(outPath: string, durationSeconds = 45): Promise<ProbedVideo> {
  const safeDuration = Math.max(10, Math.min(120, Math.round(durationSeconds)));
  await execFileAsync('ffmpeg', [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=1280x720:rate=30:duration=${safeDuration}`,
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=220:sample_rate=44100:duration=${safeDuration}`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '28',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-movflags',
    '+faststart',
    outPath,
  ]);
  return probeVideoFile(outPath);
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface ClipStyleConfig {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  captionColor?: string;
  highlightColor?: string;
  outlineColor?: string;
  outlineThickness?: number;
  shadow?: boolean;
  backgroundColor?: string;
  position?: string;
  alignment?: string;
  animation?: string;
  captionMode?: string;
  videoCrop?: string;
  zoomIntensity?: number;
}

export interface MusicConfig {
  assetId?: string | null;
  filePath?: string | null;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
  startOffset?: number;
  loop?: boolean;
  ducking?: boolean;
}

export interface SfxEvent {
  id: string;
  assetId: string;
  filePath?: string;
  timestamp: number;
  volume: number;
  fadeOut?: number;
}

function pad(n: number, len = 2): string {
  return String(Math.floor(Math.max(0, n))).padStart(len, '0');
}

function formatSrtTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const ms = Math.floor((s - Math.floor(s)) * 1000);
  return `${pad(h)}:${pad(m)}:${pad(sec)},${pad(ms, 3)}`;
}

function formatAssTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${h}:${pad(m)}:${pad(sec)}.${pad(cs)}`;
}

function hexToAssColor(hex: string, alphaHex = '00'): string {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `&H${alphaHex}FFFFFF`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `&H${alphaHex}${b}${g}${r}`.toUpperCase();
}

function escapeAssText(text: string): string {
  return text.replace(/\\/g, '').replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');
}

export function buildSrtContent(cues: SubtitleCue[]): string {
  return cues
    .map((cue, idx) => `${idx + 1}\n${formatSrtTime(cue.start)} --> ${formatSrtTime(cue.end)}\n${cue.text}\n`)
    .join('\n');
}

export function buildAssContent(
  cues: SubtitleCue[],
  style: ClipStyleConfig,
  playResX: number,
  playResY: number,
  hookOverlayText = '',
  hookDuration = 3
): string {
  const primary = hexToAssColor(style.captionColor || '#FFFFFF', '00');
  const secondary = hexToAssColor(style.highlightColor || '#8B5CF6', '00');
  const outline = hexToAssColor(style.outlineColor || '#000000', '00');
  const isVertical = playResY > playResX;
  const fontSize = Math.max(20, Math.round((style.fontSize || 48) * (playResX / 1080)));
  const outlineWidth = Math.max(1, Math.min(8, Math.round(style.outlineThickness ?? 3)));
  const shadow = style.shadow === false ? 0 : 2;
  const bold = (style.fontWeight ?? 700) >= 600 ? -1 : 0;

  let marginV = isVertical ? Math.round(playResY * 0.16) : Math.round(playResY * 0.08);
  let alignment = 2; // bottom center
  if (style.position === 'center_low') {
    marginV = Math.round(playResY * 0.28);
  } else if (style.position === 'center') {
    alignment = 5;
    marginV = 0;
  } else if (style.position === 'top_safe') {
    alignment = 8;
    marginV = isVertical ? Math.round(playResY * 0.14) : Math.round(playResY * 0.08);
  }
  if (style.alignment === 'left') {
    alignment = alignment === 2 ? 1 : alignment === 8 ? 7 : 4;
  } else if (style.alignment === 'right') {
    alignment = alignment === 2 ? 3 : alignment === 8 ? 9 : 6;
  }

  const fontName = (style.fontFamily || 'DejaVu Sans').replace(/[,]/g, '');

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Default,${fontName},${fontSize},${primary},${secondary},${outline},&H80000000,${bold},0,0,0,100,100,0,0,1,${outlineWidth},${shadow},${alignment},60,60,${marginV},1`,
    `Style: HookBanner,${fontName},${Math.round(fontSize * 0.9)},${hexToAssColor('#FFFFFF')},${secondary},&H00000000,&H90000000,-1,0,0,0,100,100,0,0,3,${outlineWidth},0,8,60,60,${isVertical ? Math.round(playResY * 0.12) : Math.round(playResY * 0.07)},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  if (hookOverlayText.trim()) {
    lines.push(
      `Dialogue: 2,0:00:00.00,${formatAssTime(Math.max(1.5, hookDuration))},HookBanner,,0,0,0,,${escapeAssText(hookOverlayText.trim())}`
    );
  }

  for (const cue of cues) {
    if (!cue.text.trim()) continue;
    const text = escapeAssText(cue.text.trim());
    lines.push(`Dialogue: 1,${formatAssTime(cue.start)},${formatAssTime(cue.end)},Default,,0,0,0,,${text}`);
  }

  return lines.join('\n') + '\n';
}

export function resolveOutputDimensions(
  aspectRatio: string,
  resolution: string,
  customWidth = 1080,
  customHeight = 1920
): { width: number; height: number } {
  const heightMap: Record<string, number> = {
    '720p': 720,
    '1080p': 1080,
    '1440p': 1440,
    '2160p': 2160,
  };
  const baseShort = heightMap[resolution] ?? 1080;

  const ensureEven = (n: number) => Math.max(128, Math.min(3840, Math.floor(n / 2) * 2));

  switch (aspectRatio) {
    case '9:16':
      return { width: ensureEven(baseShort), height: ensureEven((baseShort * 16) / 9) };
    case '16:9':
      return { width: ensureEven((baseShort * 16) / 9), height: ensureEven(baseShort) };
    case '1:1':
      return { width: ensureEven(baseShort), height: ensureEven(baseShort) };
    case '4:5':
      return { width: ensureEven(baseShort), height: ensureEven((baseShort * 5) / 4) };
    case '4:3':
      return { width: ensureEven((baseShort * 4) / 3), height: ensureEven(baseShort) };
    case 'custom':
      return { width: ensureEven(customWidth), height: ensureEven(customHeight) };
    default:
      return { width: ensureEven(baseShort), height: ensureEven((baseShort * 16) / 9) };
  }
}

export interface RenderClipOptions {
  clipId: string;
  sourceVideoPath: string;
  startTime: number;
  endTime: number;
  hookMode: 'auto' | 'manual' | 'none';
  hookStart?: number | null;
  hookEnd?: number | null;
  hookOverlayText?: string;
  aspectRatio: string;
  resolution: string;
  customWidth: number;
  customHeight: number;
  exportFormat: 'mp4' | 'mov' | 'webm';
  fps: number;
  crf: number;
  style: ClipStyleConfig;
  subtitles: SubtitleCue[];
  music: MusicConfig;
  sfxEvents: SfxEvent[];
}

export async function renderClipWithFfmpeg(opts: RenderClipOptions): Promise<{ outputPath: string; sizeBytes: number; duration: number }> {
  const probed = await probeVideoFile(opts.sourceVideoPath);
  const clipStart = Math.max(0, Math.min(opts.startTime, Math.max(0, probed.duration - 1)));
  const clipEnd = Math.max(clipStart + 1, Math.min(opts.endTime, probed.duration || opts.endTime));
  const mainDuration = Math.max(1, clipEnd - clipStart);

  const dims = resolveOutputDimensions(opts.aspectRatio, opts.resolution, opts.customWidth, opts.customHeight);
  const ext = opts.exportFormat === 'mov' ? 'mov' : opts.exportFormat === 'webm' ? 'webm' : 'mp4';
  const outputPath = path.join(EXPORTS_DIR, `${opts.clipId}.${ext}`);
  const assPath = path.join(EXPORTS_DIR, `${opts.clipId}.ass`);

  const hasHookReorder =
    opts.hookMode !== 'none' &&
    typeof opts.hookStart === 'number' &&
    typeof opts.hookEnd === 'number' &&
    opts.hookEnd > opts.hookStart + 0.4 &&
    opts.hookStart > clipStart + 0.8 &&
    opts.hookEnd <= probed.duration;

  const hookDuration = hasHookReorder ? Math.min(5, (opts.hookEnd as number) - (opts.hookStart as number)) : 0;
  const totalDuration = mainDuration + hookDuration;

  const assContent = buildAssContent(
    opts.subtitles,
    opts.style,
    dims.width,
    dims.height,
    opts.hookOverlayText || '',
    hookDuration > 0 ? hookDuration : 3
  );
  fs.writeFileSync(assPath, assContent, 'utf8');

  // Escape ASS path for FFmpeg filter syntax
  const escapedAssPath = assPath.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");

  const inputs: string[] = [];
  const filterParts: string[] = [];

  // Input 0: source video
  inputs.push('-i', opts.sourceVideoPath);

  const zoom = Math.max(1, Math.min(1.5, opts.style.zoomIntensity ?? 1));
  const scaledW = Math.round(dims.width * zoom);
  const scaledH = Math.round(dims.height * zoom);
  const videoCrop = opts.style.videoCrop || 'fill';

  const makeVideoGeometryFilter = (inputLabel: string, outLabel: string) => {
    if (videoCrop === 'fit_bars') {
      return `${inputLabel}scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease,pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=#0B0B0F,setsar=1${outLabel}`;
    }
    return `${inputLabel}scale=${scaledW}:${scaledH}:force_original_aspect_ratio=increase,crop=${dims.width}:${dims.height},setsar=1${outLabel}`;
  };

  if (hasHookReorder) {
    const hs = opts.hookStart as number;
    const he = hs + hookDuration;
    filterParts.push(`[0:v]trim=start=${hs.toFixed(3)}:end=${he.toFixed(3)},setpts=PTS-STARTPTS[vhook]`);
    filterParts.push(`[0:v]trim=start=${clipStart.toFixed(3)}:end=${clipEnd.toFixed(3)},setpts=PTS-STARTPTS[vmain]`);
    filterParts.push(`[vhook][vmain]concat=n=2:v=1:a=0[vconcat]`);
    filterParts.push(makeVideoGeometryFilter('[vconcat]', '[vgeom]'));

    if (probed.hasAudio) {
      filterParts.push(`[0:a]atrim=start=${hs.toFixed(3)}:end=${he.toFixed(3)},asetpts=PTS-STARTPTS[ahook]`);
      filterParts.push(`[0:a]atrim=start=${clipStart.toFixed(3)}:end=${clipEnd.toFixed(3)},asetpts=PTS-STARTPTS[amain]`);
      filterParts.push(`[ahook][amain]concat=n=2:v=0:a=1[asrc]`);
    }
  } else {
    filterParts.push(`[0:v]trim=start=${clipStart.toFixed(3)}:end=${clipEnd.toFixed(3)},setpts=PTS-STARTPTS[vtrim]`);
    filterParts.push(makeVideoGeometryFilter('[vtrim]', '[vgeom]'));
    if (probed.hasAudio) {
      filterParts.push(`[0:a]atrim=start=${clipStart.toFixed(3)}:end=${clipEnd.toFixed(3)},asetpts=PTS-STARTPTS[asrc]`);
    }
  }

  // Burn in ASS subtitles (if subtitles or hook text exist)
  if (opts.subtitles.length > 0 || (opts.hookOverlayText && opts.hookOverlayText.trim())) {
    filterParts.push(`[vgeom]ass='${escapedAssPath}'[vout]`);
  } else {
    filterParts.push(`[vgeom]null[vout]`);
  }

  // Audio mixing graph
  const audioLabels: string[] = [];
  if (probed.hasAudio) {
    filterParts.push(`[asrc]aresample=44100,aformat=channel_layouts=stereo[avoice]`);
    audioLabels.push('[avoice]');
  }

  let nextInputIdx = 1;

  // Optional Background Music
  if (opts.music.filePath && fs.existsSync(opts.music.filePath)) {
    const musicVol = Math.max(0, Math.min(1, opts.music.volume ?? 0.14));
    const fadeIn = Math.max(0, Math.min(10, opts.music.fadeIn ?? 1));
    const fadeOut = Math.max(0, Math.min(10, opts.music.fadeOut ?? 1.5));
    const musicOffset = Math.max(0, opts.music.startOffset ?? 0);
    if (opts.music.loop !== false) {
      inputs.push('-stream_loop', '-1');
    }
    inputs.push('-i', opts.music.filePath);
    const fadeOutStart = Math.max(0, totalDuration - fadeOut);
    const effectiveVol = opts.music.ducking && probed.hasAudio ? musicVol * 0.72 : musicVol;
    filterParts.push(
      `[${nextInputIdx}:a]atrim=start=${musicOffset.toFixed(2)}:duration=${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${effectiveVol.toFixed(3)},afade=t=in:st=0:d=${fadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeOut.toFixed(2)}[amusic]`
    );
    audioLabels.push('[amusic]');
    nextInputIdx++;
  }

  // Optional SFX events placed at exact timestamps
  for (let i = 0; i < opts.sfxEvents.length; i++) {
    const sfx = opts.sfxEvents[i];
    if (!sfx.filePath || !fs.existsSync(sfx.filePath)) continue;
    inputs.push('-i', sfx.filePath);
    const delayMs = Math.max(0, Math.round(sfx.timestamp * 1000));
    const sfxVol = Math.max(0, Math.min(1.5, sfx.volume ?? 0.65));
    const label = `[asfx${i}]`;
    filterParts.push(
      `[${nextInputIdx}:a]aresample=44100,aformat=channel_layouts=stereo,volume=${sfxVol.toFixed(3)},adelay=${delayMs}|${delayMs}${label}`
    );
    audioLabels.push(label);
    nextInputIdx++;
  }

  let hasFinalAudio = false;
  if (audioLabels.length === 1) {
    filterParts.push(`${audioLabels[0]}anull[aout]`);
    hasFinalAudio = true;
  } else if (audioLabels.length > 1) {
    filterParts.push(
      `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:dropout_transition=2:normalize=0[aout]`
    );
    hasFinalAudio = true;
  }

  const args: string[] = [
    '-y',
    ...inputs,
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    '[vout]',
  ];

  if (hasFinalAudio) {
    args.push('-map', '[aout]');
  }

  const safeFps = Math.max(24, Math.min(60, Math.round(opts.fps || 30)));
  const safeCrf = Math.max(16, Math.min(35, Math.round(opts.crf || 22)));

  if (ext === 'webm') {
    args.push(
      '-c:v',
      'libvpx-vp9',
      '-crf',
      String(safeCrf),
      '-b:v',
      '0',
      '-r',
      String(safeFps),
      '-c:a',
      'libopus',
      '-b:a',
      '128k'
    );
  } else {
    args.push(
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      String(safeCrf),
      '-r',
      String(safeFps)
    );
    if (hasFinalAudio) {
      args.push('-c:a', 'aac', '-b:a', '128k');
    }
    if (ext === 'mp4') {
      args.push('-movflags', '+faststart');
    }
  }

  args.push('-t', totalDuration.toFixed(3), outputPath);

  await execFileAsync('ffmpeg', args, { timeout: 180_000, maxBuffer: 10 * 1024 * 1024 });

  const stat = fs.statSync(outputPath);
  return {
    outputPath,
    sizeBytes: stat.size,
    duration: totalDuration,
  };
}
