import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import type { EditingPreset, Streamer } from '../types';

const DEFAULT_CONFIG = {
  preferredDuration: 45,
  preferredAspectRatio: '9:16',
  captionStyle: 'word_by_word',
  subtitleColor: '#FFFFFF',
  highlightColor: '#8B5CF6',
  musicPreference: 'auto',
  sfxIntensity: 'medium',
  hookPreference: 'auto',
  defaultTemplate: 'Gaming Fast',
  publishingDestination: '',
  brandingText: '',
};

const NICHES = ['Gaming', 'Minecraft', 'GTA', 'Podcasts', 'Commentary', 'IRL streaming', 'Esports', 'Entertainment'];

export function Streamers() {
  const [streamers, setStreamers] = useState<Streamer[]>([]);
  const [presets, setPresets] = useState<EditingPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [niche, setNiche] = useState('Gaming');
  const [description, setDescription] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [twitchUrl, setTwitchUrl] = useState('');
  const [config, setConfig] = useState(DEFAULT_CONFIG);

  async function loadAll() {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([api.get<Streamer[]>('/api/streamers'), api.get<EditingPreset[]>('/api/presets')]);
      setStreamers(s);
      setPresets(p);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load streamers.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function openNew() {
    setEditingId(null);
    setName('');
    setNiche('Gaming');
    setDescription('');
    setYoutubeUrl('');
    setTwitchUrl('');
    setConfig(DEFAULT_CONFIG);
    setError('');
    setShowForm(true);
  }

  function openEdit(s: Streamer) {
    setEditingId(s.id);
    setName(s.name);
    setNiche(s.niche);
    setDescription(s.description);
    setYoutubeUrl(s.youtubeUrl);
    setTwitchUrl(s.twitchUrl);
    setConfig({ ...DEFAULT_CONFIG, ...s.configuration });
    setError('');
    setShowForm(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const payload = { name, niche, description, youtubeUrl, twitchUrl, configuration: config };
      if (editingId) {
        await api.patch(`/api/streamers/${editingId}`, payload);
      } else {
        await api.post('/api/streamers', payload);
      }
      setShowForm(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    }
  }

  async function handleDuplicate(id: string) {
    await api.post(`/api/streamers/${id}/duplicate`);
    await loadAll();
  }

  async function handleDelete(id: string, streamerName: string) {
    if (!window.confirm(`Delete streamer profile "${streamerName}"? Videos and clips will remain in your library.`)) return;
    await api.delete(`/api/streamers/${id}`);
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Streamers</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">
            Create unlimited creator profiles. Selecting a streamer during import automatically applies their caption, aspect ratio, and audio defaults.
          </p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-1.5 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Add streamer
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-4 py-2.5 text-xs text-[#FDA4AF]">{error}</div>
      )}

      {showForm && (
        <form onSubmit={(e) => void handleSave(e)} className="rounded-lg border border-[#252532] bg-[#121218] p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-[#252532] pb-3">
            <h3 className="font-display text-base font-semibold text-[#F4F4F7]">
              {editingId ? 'Edit streamer profile' : 'New streamer profile'}
            </h3>
            <button type="button" onClick={() => setShowForm(false)} className="text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Streamer name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. KaiPlays"
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7] focus:border-[#8B5CF6] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Content niche</label>
              <select
                value={niche}
                onChange={(e) => setNiche(e.target.value)}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7] focus:border-[#8B5CF6] focus:outline-none"
              >
                {NICHES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">YouTube channel URL</label>
              <input
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://youtube.com/@handle"
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7] focus:border-[#8B5CF6] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Twitch channel URL</label>
              <input
                value={twitchUrl}
                onChange={(e) => setTwitchUrl(e.target.value)}
                placeholder="https://twitch.tv/handle"
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7] focus:border-[#8B5CF6] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Profile description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Editing tone, pacing notes, audience style..."
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7] focus:border-[#8B5CF6] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-[#252532] pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Default editing preset</label>
              <select
                value={config.defaultTemplate}
                onChange={(e) => setConfig((c) => ({ ...c, defaultTemplate: e.target.value }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Aspect ratio</label>
              <select
                value={config.preferredAspectRatio}
                onChange={(e) => setConfig((c) => ({ ...c, preferredAspectRatio: e.target.value }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              >
                <option value="9:16">9:16 (Vertical Shorts)</option>
                <option value="16:9">16:9 (Landscape)</option>
                <option value="1:1">1:1 (Square)</option>
                <option value="4:5">4:5 (Portrait)</option>
                <option value="4:3">4:3 (Classic)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Preferred duration (s)</label>
              <input
                type="number"
                min={10}
                max={180}
                value={config.preferredDuration}
                onChange={(e) => setConfig((c) => ({ ...c, preferredDuration: Number(e.target.value) || 45 }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 font-mono text-sm text-[#F4F4F7] tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">SFX intensity</label>
              <select
                value={config.sfxIntensity}
                onChange={(e) => setConfig((c) => ({ ...c, sfxIntensity: e.target.value }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              >
                <option value="none">None</option>
                <option value="low">Minimal</option>
                <option value="medium">Balanced</option>
                <option value="high">Frequent</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Caption style</label>
              <select
                value={config.captionStyle}
                onChange={(e) => setConfig((c) => ({ ...c, captionStyle: e.target.value }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              >
                <option value="word_by_word">Word-by-word</option>
                <option value="sentence">Sentence</option>
                <option value="two_line">Two-line</option>
                <option value="karaoke">Karaoke highlight</option>
                <option value="static">Static</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Hook preference</label>
              <select
                value={config.hookPreference}
                onChange={(e) => setConfig((c) => ({ ...c, hookPreference: e.target.value }))}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
              >
                <option value="auto">Automatic hook placement</option>
                <option value="manual">Manual hook selection</option>
                <option value="none">Keep chronological</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Highlight color</label>
              <input
                type="color"
                value={config.highlightColor}
                onChange={(e) => setConfig((c) => ({ ...c, highlightColor: e.target.value }))}
                className="h-9 w-full cursor-pointer rounded-md border border-[#252532] bg-[#0B0B0F] p-1"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Subtitle color</label>
              <input
                type="color"
                value={config.subtitleColor}
                onChange={(e) => setConfig((c) => ({ ...c, subtitleColor: e.target.value }))}
                className="h-9 w-full cursor-pointer rounded-md border border-[#252532] bg-[#0B0B0F] p-1"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md border border-[#252532] px-4 py-2 text-xs font-medium text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
            >
              {editingId ? 'Save changes' : 'Create profile'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-lg border border-[#252532] bg-[#121218]" />
          ))}
        </div>
      ) : streamers.length === 0 ? (
        <div className="rounded-lg border border-[#252532] bg-[#121218] px-6 py-16 text-center">
          <div className="text-sm font-semibold text-[#F4F4F7]">No streamer profiles yet</div>
          <p className="mt-1 text-xs text-[#717182]">
            Add profiles for gaming, podcast, or commentary creators to automate preset, subtitle, and aspect ratio defaults.
          </p>
          <button
            onClick={openNew}
            className="mt-4 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
          >
            Create first streamer
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {streamers.map((s) => (
            <article key={s.id} className="flex flex-col justify-between rounded-lg border border-[#252532] bg-[#121218] p-5">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#F4F4F7]">{s.name}</h3>
                    <div className="mt-1 flex items-center gap-2 text-xs text-[#717182]">
                      <span>{s.niche}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{s.configuration.preferredAspectRatio || '9:16'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{s.configuration.preferredDuration || 45}s</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEdit(s)}
                      title="Edit profile"
                      className="rounded p-1.5 text-[#A1A1B2] hover:bg-[#191922] hover:text-[#F4F4F7] cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void handleDuplicate(s.id)}
                      title="Duplicate profile"
                      className="rounded p-1.5 text-[#A1A1B2] hover:bg-[#191922] hover:text-[#F4F4F7] cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => void handleDelete(s.id, s.name)}
                      title="Delete profile"
                      className="rounded p-1.5 text-[#A1A1B2] hover:bg-[#191922] hover:text-[#FB7185] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {s.description && <p className="mt-3 text-xs text-[#A1A1B2] leading-relaxed">{s.description}</p>}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#252532] pt-3 text-xs text-[#717182]">
                <span>Preset: {s.configuration.defaultTemplate || 'Gaming Fast'}</span>
                <span className="font-mono tabular-nums">
                  {s.videoCount} videos · {s.clipCount} clips
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
