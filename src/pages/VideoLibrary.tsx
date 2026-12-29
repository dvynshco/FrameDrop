import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Film, Scissors, Trash2 } from 'lucide-react';
import { api, mediaUrl } from '../services/api';
import type { VideoRecord } from '../types';
import { formatBytes, formatDateShort, formatDuration, statusColorText } from '../utils/format';

export function VideoLibrary() {
  const navigate = useNavigate();
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadVideos() {
    setLoading(true);
    try {
      const data = await api.get<VideoRecord[]>('/api/videos');
      setVideos(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadVideos();
  }, []);

  async function handleDelete(id: string, title: string) {
    if (!window.confirm(`Delete "${title}" and its associated clips?`)) return;
    await api.delete(`/api/videos/${id}`);
    await loadVideos();
  }

  async function handleQuickClip(v: VideoRecord) {
    const clip = await api.post<{ id: string }>('/api/clips', {
      videoId: v.id,
      title: `${v.title} — Clip`,
      startTime: 0,
      endTime: Math.min(20, v.duration > 0 ? v.duration : 15),
      streamerId: v.streamerId,
    });
    navigate(`/editor/${clip.id}`);
  }

  const filtered = videos.filter(
    (v) =>
      v.title.toLowerCase().includes(search.toLowerCase()) ||
      (v.streamerName || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Video library</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">Manage uploaded recordings, FFmpeg source videos, and validated platform URL imports.</p>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search videos..."
            className="w-56 rounded-md border border-[#252532] bg-[#121218] px-3 py-2 text-xs text-[#F4F4F7] placeholder-[#717182] focus:border-[#8B5CF6] focus:outline-none"
          />
          <button
            onClick={() => navigate('/create')}
            className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] whitespace-nowrap cursor-pointer"
          >
            Import video
          </button>
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-60 animate-pulse rounded-lg border border-[#252532] bg-[#121218]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-[#252532] bg-[#121218] px-6 py-16 text-center">
          <div className="text-sm font-semibold text-[#F4F4F7]">No videos found</div>
          <p className="mt-1 text-xs text-[#717182]">Upload a local video or generate a test source in Create Clips.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((v) => (
            <article key={v.id} className="overflow-hidden rounded-lg border border-[#252532] bg-[#121218] flex flex-col">
              <div className="relative aspect-video bg-[#0B0B0F] flex items-center justify-center border-b border-[#252532]">
                {v.hasThumbnail ? (
                  <img
                    src={mediaUrl(`/api/media/thumbnail/${v.id}`)}
                    alt={v.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Film className="h-8 w-8 text-[#3A3A4D]" />
                )}
                <div className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[11px] text-[#F4F4F7] tabular-nums">
                  {formatDuration(v.duration)}
                </div>
              </div>

              <div className="p-4 flex flex-1 flex-col justify-between gap-3">
                <div>
                  <h3 className="truncate font-display text-sm font-semibold text-[#F4F4F7]">{v.title}</h3>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#717182]">
                    <span className="capitalize">{v.sourceType.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{v.streamerName || 'Unassigned'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{v.width > 0 ? `${v.width}×${v.height}` : 'Metadata only'}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[#717182]">
                    <span className={`capitalize ${statusColorText(v.processingStatus)}`}>{v.processingStatus}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatBytes(v.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDateShort(v.createdAt)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 border-t border-[#252532] pt-3">
                  <button
                    disabled={!v.hasLocalMedia}
                    onClick={() => void handleQuickClip(v)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#191922] border border-[#252532] px-3 py-1.5 text-xs font-medium text-[#F4F4F7] hover:border-[#8B5CF6] disabled:opacity-40 cursor-pointer"
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    New clip in editor
                  </button>
                  <button
                    onClick={() => void handleDelete(v.id, v.title)}
                    title="Delete video"
                    className="rounded-md border border-[#252532] p-1.5 text-[#A1A1B2] hover:text-[#FB7185] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
