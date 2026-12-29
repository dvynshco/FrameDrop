# Contributing to FrameDrop

Thank you for contributing to FrameDrop!

## Guidelines

1. Keep FrameDrop **provider-independent** — never hardcode a single AI vendor or add mandatory API dependencies.
2. Never commit API keys, OAuth secrets, database files, private videos, or personal audio libraries.
3. Preserve all original audio and video files when processing media with FFmpeg.
4. Keep static checks passing:
   ```bash
   npm run lint
   npm run build
   ```
5. Write clear pull request descriptions covering what changed and how it was tested.
