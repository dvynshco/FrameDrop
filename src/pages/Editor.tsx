import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Download, Pause, Play, Plus, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { api, mediaUrl } from '../services/api';
import type { AudioAsset, ClipRecord, ClipStyle, EditingPreset, MusicConfig, SfxEvent, SubtitleCue } from '../types';
import { formatDuration, statusColorText } from '../utils/format';

export function Editor() {
  const { clipId } = useParams();
  const navigate = useNavigate();

  const [clips, setClips] = useState<ClipRecord[]>([]);
  const [presets, setPresets] = useState<EditingPreset[]>([]);
  const [audioAssets, setAudioAssets] = useState<AudioAsset[]>([]);
  const [selected, setSelected] = useState<ClipRecord | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'style' | 'subtitles' | 'hook' | 'audio' | 'export'>('style');
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [newPresetName, setNewPresetName] = useState('');

  // Playback preview state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  async function loadWorkspace(targetId?: string) {
    const [clipList, presetList, assetList] = await Promise.all([
      api.get<ClipRecord[]>('/api/clips'),
      api.get<EditingPreset[]>('/api/presets'),
      api.get<AudioAsset[]>('/api/audio'),
    ]);
    setClips(clipList);
    setPresets(presetList);
    setAudioAssets(assetList);

    const activeId = targetId || clipId || clipList[0]?.id;
    const found = clipList.find((c) => c.id === activeId) || clipList[0] || null;
    setSelected(found);
  }

  useEffect(() => {
    void loadWorkspace(clipId);
  }, [clipId]);

  // Poll when a clip is actively exporting via FFmpeg
  useEffect(() => {
    if (!selected || selected.status !== 'exporting') {
      setExporting(false);
      return;
    }
    setExporting(true);
    const timer = setInterval(async () => {
      try {
        const fresh = await api.get<ClipRecord>(`/api/clips/${selected.id}`);
        setSelected(fresh);
        setClips((prev) => prev.map((c) => (c.id === fresh.id ? fresh : c)));
        if (fresh.status === 'exported') {
          setExporting(false);
          setMessage({ type: 'ok', text: `FFmpeg export finished (${fresh.exportFormat.toUpperCase()}, ${fresh.resolution}). Ready to download or publish.` });
        } else if (fresh.status === 'failed') {
          setExporting(false);
          setMessage({ type: 'error', text: fresh.errorMessage || 'FFmpeg export failed.' });
        }
      } catch {
        // ignore poll errors
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [selected?.id, selected?.status]);

  function updateLocalClip(partial: Partial<ClipRecord>) {
    setSelected((prev) => (prev ? { ...prev, ...partial } : prev));
  }

  function updateLocalStyle(partial: Partial<ClipStyle>) {
    setSelected((prev) => (prev ? { ...prev, style: { ...prev.style, ...partial } } : prev));
  }

  function updateLocalMusic(partial: Partial<MusicConfig>) {
    setSelected((prev) => (prev ? { ...prev, musicConfig: { ...prev.musicConfig, ...partial } } : prev));
  }

  async function saveClip(): Promise<ClipRecord | null> {
    if (!selected) return null;
    setSaving(true);
    setMessage(null);
    try {
      const updated = await api.patch<ClipRecord>(`/api/clips/${selected.id}`, {
        title: selected.title,
        description: selected.description,
        startTime: selected.startTime,
        endTime: selected.endTime,
        hookMode: selected.hookMode,
        hookStart: selected.hookStart,
        hookEnd: selected.hookEnd,
        hookOverlayText: selected.hookOverlayText,
        editingPreset: selected.editingPreset,
        aspectRatio: selected.aspectRatio,
        customWidth: selected.customWidth,
        customHeight: selected.customHeight,
        resolution: selected.resolution,
        exportFormat: selected.exportFormat,
        fps: selected.fps,
        crf: selected.crf,
        subtitles: selected.subtitles,
        style: selected.style,
        musicConfig: selected.musicConfig,
        sfxEvents: selected.sfxEvents,
      });
      setSelected(updated);
      setClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setMessage({ type: 'ok', text: 'Clip edits saved.' });
      return updated;
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save clip.' });
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleExport() {
    const saved = await saveClip();
    if (!saved) return;
    setExporting(true);
    setMessage({ type: 'ok', text: 'FFmpeg render started. Processing video, subtitles, music, and SFX...' });
    try {
      await api.post(`/api/clips/${saved.id}/export`);
      setSelected({ ...saved, status: 'exporting', exportProgress: 10 });
    } catch (err) {
      setExporting(false);
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to start export.' });
    }
  }

  async function handleAutoAudio() {
    if (!selected) return;
    setMessage(null);
    try {
      const res = await api.post<{ reason: string; musicConfig: MusicConfig; sfxEvents: SfxEvent[] }>(
        `/api/clips/${selected.id}/auto-audio`
      );
      updateLocalClip({ musicConfig: res.musicConfig, sfxEvents: res.sfxEvents });
      setMessage({ type: 'ok', text: res.reason });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Auto audio selection failed.' });
    }
  }

  async function handleSaveCustomPreset() {
    if (!selected || !newPresetName.trim()) return;
    try {
      const created = await api.post<EditingPreset>('/api/presets', {
        name: newPresetName.trim(),
        settings: selected.style,
      });
      setPresets((prev) => [...prev, created]);
      setNewPresetName('');
      updateLocalClip({ editingPreset: created.name });
      setMessage({ type: 'ok', text: `Saved custom preset "${created.name}".` });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save preset.' });
    }
  }

  function togglePlayback() {
    const vid = videoRef.current;
    if (!vid || !selected) return;
    if (vid.paused) {
      if (vid.currentTime < selected.startTime || vid.currentTime >= selected.endTime) {
        vid.currentTime = selected.startTime;
      }
      void vid.play();
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  }

  if (!selected) {
    return (
      <div className="rounded-lg border border-[#252532] bg-[#121218] px-6 py-20 text-center">
        <h2 className="font-display text-lg font-semibold text-[#F4F4F7]">No clip selected</h2>
        <p className="mt-1 text-xs text-[#717182]">
          Import a video and generate a clip candidate in Create Clips or Video Library to open the editor.
        </p>
        <button
          onClick={() => navigate('/create')}
          className="mt-5 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
        >
          Go to Create Clips
        </button>
      </div>
    );
  }

  const bgmTracks = audioAssets.filter((a) => a.category === 'background_music');
  const sfxTracks = audioAssets.filter((a) => a.category === 'sound_effect');
  const clipDuration = Math.max(1, selected.endTime - selected.startTime);
  const relTime = Math.max(0, currentTime - selected.startTime);
  const activeSubtitle = selected.subtitles.find((s) => relTime >= s.start && relTime <= s.end);
  const aspectFrameClass =
    selected.aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[430px]'
      : selected.aspectRatio === '1:1'
        ? 'aspect-square max-h-[400px]'
        : selected.aspectRatio === '4:5'
          ? 'aspect-[4/5] max-h-[420px]'
          : selected.aspectRatio === '4:3'
            ? 'aspect-[4/3] max-h-[380px]'
            : 'aspect-video max-h-[380px] w-full';

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#252532] bg-[#121218] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <select
            value={selected.id}
            onChange={(e) => navigate(`/editor/${e.target.value}`)}
            className="max-w-[260px] rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 text-xs font-medium text-[#F4F4F7]"
          >
            {clips.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <span className={`text-xs font-medium capitalize ${statusColorText(selected.status)}`}>
            {selected.status}
          </span>
          <span className="font-mono text-xs text-[#717182] tabular-nums">
            {formatDuration(selected.startTime)}–{formatDuration(selected.endTime)} ({formatDuration(clipDuration)})
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => void saveClip()}
            disabled={saving}
            className="flex items-center gap-1.5 rounded-md border border-[#252532] bg-[#191922] px-3 py-1.5 text-xs font-medium text-[#F4F4F7] hover:border-[#8B5CF6] cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            onClick={() => void handleExport()}
            disabled={exporting}
            className="flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {exporting ? 'Rendering...' : 'Export with FFmpeg'}
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`rounded-md border px-4 py-2 text-xs ${
            message.type === 'ok'
              ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
              : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#FDA4AF]'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Workspace Split: Preview + Timeline | Inspector */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7 flex flex-col gap-4">
          {/* Preview Canvas */}
          <div className="flex flex-col items-center justify-center rounded-lg border border-[#252532] bg-[#0B0B0F] p-5 min-h-[460px]">
            <div className={`relative overflow-hidden rounded-md border border-[#252532] bg-black ${aspectFrameClass}`}>
              <video
                ref={videoRef}
                src={mediaUrl(`/api/media/video/${selected.videoId}`)}
                className="h-full w-full object-cover"
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurrentTime(t);
                  if (t >= selected.endTime && isPlaying) {
                    e.currentTarget.pause();
                    setIsPlaying(false);
                  }
                }}
                onPause={() => setIsPlaying(false)}
                onPlay={() => setIsPlaying(true)}
              />

              {/* Hook text overlay preview */}
              {selected.hookOverlayText && relTime <= 3 && (
                <div className="pointer-events-none absolute top-[10%] left-4 right-4 text-center">
                  <span className="inline-block rounded bg-black/75 px-3 py-1 font-display text-xs font-bold text-white uppercase tracking-wide">
                    {selected.hookOverlayText}
                  </span>
                </div>
              )}

              {/* Live Subtitle Overlay Preview inside vertical safe area */}
              {activeSubtitle && (
                <div
                  className={`pointer-events-none absolute left-4 right-4 text-center ${
                    selected.style.position === 'top_safe'
                      ? 'top-[14%]'
                      : selected.style.position === 'center'
                        ? 'top-1/2 -translate-y-1/2'
                        : selected.style.position === 'center_low'
                          ? 'bottom-[28%]'
                          : 'bottom-[15%]'
                  }`}
                >
                  <span
                    className="inline-block rounded px-2.5 py-1 text-sm leading-snug drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]"
                    style={{
                      color: selected.style.captionColor || '#FFFFFF',
                      fontWeight: selected.style.fontWeight || 700,
                      backgroundColor:
                        selected.style.backgroundColor && selected.style.backgroundColor !== 'transparent'
                          ? selected.style.backgroundColor
                          : 'rgba(0,0,0,0.35)',
                    }}
                  >
                    {activeSubtitle.text}
                  </span>
                </div>
              )}
            </div>

            {/* Playback Controls */}
            <div className="mt-4 flex w-full max-w-lg items-center gap-3">
              <button
                onClick={togglePlayback}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#252532] bg-[#121218] text-[#F4F4F7] hover:border-[#8B5CF6] cursor-pointer"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <input
                type="range"
                min={selected.startTime}
                max={selected.endTime}
                step={0.1}
                value={Math.max(selected.startTime, Math.min(currentTime, selected.endTime))}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (videoRef.current) videoRef.current.currentTime = val;
                }}
                className="flex-1 accent-[#8B5CF6]"
              />
              <span className="font-mono text-xs text-[#A1A1B2] tabular-nums shrink-0">
                {formatDuration(relTime)} / {formatDuration(clipDuration)}
              </span>
            </div>
          </div>

          {/* Multi-Track Timeline */}
          <div className="rounded-lg border border-[#252532] bg-[#121218] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#A1A1B2]">
              <span className="font-medium text-[#F4F4F7]">Timeline</span>
              <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                <label className="flex items-center gap-1.5">
                  In:
                  <input
                    type="number"
                    step={0.5}
                    min={0}
                    max={Math.max(0, selected.endTime - 1)}
                    value={selected.startTime}
                    onChange={(e) => updateLocalClip({ startTime: Number(e.target.value) || 0 })}
                    className="w-16 rounded border border-[#252532] bg-[#0B0B0F] px-1.5 py-0.5 text-[#F4F4F7]"
                  />
                </label>
                <label className="flex items-center gap-1.5">
                  Out:
                  <input
                    type="number"
                    step={0.5}
                    min={selected.startTime + 1}
                    max={selected.videoDuration || 600}
                    value={selected.endTime}
                    onChange={(e) => updateLocalClip({ endTime: Number(e.target.value) || selected.startTime + 1 })}
                    className="w-16 rounded border border-[#252532] bg-[#0B0B0F] px-1.5 py-0.5 text-[#F4F4F7]"
                  />
                </label>
              </div>
            </div>

            {[
              { label: 'Video', color: 'bg-[#8B5CF6]/25 border-[#8B5CF6]/60', text: selected.title },
              {
                label: 'Subtitles',
                color: 'bg-[#3B82F6]/20 border-[#3B82F6]/50',
                text: `${selected.subtitles.length} cues`,
              },
              {
                label: 'Music',
                color: 'bg-[#10B981]/20 border-[#10B981]/50',
                text: bgmTracks.find((b) => b.id === selected.musicConfig.assetId)?.displayName || 'None',
              },
              {
                label: 'SFX',
                color: 'bg-[#F59E0B]/20 border-[#F59E0B]/50',
                text: `${selected.sfxEvents.length} effects placed`,
              },
            ].map((track) => (
              <div key={track.label} className="flex items-center gap-3">
                <span className="w-16 text-[11px] font-medium text-[#717182]">{track.label}</span>
                <div className={`relative h-7 flex-1 overflow-hidden rounded border px-2.5 flex items-center text-[11px] text-[#F4F4F7] ${track.color}`}>
                  <span className="truncate">{track.text}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Inspector */}
        <div className="xl:col-span-5 rounded-lg border border-[#252532] bg-[#121218] flex flex-col">
          <div className="flex border-b border-[#252532] px-2 pt-2 gap-1 overflow-x-auto">
            {[
              { id: 'style', label: 'Style' },
              { id: 'subtitles', label: 'Subtitles' },
              { id: 'hook', label: 'Hook' },
              { id: 'audio', label: 'Audio' },
              { id: 'export', label: 'Export' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setInspectorTab(t.id as typeof inspectorTab)}
                className={`rounded-t-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  inspectorTab === t.id
                    ? 'border-b-2 border-[#8B5CF6] text-[#F4F4F7]'
                    : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5 max-h-[620px]">
            {inspectorTab === 'style' && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Clip title</label>
                  <input
                    value={selected.title}
                    onChange={(e) => updateLocalClip({ title: e.target.value })}
                    className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Editing preset</label>
                  <select
                    value={selected.editingPreset}
                    onChange={(e) => {
                      const preset = presets.find((p) => p.name === e.target.value);
                      updateLocalClip({
                        editingPreset: e.target.value,
                        style: preset ? { ...preset.settings } : selected.style,
                      });
                    }}
                    className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                  >
                    {presets.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Caption color</label>
                    <input
                      type="color"
                      value={selected.style.captionColor || '#FFFFFF'}
                      onChange={(e) => updateLocalStyle({ captionColor: e.target.value })}
                      className="h-9 w-full rounded border border-[#252532] bg-[#0B0B0F] p-1"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Highlight color</label>
                    <input
                      type="color"
                      value={selected.style.highlightColor || '#8B5CF6'}
                      onChange={(e) => updateLocalStyle({ highlightColor: e.target.value })}
                      className="h-9 w-full rounded border border-[#252532] bg-[#0B0B0F] p-1"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Font size</label>
                    <input
                      type="number"
                      min={20}
                      max={96}
                      value={selected.style.fontSize ?? 48}
                      onChange={(e) => updateLocalStyle({ fontSize: Number(e.target.value) || 48 })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#F4F4F7]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Position (safe area)</label>
                    <select
                      value={selected.style.position || 'lower_third'}
                      onChange={(e) => updateLocalStyle({ position: e.target.value })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 text-xs text-[#F4F4F7]"
                    >
                      <option value="bottom_safe">Bottom safe</option>
                      <option value="lower_third">Lower third</option>
                      <option value="center_low">Center low</option>
                      <option value="center">Center</option>
                      <option value="top_safe">Top safe</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Crop mode</label>
                    <select
                      value={selected.style.videoCrop || 'fill'}
                      onChange={(e) => updateLocalStyle({ videoCrop: e.target.value })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 text-xs text-[#F4F4F7]"
                    >
                      <option value="fill">Fill frame (crop)</option>
                      <option value="fit_bars">Fit inside frame</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Zoom ({(selected.style.zoomIntensity ?? 1).toFixed(2)}x)</label>
                    <input
                      type="range"
                      min={1}
                      max={1.4}
                      step={0.02}
                      value={selected.style.zoomIntensity ?? 1}
                      onChange={(e) => updateLocalStyle({ zoomIntensity: Number(e.target.value) })}
                      className="w-full accent-[#8B5CF6] mt-2"
                    />
                  </div>
                </div>

                <div className="border-t border-[#252532] pt-4">
                  <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Save as custom preset</label>
                  <div className="flex gap-2">
                    <input
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      placeholder="Preset name..."
                      className="flex-1 rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 text-xs text-[#F4F4F7]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveCustomPreset()}
                      className="rounded-md border border-[#252532] bg-[#191922] px-3 py-1.5 text-xs font-medium text-[#F4F4F7] hover:border-[#8B5CF6] cursor-pointer"
                    >
                      Save preset
                    </button>
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === 'subtitles' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <a
                      href={mediaUrl(`/api/clips/${selected.id}/subtitles.srt`)}
                      className="rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1 text-[11px] text-[#A1A1B2] hover:text-[#F4F4F7]"
                    >
                      Download SRT
                    </a>
                    <a
                      href={mediaUrl(`/api/clips/${selected.id}/subtitles.ass`)}
                      className="rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1 text-[11px] text-[#A1A1B2] hover:text-[#F4F4F7]"
                    >
                      Download ASS
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const lastEnd = selected.subtitles[selected.subtitles.length - 1]?.end ?? 0;
                      const cue: SubtitleCue = {
                        id: `sub_${Date.now()}`,
                        start: Number(lastEnd.toFixed(1)),
                        end: Number(Math.min(clipDuration, lastEnd + 3).toFixed(1)),
                        text: 'New caption line',
                      };
                      updateLocalClip({ subtitles: [...selected.subtitles, cue] });
                    }}
                    className="flex items-center gap-1 rounded bg-[#191922] border border-[#252532] px-2.5 py-1 text-[11px] text-[#F4F4F7] hover:border-[#8B5CF6] cursor-pointer"
                  >
                    <Plus className="h-3 w-3" /> Add cue
                  </button>
                </div>

                {selected.subtitles.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#717182]">No subtitle cues yet. Click Add cue to create captions.</p>
                ) : (
                  <div className="space-y-2">
                    {selected.subtitles.map((cue, idx) => (
                      <div key={cue.id} className="rounded-md border border-[#252532] bg-[#0B0B0F] p-2.5 space-y-2">
                        <div className="flex items-center gap-2 font-mono text-[11px]">
                          <input
                            type="number"
                            step={0.1}
                            value={cue.start}
                            onChange={(e) => {
                              const next = [...selected.subtitles];
                              next[idx] = { ...cue, start: Number(e.target.value) || 0 };
                              updateLocalClip({ subtitles: next });
                            }}
                            className="w-16 rounded border border-[#252532] bg-[#121218] px-1.5 py-0.5 text-[#F4F4F7]"
                          />
                          <span className="text-[#717182]">→</span>
                          <input
                            type="number"
                            step={0.1}
                            value={cue.end}
                            onChange={(e) => {
                              const next = [...selected.subtitles];
                              next[idx] = { ...cue, end: Number(e.target.value) || 0 };
                              updateLocalClip({ subtitles: next });
                            }}
                            className="w-16 rounded border border-[#252532] bg-[#121218] px-1.5 py-0.5 text-[#F4F4F7]"
                          />
                          <button
                            type="button"
                            onClick={() => updateLocalClip({ subtitles: selected.subtitles.filter((s) => s.id !== cue.id) })}
                            className="ml-auto text-[#717182] hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          value={cue.text}
                          onChange={(e) => {
                            const next = [...selected.subtitles];
                            next[idx] = { ...cue, text: e.target.value };
                            updateLocalClip({ subtitles: next });
                          }}
                          className="w-full rounded border border-[#252532] bg-[#121218] px-2.5 py-1.5 text-xs text-[#F4F4F7]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {inspectorTab === 'hook' && (
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Hook placement mode</label>
                  <select
                    value={selected.hookMode}
                    onChange={(e) => updateLocalClip({ hookMode: e.target.value as ClipRecord['hookMode'] })}
                    className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                  >
                    <option value="none">None (keep chronological)</option>
                    <option value="auto">Automatic hook placement</option>
                    <option value="manual">Manual hook selection</option>
                  </select>
                </div>

                {selected.hookMode !== 'none' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs text-[#A1A1B2]">Hook start (s in source)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        value={selected.hookStart ?? ''}
                        onChange={(e) => updateLocalClip({ hookStart: e.target.value === '' ? null : Number(e.target.value) })}
                        className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#F4F4F7]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-[#A1A1B2]">Hook end (s in source)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={0}
                        value={selected.hookEnd ?? ''}
                        onChange={(e) => updateLocalClip({ hookEnd: e.target.value === '' ? null : Number(e.target.value) })}
                        className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#F4F4F7]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Hook text overlay (optional)</label>
                  <input
                    value={selected.hookOverlayText}
                    onChange={(e) => updateLocalClip({ hookOverlayText: e.target.value })}
                    placeholder="e.g. WAIT FOR WHAT HAPPENS NEXT"
                    className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
                  />
                  <p className="mt-1.5 text-[11px] text-[#717182]">
                    Rendered with original synchronized audio and video if prepended from a later timestamp.
                  </p>
                </div>
              </div>
            )}

            {inspectorTab === 'audio' && (
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => void handleAutoAudio()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-[#8B5CF6]/50 bg-[#8B5CF6]/15 px-3 py-2 text-xs font-medium text-[#DDD6FE] hover:bg-[#8B5CF6]/25 cursor-pointer"
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  Auto-select music & SFX
                </button>

                {/* Background Music (strictly only Tamar, Say Goodbye, Ts Pmo) */}
                <div className="space-y-3 border-b border-[#252532] pb-4">
                  <div className="text-xs font-semibold text-[#F4F4F7]">Background music</div>
                  <select
                    value={selected.musicConfig.assetId || ''}
                    onChange={(e) =>
                      updateLocalMusic({
                        assetId: e.target.value || null,
                        volume: selected.musicConfig.volume ?? 0.14,
                        fadeIn: selected.musicConfig.fadeIn ?? 1,
                        fadeOut: selected.musicConfig.fadeOut ?? 1.5,
                        loop: selected.musicConfig.loop ?? true,
                        ducking: selected.musicConfig.ducking ?? true,
                      })
                    }
                    className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-xs text-[#F4F4F7]"
                  >
                    <option value="">No background music</option>
                    {bgmTracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.displayName} ({formatDuration(track.duration)})
                      </option>
                    ))}
                  </select>

                  {selected.musicConfig.assetId && (
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <label className="col-span-2 flex items-center justify-between text-[#A1A1B2]">
                        <span>Volume ({Math.round((selected.musicConfig.volume ?? 0.14) * 100)}%)</span>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          value={selected.musicConfig.volume ?? 0.14}
                          onChange={(e) => updateLocalMusic({ volume: Number(e.target.value) })}
                          className="w-40 accent-[#8B5CF6]"
                        />
                      </label>
                      <label className="text-[#A1A1B2]">
                        Fade in (s)
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          max={10}
                          value={selected.musicConfig.fadeIn ?? 1}
                          onChange={(e) => updateLocalMusic({ fadeIn: Number(e.target.value) || 0 })}
                          className="mt-1 w-full rounded border border-[#252532] bg-[#0B0B0F] px-2 py-1 font-mono text-[#F4F4F7]"
                        />
                      </label>
                      <label className="text-[#A1A1B2]">
                        Fade out (s)
                        <input
                          type="number"
                          step={0.5}
                          min={0}
                          max={10}
                          value={selected.musicConfig.fadeOut ?? 1.5}
                          onChange={(e) => updateLocalMusic({ fadeOut: Number(e.target.value) || 0 })}
                          className="mt-1 w-full rounded border border-[#252532] bg-[#0B0B0F] px-2 py-1 font-mono text-[#F4F4F7]"
                        />
                      </label>
                      <label className="flex items-center gap-2 text-[#A1A1B2]">
                        <input
                          type="checkbox"
                          checked={selected.musicConfig.loop ?? true}
                          onChange={(e) => updateLocalMusic({ loop: e.target.checked })}
                          className="accent-[#8B5CF6]"
                        />
                        Loop track
                      </label>
                      <label className="flex items-center gap-2 text-[#A1A1B2]">
                        <input
                          type="checkbox"
                          checked={selected.musicConfig.ducking ?? true}
                          onChange={(e) => updateLocalMusic({ ducking: e.target.checked })}
                          className="accent-[#8B5CF6]"
                        />
                        Duck under speech
                      </label>
                    </div>
                  )}
                </div>

                {/* Sound Effects */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F4F4F7]">Sound effects</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (!sfxTracks[0]) return;
                        const ev: SfxEvent = {
                          id: `sfx_${Date.now()}`,
                          assetId: sfxTracks[0].id,
                          timestamp: Number(Math.min(1, clipDuration / 2).toFixed(1)),
                          volume: 0.65,
                        };
                        updateLocalClip({ sfxEvents: [...selected.sfxEvents, ev] });
                      }}
                      className="flex items-center gap-1 rounded border border-[#252532] bg-[#0B0B0F] px-2 py-1 text-[11px] text-[#F4F4F7] cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Add SFX
                    </button>
                  </div>

                  {selected.sfxEvents.length === 0 ? (
                    <p className="text-xs text-[#717182]">No sound effects placed on this clip.</p>
                  ) : (
                    selected.sfxEvents.map((ev, idx) => (
                      <div key={ev.id} className="rounded-md border border-[#252532] bg-[#0B0B0F] p-2.5 space-y-2">
                        <div className="flex items-center gap-2">
                          <select
                            value={ev.assetId}
                            onChange={(e) => {
                              const next = [...selected.sfxEvents];
                              next[idx] = { ...ev, assetId: e.target.value };
                              updateLocalClip({ sfxEvents: next });
                            }}
                            className="flex-1 rounded border border-[#252532] bg-[#121218] px-2 py-1 text-xs text-[#F4F4F7]"
                          >
                            {sfxTracks.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.displayName}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => updateLocalClip({ sfxEvents: selected.sfxEvents.filter((x) => x.id !== ev.id) })}
                            className="text-[#717182] hover:text-[#FB7185] cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center gap-3 text-[11px] text-[#A1A1B2] font-mono">
                          <label className="flex items-center gap-1.5">
                            At (s):
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              max={clipDuration}
                              value={ev.timestamp}
                              onChange={(e) => {
                                const next = [...selected.sfxEvents];
                                next[idx] = { ...ev, timestamp: Number(e.target.value) || 0 };
                                updateLocalClip({ sfxEvents: next });
                              }}
                              className="w-16 rounded border border-[#252532] bg-[#121218] px-1.5 py-0.5 text-[#F4F4F7]"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 flex-1">
                            Vol {Math.round(ev.volume * 100)}%
                            <input
                              type="range"
                              min={0.05}
                              max={1.2}
                              step={0.05}
                              value={ev.volume}
                              onChange={(e) => {
                                const next = [...selected.sfxEvents];
                                next[idx] = { ...ev, volume: Number(e.target.value) };
                                updateLocalClip({ sfxEvents: next });
                              }}
                              className="flex-1 accent-[#8B5CF6]"
                            />
                          </label>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {inspectorTab === 'export' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Aspect ratio</label>
                    <select
                      value={selected.aspectRatio}
                      onChange={(e) => updateLocalClip({ aspectRatio: e.target.value })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 text-xs text-[#F4F4F7]"
                    >
                      <option value="9:16">9:16 — Vertical Shorts</option>
                      <option value="16:9">16:9 — Landscape</option>
                      <option value="1:1">1:1 — Square</option>
                      <option value="4:5">4:5 — Portrait</option>
                      <option value="4:3">4:3 — Classic</option>
                      <option value="custom">Custom W×H</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Resolution</label>
                    <select
                      value={selected.resolution}
                      onChange={(e) => updateLocalClip({ resolution: e.target.value as ClipRecord['resolution'] })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 text-xs text-[#F4F4F7]"
                    >
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="1440p">1440p</option>
                      <option value="2160p">2160p (4K)</option>
                    </select>
                  </div>
                  {selected.aspectRatio === 'custom' && (
                    <>
                      <div>
                        <label className="mb-1 block text-xs text-[#A1A1B2]">Width (px)</label>
                        <input
                          type="number"
                          value={selected.customWidth}
                          onChange={(e) => updateLocalClip({ customWidth: Number(e.target.value) || 1080 })}
                          className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#F4F4F7]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-[#A1A1B2]">Height (px)</label>
                        <input
                          type="number"
                          value={selected.customHeight}
                          onChange={(e) => updateLocalClip({ customHeight: Number(e.target.value) || 1920 })}
                          className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-1.5 font-mono text-xs text-[#F4F4F7]"
                        />
                      </div>
                    </>
                  )}
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Format</label>
                    <select
                      value={selected.exportFormat}
                      onChange={(e) => updateLocalClip({ exportFormat: e.target.value as ClipRecord['exportFormat'] })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 text-xs text-[#F4F4F7]"
                    >
                      <option value="mp4">MP4 (H.264 + AAC)</option>
                      <option value="mov">MOV</option>
                      <option value="webm">WebM (VP9 + Opus)</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-[#A1A1B2]">Frame rate (FPS)</label>
                    <select
                      value={selected.fps}
                      onChange={(e) => updateLocalClip({ fps: Number(e.target.value) })}
                      className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 font-mono text-xs text-[#F4F4F7]"
                    >
                      <option value={24}>24 fps</option>
                      <option value={30}>30 fps</option>
                      <option value={60}>60 fps</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 flex justify-between text-xs text-[#A1A1B2]">
                      <span>CRF quality (lower = higher quality)</span>
                      <span className="font-mono">{selected.crf}</span>
                    </label>
                    <input
                      type="range"
                      min={16}
                      max={35}
                      value={selected.crf}
                      onChange={(e) => updateLocalClip({ crf: Number(e.target.value) })}
                      className="w-full accent-[#8B5CF6]"
                    />
                  </div>
                </div>

                {selected.status === 'exporting' && (
                  <div className="rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-3 text-xs text-[#FDE68A]">
                    FFmpeg render in progress...
                  </div>
                )}

                {selected.hasExportedFile && (
                  <div className="space-y-3 rounded-md border border-[#10B981]/40 bg-[#10B981]/10 p-3">
                    <div className="text-xs font-medium text-[#6EE7B7]">Exported clip ready</div>
                    <video
                      controls
                      src={mediaUrl(`/api/media/clip/${selected.id}`)}
                      className="w-full max-h-52 rounded bg-black"
                    />
                    <div className="flex gap-2">
                      <a
                        href={mediaUrl(`/api/media/clip/${selected.id}`)}
                        download={`${selected.title.replace(/[^a-zA-Z0-9_-]/g, '_')}.${selected.exportFormat}`}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#121218] border border-[#252532] py-1.5 text-xs font-medium text-[#F4F4F7]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </a>
                      <button
                        onClick={() => navigate('/publishing')}
                        className="flex-1 rounded-md bg-[#8B5CF6] py-1.5 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
                      >
                        Schedule publish
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
