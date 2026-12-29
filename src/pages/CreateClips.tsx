import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Film, Link2, Sparkles, Upload, X } from 'lucide-react';
import { api, getAuthToken } from '../services/api';
import type { ClipRecord, Streamer, VideoRecord } from '../types';
import { formatDuration, statusColorText } from '../utils/format';

export function CreateClips() {
  const navigate = useNavigate();
  const [streamers, setStreamers] = useState<Streamer[]>([]);
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [candidates, setCandidates] = useState<ClipRecord[]>([]);
  const [mode, setMode] = useState<'upload' | 'url' | 'sample'>('upload');
  const [streamerId, setStreamerId] = useState('');
  const [title, setTitle] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  async function refresh() {
    const [s, v, c] = await Promise.all([
      api.get<Streamer[]>('/api/streamers'),
      api.get<VideoRecord[]>('/api/videos'),
      api.get<ClipRecord[]>('/api/clips?status=candidate'),
    ]);
    setStreamers(s);
    setVideos(v);
    setCandidates(c);
  }

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, []);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setFeedback({ type: 'error', text: 'Select a video file (MP4, MOV, MKV, WebM, AVI).' });
      return;
    }
    setBusy(true);
    setUploadProgress(0);
    setFeedback(null);

    try {
      const form = new FormData();
      form.append('file', file);
      if (title.trim()) form.append('title', title.trim());
      if (streamerId) form.append('streamerId', streamerId);

      const video = await new Promise<VideoRecord>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/videos/upload');
        const token = getAuthToken();
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) setUploadProgress(Math.round((ev.loaded / ev.total) * 100));
        };
        xhr.onload = () => {
          try {
            const data = JSON.parse(xhr.responseText);
            if (xhr.status >= 200 && xhr.status < 300) resolve(data);
            else reject(new Error(data.error || 'Upload failed.'));
          } catch {
            reject(new Error('Upload failed.'));
          }
        };
        xhr.onerror = () => reject(new Error('Network error during upload.'));
        xhr.send(form);
      });

      setFile(null);
      setTitle('');
      setUploadProgress(0);
      setFeedback({ type: 'ok', text: `Uploaded "${video.title}" (${formatDuration(video.duration)}, ${video.width}x${video.height}). Ready to analyze.` });
      await refresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleUrlImport(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const video = await api.post<VideoRecord>('/api/videos/import-url', {
        url: sourceUrl.trim(),
        title: title.trim() || undefined,
        streamerId: streamerId || null,
      });
      setSourceUrl('');
      setTitle('');
      setFeedback({ type: 'ok', text: `${video.title} validated. ${video.errorMessage}` });
      await refresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'URL import failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateSample() {
    setBusy(true);
    setFeedback(null);
    try {
      const video = await api.post<VideoRecord>('/api/videos/generate-sample', {
        title: title.trim() || 'FFmpeg Sample Source (30s)',
        streamerId: streamerId || null,
        duration: 30,
      });
      setTitle('');
      setFeedback({
        type: 'ok',
        text: `Generated "${video.title}" locally with FFmpeg (testsrc2 + sine audio + editable transcript). Click "Detect highlights" below.`,
      });
      await refresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Sample generation failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleAnalyze(videoId: string) {
    setAnalyzingId(videoId);
    setFeedback(null);
    try {
      const res = await api.post<{ mode: string; clips: ClipRecord[] }>(`/api/videos/${videoId}/analyze`);
      setFeedback({
        type: 'ok',
        text:
          res.mode === 'ai'
            ? `AI highlight detection generated ${res.clips.length} candidate clips.`
            : `Generated ${res.clips.length} editable clips via local timeline segmentation (configure an AI provider in AI Settings for transcript scoring).`,
      });
      await refresh();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Analysis failed.' });
    } finally {
      setAnalyzingId(null);
    }
  }

  async function handleClipDecision(clipId: string, status: 'approved' | 'rejected') {
    await api.patch(`/api/clips/${clipId}`, { status });
    await refresh();
    if (status === 'approved') {
      navigate(`/editor/${clipId}`);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Create clips</h2>
        <p className="mt-1 text-sm text-[#A1A1B2]">
          Import authorised video sources, run highlight detection, and review candidate clips before opening the editor.
        </p>
      </div>

      {/* Import Source Panel */}
      <section className="rounded-lg border border-[#252532] bg-[#121218] p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-[#252532] bg-[#0B0B0F] p-1">
            {[
              { id: 'upload', label: 'Local upload', icon: Upload },
              { id: 'url', label: 'YouTube / Twitch URL', icon: Link2 },
              { id: 'sample', label: 'FFmpeg test source', icon: Film },
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMode(tab.id as 'upload' | 'url' | 'sample')}
                  className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    mode === tab.id ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs text-[#A1A1B2]">Streamer profile:</label>
            <select
              value={streamerId}
              onChange={(e) => setStreamerId(e.target.value)}
              className="rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 text-xs text-[#F4F4F7]"
            >
              <option value="">None (use defaults)</option>
              {streamers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.niche})
                </option>
              ))}
            </select>
          </div>
        </div>

        {mode === 'upload' && (
          <form onSubmit={(e) => void handleUpload(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Video title (optional)</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Defaults to filename"
                  className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">File (MP4, MOV, MKV, WebM, AVI — max 500 MB)</label>
                <input
                  type="file"
                  accept=".mp4,.mov,.mkv,.webm,.avi,video/*"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 text-xs text-[#A1A1B2] file:mr-3 file:rounded file:border-0 file:bg-[#191922] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[#F4F4F7]"
                />
              </div>
            </div>

            {uploadProgress > 0 && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-[#A1A1B2] font-mono tabular-nums">
                  <span>Uploading...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded bg-[#252532]">
                  <div className="h-full bg-[#8B5CF6] transition-all" style={{ width: `${uploadProgress}%` }} />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !file}
              className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Uploading and probing...' : 'Upload video'}
            </button>
          </form>
        )}

        {mode === 'url' && (
          <form onSubmit={(e) => void handleUrlImport(e)} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">YouTube or Twitch URL</label>
                <input
                  required
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Title override (optional)</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Auto-fetched via YouTube oEmbed when permitted"
                  className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                />
              </div>
            </div>
            <p className="text-xs text-[#717182]">
              FrameDrop validates platform URLs and respects copyright, creator permissions, and DRM rules. No DRM bypassing is performed.
            </p>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Validating URL...' : 'Validate & import metadata'}
            </button>
          </form>
        )}

        {mode === 'sample' && (
          <div className="space-y-4">
            <p className="text-xs text-[#A1A1B2] leading-relaxed">
              Generate a real 30-second MP4 video locally using FFmpeg (<code className="font-mono text-[#DDD6FE]">testsrc2</code> + sine audio + sample transcript) so you can immediately verify trimming, subtitles, background music ducking, sound effects, and real MP4/WebM/MOV exports without uploading a large file.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="FFmpeg Sample Source (30s)"
                className="w-full max-w-xs rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGenerateSample()}
                className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
              >
                {busy ? 'Generating with FFmpeg...' : 'Generate sample video'}
              </button>
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`mt-4 rounded-md border px-3.5 py-2.5 text-xs ${
              feedback.type === 'ok'
                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#FDA4AF]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </section>

      {/* Source Videos Ready for Highlight Analysis */}
      <section className="rounded-lg border border-[#252532] bg-[#121218]">
        <div className="border-b border-[#252532] px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Source videos</h3>
        </div>
        {videos.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#717182]">
            Imported videos will appear here for highlight detection.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#252532] text-xs font-medium text-[#717182]">
                  <th className="px-5 py-3">Title</th>
                  <th className="px-3 py-3">Source</th>
                  <th className="px-3 py-3">Streamer</th>
                  <th className="px-3 py-3 text-right">Duration</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252532]">
                {videos.map((v) => (
                  <tr key={v.id} className="hover:bg-[#191922] transition-colors">
                    <td className="px-5 py-3 font-medium text-[#F4F4F7]">{v.title}</td>
                    <td className="px-3 py-3 text-xs text-[#A1A1B2] capitalize">{v.sourceType.replace('_', ' ')}</td>
                    <td className="px-3 py-3 text-xs text-[#A1A1B2]">{v.streamerName || 'Unassigned'}</td>
                    <td className="px-3 py-3 text-right font-mono text-xs text-[#A1A1B2] tabular-nums">
                      {formatDuration(v.duration)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button
                        disabled={analyzingId === v.id || !v.hasLocalMedia}
                        onClick={() => void handleAnalyze(v.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#8B5CF6]/50 bg-[#8B5CF6]/15 px-3 py-1.5 text-xs font-medium text-[#DDD6FE] hover:bg-[#8B5CF6]/25 disabled:opacity-40 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        {analyzingId === v.id ? 'Analyzing...' : v.hasLocalMedia ? 'Detect highlights' : 'File needed'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Candidate Clips Queue */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-[#F4F4F7]">Candidate clips awaiting review</h3>
          <span className="font-mono text-xs text-[#717182] tabular-nums">{candidates.length} candidates</span>
        </div>

        {candidates.length === 0 ? (
          <div className="rounded-lg border border-[#252532] bg-[#121218] px-5 py-10 text-center text-xs text-[#717182]">
            Run highlight detection on a source video above to review candidate clips.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {candidates.map((c) => (
              <article key={c.id} className="rounded-lg border border-[#252532] bg-[#121218] p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-[#717182]">
                    <span>{c.category}</span>
                    <span className="font-mono tabular-nums">
                      {formatDuration(c.startTime)}–{formatDuration(c.endTime)}
                    </span>
                  </div>
                  <h4 className="mt-1.5 font-display text-base font-semibold text-[#F4F4F7]">{c.title}</h4>
                  {c.description && <p className="mt-1.5 text-xs text-[#A1A1B2] leading-relaxed">{c.description}</p>}
                  <div className="mt-2.5 text-xs text-[#717182]">
                    <span>Preset: {c.editingPreset}</span>
                    {c.confidenceScore > 0 && (
                      <>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">Score {Math.round(c.confidenceScore)}/100</span>
                      </>
                    )}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className={statusColorText(c.status)}>{c.status}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 border-t border-[#252532] pt-3">
                  <button
                    onClick={() => void handleClipDecision(c.id, 'approved')}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#8B5CF6] px-3 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Approve & open editor
                  </button>
                  <button
                    onClick={() => void handleClipDecision(c.id, 'rejected')}
                    className="flex items-center justify-center gap-1.5 rounded-md border border-[#252532] px-3 py-2 text-xs font-medium text-[#A1A1B2] hover:text-[#FB7185] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    Reject
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
