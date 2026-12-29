# FrameDrop

Open-source, self-hostable AI-powered video clipping, dynamic captioning, audio mixing, and YouTube publishing studio.

FrameDrop is **provider-independent** and does not require or integrate Gemini. Bring your own OpenAI-compatible endpoint, Anthropic-compatible endpoint, self-hosted Ollama model, or custom endpoint.

## Core Features

- **12-section dark studio workspace**: Dashboard, Create Clips, Streamers, Video Library, Editor, Audio Library, Publishing, Content Calendar, Analytics, Niche Research, AI Settings, and Settings.
- **Streamer Profiles**: Unlimited per-creator profiles storing niche, preferred duration, aspect ratio, caption style, colors, hook preference, and default editing preset.
- **Video Import**: Local upload (MP4, MOV, MKV, WebM, AVI) with FFprobe metadata extraction and thumbnailing, SSRF-safe YouTube/Twitch URL validation, plus a local FFmpeg test-source generator.
- **Real FFmpeg Video Engine**: Trim, hook-segment prepending with A/V sync, custom aspect ratios (`9:16`, `16:9`, `1:1`, `4:5`, `4:3`, custom `W×H`), resolutions (`720p`–`2160p`), `MP4`/`MOV`/`WebM`, burned-in ASS subtitles, SRT/ASS download, background music ducking/looping/fades, and timestamped SFX mixing.
- **Audio Library Classification**: Automatically scans your audio folder with FFprobe. Strictly classifies `tamar`, `say goodbye`, and `ts pmo` as **Background Music** and all other audio files as **Sound Effects**. Originals are never overwritten.
- **Security & Isolation**: `scrypt` password hashing, in-memory Bearer sessions, per-user SQLite row isolation, AES-256-GCM encryption for stored AI API keys, SSRF URL allowlisting, and path-traversal confinement.
- **Honest Analytics & Publishing**: Zero fabricated views or fake uploads. Connects to YouTube Data API v3 / Analytics API when `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` are configured.

## Quick Start

```bash
cp .env.example .env
npm install
npm run build
npm run start
```

Or run in development mode:

```bash
npm run dev
```

FrameDrop runs on `http://localhost:3000`.

### Requirements

- Node.js 22+
- `ffmpeg` and `ffprobe` installed in `PATH`

## Self-Hosting with Docker

```bash
docker compose up --build
```

## Audio Library Rules

Place your audio files inside `public/assets/aistudio/` (or set `AUDIO_LIBRARY_DIR`). On startup or when clicking **Scan folder**, FrameDrop classifies:

- **Background Music**: filenames matching `tamar`, `say goodbye`, or `ts pmo`
- **Sound Effects**: all other supported audio files (`.wav`, `.mp3`, `.m4a`, `.aac`, `.ogg`, `.flac`)

## Environment Variables

See `.env.example` for all optional server-side variables (`ENCRYPTION_KEY`, `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REDIRECT_URI`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `ALLOW_LOCAL_OLLAMA`, `AUDIO_LIBRARY_DIR`).

## License

MIT — see `LICENSE`.
