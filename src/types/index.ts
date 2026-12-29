export interface User {
  id: string;
  email: string;
  displayName: string;
  autoOptimise: boolean;
  defaultTimezone: string;
}

export interface StreamerConfig {
  preferredDuration: number;
  preferredAspectRatio: string;
  captionStyle: string;
  subtitleColor: string;
  highlightColor: string;
  musicPreference: string;
  sfxIntensity: string;
  hookPreference: string;
  defaultTemplate: string;
  publishingDestination: string;
  brandingText: string;
}

export interface Streamer {
  id: string;
  name: string;
  avatarUrl: string;
  description: string;
  youtubeUrl: string;
  twitchUrl: string;
  niche: string;
  configuration: StreamerConfig;
  createdAt: string;
  updatedAt: string;
  clipCount: number;
  videoCount: number;
}

export interface SubtitleCue {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface VideoRecord {
  id: string;
  streamerId: string | null;
  streamerName: string | null;
  sourceType: string;
  sourceUrl: string;
  title: string;
  description: string;
  duration: number;
  width: number;
  height: number;
  fps: number;
  sizeBytes: number;
  hasLocalMedia: boolean;
  hasThumbnail: boolean;
  processingStatus: string;
  progress: number;
  errorMessage: string;
  clipCount: number;
  createdAt: string;
  updatedAt: string;
  transcript?: {
    id: string;
    language: string;
    fullText: string;
    segments: SubtitleCue[];
  } | null;
}

export interface ClipStyle {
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
  maxWordsPerLine?: number;
  maxCharsPerLine?: number;
  videoCrop?: string;
  zoomIntensity?: number;
  transitionStyle?: string;
  sfxIntensity?: string;
  musicVolume?: number;
  duckingEnabled?: boolean;
}

export interface MusicConfig {
  assetId?: string | null;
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
  timestamp: number;
  volume: number;
  fadeOut?: number;
}

export interface ClipRecord {
  id: string;
  videoId: string;
  videoTitle: string;
  videoDuration: number;
  streamerId: string | null;
  streamerName: string | null;
  startTime: number;
  endTime: number;
  title: string;
  description: string;
  category: string;
  aiExplanation: string;
  confidenceScore: number;
  hookMode: 'auto' | 'manual' | 'none';
  hookStart: number | null;
  hookEnd: number | null;
  hookOverlayText: string;
  editingPreset: string;
  aspectRatio: string;
  customWidth: number;
  customHeight: number;
  resolution: '720p' | '1080p' | '1440p' | '2160p';
  exportFormat: 'mp4' | 'mov' | 'webm';
  fps: number;
  crf: number;
  subtitles: SubtitleCue[];
  style: ClipStyle;
  musicConfig: MusicConfig;
  sfxEvents: SfxEvent[];
  hasExportedFile: boolean;
  status: string;
  exportProgress: number;
  errorMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface EditingPreset {
  id: string;
  name: string;
  isSystem: boolean;
  settings: ClipStyle;
  createdAt: string;
}

export interface AudioAsset {
  id: string;
  filename: string;
  displayName: string;
  category: 'background_music' | 'sound_effect';
  publicUrl: string;
  duration: number;
  sizeBytes: number;
  format: string;
  sampleRate: number | null;
  tags: string[];
  isSharedLibrary: boolean;
  createdAt: string;
}

export interface AiProviderRecord {
  id: string;
  name: string;
  provider: 'openai_compatible' | 'anthropic' | 'ollama' | 'custom';
  endpoint: string;
  hasApiKey: boolean;
  keyPreview: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutSeconds: number;
  isActive: boolean;
  lastTestStatus: string;
  lastTestMessage: string;
  lastTestedAt: string | null;
}

export interface ScheduledPost {
  id: string;
  clipId: string;
  clipTitle: string;
  streamerId: string | null;
  streamerName: string | null;
  youtubeAccountId: string | null;
  channelTitle: string | null;
  title: string;
  description: string;
  tags: string[];
  visibility: 'private' | 'unlisted' | 'public';
  scheduledAt: string;
  timezone: string;
  status: string;
  attempts: number;
  youtubeVideoId: string;
  errorMessage: string;
  publishedAt: string | null;
}

export interface ResearchReport {
  id: string;
  niche: string;
  reportDate: string;
  source: string;
  reportData: {
    emergingTopics?: string[];
    popularFormats?: string[];
    hookPatterns?: string[];
    subtitleTrends?: string[];
    editingTrends?: string[];
    recommendedDurations?: string;
    titlePatterns?: string[];
    suggestedEditingChanges?: string[];
    caveats?: string;
  };
  createdAt: string;
}

export interface ProcessingLog {
  id: string;
  entityType: string;
  entityId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  createdAt: string;
}

export interface DashboardData {
  metrics: {
    videosProcessed: number;
    clipsGenerated: number;
    publishedVideos: number;
    totalViews: number | null;
    avgViews: number | null;
    awaitingApproval: number;
    scheduledUploads: number;
    streamerCount: number;
  };
  youtubeConnected: boolean;
  aiConfigured: boolean;
  processingQueue: Array<{ id: string; title: string; status: string; progress: number; updatedAt: string }>;
  recentActivity: ProcessingLog[];
  recentClips: Array<{
    id: string;
    title: string;
    status: string;
    aspectRatio: string;
    startTime: number;
    endTime: number;
    editingPreset: string;
    createdAt: string;
    streamerName: string | null;
  }>;
  recentPublished: Array<{
    id: string;
    title: string;
    status: string;
    scheduledAt: string;
    publishedAt: string | null;
    youtubeVideoId: string;
    visibility: string;
  }>;
}
