import { useEffect, useRef, useState } from 'react';
import { Play, RefreshCw, Square, Upload } from 'lucide-react';
import { api, getAuthToken } from '../services/api';
import type { AudioAsset } from '../types';
import { formatBytes, formatDuration } from '../utils/format';

export function AudioLibrary() {
  const [assets, setAssets] = useState<AudioAsset[]>([]);
  const [categoryTab, setCategoryTab] = useState<'all' | 'background_music' | 'sound_effect'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  async function loadAudio() {
    setLoading(true);
    try {
      const list = await api.get<AudioAsset[]>('/api/audio');
      setAssets(list);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAudio();
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  async function handleRescan() {
    setScanning(true);
    setFeedback('');
    try {
      const res = await api.post<{ scannedCount: number; assets: AudioAsset[] }>('/api/audio/scan');
      setAssets(res.assets);
      setFeedback(`Scanned audio folder and indexed ${res.scannedCount} audio files.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setScanning(false);
    }
  }

  async function handleUploadFile(file: File | null) {
    if (!file) return;
    setFeedback('');
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch('/api/audio/upload', {
        method: 'POST',
        headers: getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {},
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      setFeedback(`Added "${data.displayName}" to ${data.category === 'background_music' ? 'Background Music' : 'Sound Effects'}. Original files are never overwritten.`);
      await loadAudio();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Upload failed.');
    }
  }

  function togglePlay(asset: AudioAsset) {
    if (playingId === asset.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(asset.publicUrl);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => setPlayingId(null);
    audioRef.current = audio;
    void audio.play();
    setPlayingId(asset.id);
  }

  const bgmList = assets.filter((a) => a.category === 'background_music');
  const sfxList = assets.filter((a) => a.category === 'sound_effect');

  const visible = assets.filter((a) => {
    const matchCat = categoryTab === 'all' || a.category === categoryTab;
    const matchSearch =
      a.displayName.toLowerCase().includes(search.toLowerCase()) ||
      a.filename.toLowerCase().includes(search.toLowerCase()) ||
      a.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()));
    return matchCat && matchSearch;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Audio library</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">
            Background music is strictly separated from sound effects: only Tamar, Say Goodbye, and Ts Pmo are classified as background music.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleRescan()}
            disabled={scanning}
            className="flex items-center gap-1.5 rounded-md border border-[#252532] bg-[#121218] px-3.5 py-2 text-xs font-medium text-[#F4F4F7] hover:bg-[#191922] disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Scanning...' : 'Scan folder'}
          </button>
          <label className="flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Upload audio
            <input
              type="file"
              accept=".wav,.mp3,.m4a,.aac,.ogg,.flac,audio/*"
              className="hidden"
              onChange={(e) => {
                void handleUploadFile(e.target.files?.[0] || null);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {/* Category summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-4">
          <div className="text-xs text-[#A1A1B2]">Background music tracks</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{bgmList.length}</div>
          <div className="mt-1 text-xs text-[#717182]">Tamar · Say Goodbye · Ts Pmo</div>
        </div>
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-4">
          <div className="text-xs text-[#A1A1B2]">Sound effects</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{sfxList.length}</div>
          <div className="mt-1 text-xs text-[#717182]">Reactions, impacts, alerts & memes</div>
        </div>
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-4">
          <div className="text-xs text-[#A1A1B2]">Total indexed files</div>
          <div className="mt-1 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{assets.length}</div>
          <div className="mt-1 text-xs text-[#717182]">Originals preserved read-only</div>
        </div>
      </div>

      {feedback && (
        <div className="rounded-md border border-[#8B5CF6]/40 bg-[#8B5CF6]/10 px-4 py-2.5 text-xs text-[#DDD6FE]">
          {feedback}
        </div>
      )}

      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg border border-[#252532] bg-[#121218] p-1">
          {[
            { id: 'all', label: `All (${assets.length})` },
            { id: 'background_music', label: `Background Music (${bgmList.length})` },
            { id: 'sound_effect', label: `Sound Effects (${sfxList.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setCategoryTab(tab.id as 'all' | 'background_music' | 'sound_effect')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                categoryTab === tab.id ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search audio or tags..."
          className="w-56 rounded-md border border-[#252532] bg-[#121218] px-3 py-2 text-xs text-[#F4F4F7] placeholder-[#717182]"
        />
      </div>

      {/* Audio Table */}
      <section className="rounded-lg border border-[#252532] bg-[#121218] overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#717182]">Scanning audio files...</div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#717182]">No audio files match this filter.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#252532] text-xs font-medium text-[#717182]">
                  <th className="w-12 px-4 py-3">Play</th>
                  <th className="px-3 py-3">Track</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3">Tags</th>
                  <th className="px-3 py-3 text-right">Duration</th>
                  <th className="px-4 py-3 text-right">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252532]">
                {visible.map((asset) => {
                  const isPlaying = playingId === asset.id;
                  return (
                    <tr key={asset.id} className="hover:bg-[#191922] transition-colors">
                      <td className="px-4 py-2.5">
                        <button
                          onClick={() => togglePlay(asset)}
                          aria-label={isPlaying ? `Stop ${asset.displayName}` : `Play ${asset.displayName}`}
                          className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                            isPlaying
                              ? 'border-[#8B5CF6] bg-[#8B5CF6] text-white'
                              : 'border-[#252532] bg-[#0B0B0F] text-[#A1A1B2] hover:text-[#F4F4F7]'
                          }`}
                        >
                          {isPlaying ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[#F4F4F7]">{asset.displayName}</div>
                        <div className="text-[11px] text-[#717182]">{asset.filename}</div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <span className={asset.category === 'background_music' ? 'text-[#C4B5FD]' : 'text-[#A1A1B2]'}>
                          {asset.category === 'background_music' ? 'Background music' : 'Sound effect'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#717182]">{asset.tags.join(' · ')}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs text-[#A1A1B2] tabular-nums">
                        {formatDuration(asset.duration)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-[#717182] tabular-nums">
                        {formatBytes(asset.sizeBytes)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
