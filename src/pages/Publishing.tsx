import { useEffect, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { ClipRecord, ScheduledPost } from '../types';
import { statusColorText } from '../utils/format';

interface YouTubeStatus {
  oauthConfiguredOnServer: boolean;
  redirectUri: string;
  requiredEnvVars: string[];
  accounts: Array<{ id: string; channelId: string; channelTitle: string; channelHandle: string; status: string }>;
}

export function Publishing() {
  const [ytStatus, setYtStatus] = useState<YouTubeStatus | null>(null);
  const [clips, setClips] = useState<ClipRecord[]>([]);
  const [posts, setPosts] = useState<ScheduledPost[]>([]);
  const [queueTab, setQueueTab] = useState<'scheduled' | 'published' | 'failed'>('scheduled');

  const [clipId, setClipId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'unlisted' | 'public'>('private');
  const [scheduledDate, setScheduledDate] = useState(() => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16));
  const [timezone, setTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  async function loadAll() {
    const [yt, clipList, postList] = await Promise.all([
      api.get<YouTubeStatus>('/api/youtube/status'),
      api.get<ClipRecord[]>('/api/clips'),
      api.get<ScheduledPost[]>('/api/posts'),
    ]);
    setYtStatus(yt);
    setClips(clipList);
    setPosts(postList);
    if (!clipId && clipList[0]) {
      setClipId(clipList[0].id);
      setTitle(clipList[0].title);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleSchedule(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (!clipId) {
      setFeedback({ type: 'error', text: 'Select a clip to schedule.' });
      return;
    }
    try {
      const iso = new Date(scheduledDate).toISOString();
      await api.post('/api/posts', {
        clipId,
        youtubeAccountId: ytStatus?.accounts[0]?.id ?? null,
        title: title.trim(),
        description: description.trim(),
        tags: tagsText
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        visibility,
        scheduledAt: iso,
        timezone,
      });
      setFeedback({ type: 'ok', text: `Scheduled "${title.trim()}" successfully (duplicate protection enabled).` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Scheduling failed.' });
    }
  }

  async function handleCancel(id: string) {
    await api.patch(`/api/posts/${id}`, { status: 'cancelled' });
    await loadAll();
  }

  async function handleDelete(id: string) {
    await api.delete(`/api/posts/${id}`);
    await loadAll();
  }

  const filteredPosts = posts.filter((p) => {
    if (queueTab === 'scheduled') return p.status === 'scheduled';
    if (queueTab === 'published') return p.status === 'published';
    return p.status === 'failed' || p.status === 'cancelled';
  });

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Publishing</h2>
        <p className="mt-1 text-sm text-[#A1A1B2]">
          Connect your YouTube channel via Google OAuth 2.0 and schedule clip uploads with duplicate prevention.
        </p>
      </div>

      {/* YouTube OAuth Connection Status */}
      <section className="rounded-lg border border-[#252532] bg-[#121218] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">YouTube Data API v3 connection</h3>
            {ytStatus?.oauthConfiguredOnServer ? (
              <p className="text-xs text-[#6EE7B7]">
                OAuth 2.0 credentials detected on server. Connected channels: {ytStatus.accounts.length}.
              </p>
            ) : (
              <p className="text-xs text-[#A1A1B2] max-w-2xl leading-relaxed">
                YouTube OAuth 2.0 is not configured on this server yet. To enable live YouTube uploads without exposing passwords or tokens to the browser, configure these environment variables on your server:
              </p>
            )}
            {!ytStatus?.oauthConfiguredOnServer && (
              <div className="mt-2 font-mono text-xs text-[#DDD6FE]">
                {ytStatus?.requiredEnvVars.join(' · ')}
              </div>
            )}
            <div className="text-[11px] text-[#717182]">
              OAuth redirect URI: <span className="font-mono">{ytStatus?.redirectUri || '—'}</span>
            </div>
          </div>
        </div>
      </section>

      {/* Schedule Upload Form */}
      <form onSubmit={(e) => void handleSchedule(e)} className="rounded-lg border border-[#252532] bg-[#121218] p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-[#F4F4F7]">Schedule a clip</h3>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Select clip</label>
            <select
              value={clipId}
              onChange={(e) => {
                setClipId(e.target.value);
                const found = clips.find((c) => c.id === e.target.value);
                if (found) setTitle(found.title);
              }}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            >
              {clips.length === 0 && <option value="">No clips available</option>}
              {clips.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.status})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">YouTube title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Clip title..."
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Tags (comma-separated)</label>
            <input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="shorts, gaming, highlight"
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Visibility</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'private' | 'unlisted' | 'public')}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 text-xs text-[#F4F4F7]"
              >
                <option value="private">Private</option>
                <option value="unlisted">Unlisted</option>
                <option value="public">Public</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Date & time</label>
              <input
                type="datetime-local"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-2 py-2 font-mono text-[11px] text-[#F4F4F7]"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Timezone</label>
              <input
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-2.5 py-2 text-xs text-[#F4F4F7]"
              />
            </div>
          </div>
        </div>

        {feedback && (
          <div
            className={`rounded-md border px-3.5 py-2 text-xs ${
              feedback.type === 'ok'
                ? 'border-[#10B981]/40 bg-[#10B981]/10 text-[#6EE7B7]'
                : 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#FDA4AF]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <button
          type="submit"
          disabled={!clipId}
          className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
        >
          Add to schedule queue
        </button>
      </form>

      {/* Queue Tabs */}
      <section className="rounded-lg border border-[#252532] bg-[#121218]">
        <div className="flex items-center gap-1 border-b border-[#252532] px-4 py-3">
          {(['scheduled', 'published', 'failed'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setQueueTab(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                queueTab === tab ? 'bg-[#191922] text-[#F4F4F7]' : 'text-[#A1A1B2] hover:text-[#F4F4F7]'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {filteredPosts.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#717182]">No {queueTab} posts.</div>
        ) : (
          <div className="divide-y divide-[#252532]">
            {filteredPosts.map((post) => (
              <div key={post.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <div className="text-sm font-medium text-[#F4F4F7]">{post.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#717182]">
                    <span className="capitalize">{post.visibility}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{new Date(post.scheduledAt).toLocaleString()}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`capitalize ${statusColorText(post.status)}`}>{post.status}</span>
                  </div>
                  {post.errorMessage && <div className="mt-1 text-[11px] text-[#FDA4AF]">{post.errorMessage}</div>}
                </div>

                <div className="flex items-center gap-2">
                  {post.status === 'scheduled' && (
                    <button
                      onClick={() => void handleCancel(post.id)}
                      className="rounded border border-[#252532] px-2.5 py-1 text-xs text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    onClick={() => void handleDelete(post.id)}
                    className="rounded border border-[#252532] p-1.5 text-[#717182] hover:text-[#FB7185] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
