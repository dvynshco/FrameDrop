import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../services/api';
import type { DashboardData } from '../types';
import { formatDateShort, formatDuration, statusColorText } from '../utils/format';

export function Dashboard() {
  const navigate = useNavigate();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .get<DashboardData>('/api/dashboard')
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load dashboard.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-[#252532] bg-[#121218]" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-lg border border-[#252532] bg-[#121218]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-[#F43F5E]/40 bg-[#121218] p-6 space-y-2">
        <h2 className="font-display text-base font-semibold text-[#F4F4F7]">Backend API unavailable</h2>
        <p className="text-sm text-[#FDA4AF]">{error || 'Unable to load dashboard data.'}</p>
        <p className="text-xs text-[#A1A1B2] leading-relaxed">
          To run FrameDrop live, deploy the repository using the included <code className="font-mono text-[#DDD6FE]">Dockerfile</code> on a host that supports Node.js and FFmpeg (such as Railway, Render, or Fly.io), or keep the frontend on Vercel and set <code className="font-mono text-[#DDD6FE]">VITE_API_BASE_URL</code> to your hosted backend URL.
        </p>
      </div>
    );
  }

  const m = data.metrics;
  const kpis = [
    { label: 'Videos processed', value: String(m.videosProcessed), meta: `${m.streamerCount} streamer profiles` },
    { label: 'Clips generated', value: String(m.clipsGenerated), meta: `${m.awaitingApproval} awaiting approval` },
    { label: 'Published videos', value: String(m.publishedVideos), meta: `${m.scheduledUploads} scheduled` },
    {
      label: 'Total views',
      value: m.totalViews !== null ? m.totalViews.toLocaleString() : 'Unavailable',
      meta: m.avgViews !== null ? `${m.avgViews.toLocaleString()} avg / video` : 'Connect YouTube Analytics',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header + Quick Actions */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Studio overview</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">
            All counts reflect records stored in your workspace database. No fabricated metrics are shown.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => navigate('/create')}
            className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors whitespace-nowrap cursor-pointer"
          >
            Create clips
          </button>
          <button
            onClick={() => navigate('/streamers')}
            className="rounded-md border border-[#252532] bg-[#121218] px-3.5 py-2 text-xs font-medium text-[#F4F4F7] hover:bg-[#191922] transition-colors whitespace-nowrap cursor-pointer"
          >
            Add streamer
          </button>
          <button
            onClick={() => navigate('/editor')}
            className="rounded-md border border-[#252532] bg-[#121218] px-3.5 py-2 text-xs font-medium text-[#F4F4F7] hover:bg-[#191922] transition-colors whitespace-nowrap cursor-pointer"
          >
            Open editor
          </button>
          <button
            onClick={() => navigate('/analytics')}
            className="rounded-md border border-[#252532] bg-[#121218] px-3.5 py-2 text-xs font-medium text-[#F4F4F7] hover:bg-[#191922] transition-colors whitespace-nowrap cursor-pointer"
          >
            View analytics
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-lg border border-[#252532] bg-[#121218] p-5">
            <div className="text-xs font-medium text-[#A1A1B2]">{kpi.label}</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{kpi.value}</div>
            <div className="mt-1.5 text-xs text-[#717182]">{kpi.meta}</div>
          </div>
        ))}
      </div>

      {/* Configuration Readiness Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex items-center justify-between rounded-lg border border-[#252532] bg-[#121218] px-5 py-4">
          <div>
            <div className="text-sm font-semibold text-[#F4F4F7]">AI provider</div>
            <div className="mt-0.5 text-xs text-[#A1A1B2]">
              {data.aiConfigured
                ? 'Custom AI endpoint active for highlight detection and research.'
                : 'Not configured yet. Local transcription editing and FFmpeg exports still work.'}
            </div>
          </div>
          <button
            onClick={() => navigate('/ai-settings')}
            className="rounded-md border border-[#252532] bg-[#191922] px-3 py-1.5 text-xs font-medium text-[#F4F4F7] hover:border-[#8B5CF6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {data.aiConfigured ? 'Manage' : 'Configure'}
          </button>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-[#252532] bg-[#121218] px-5 py-4">
          <div>
            <div className="text-sm font-semibold text-[#F4F4F7]">YouTube OAuth 2.0</div>
            <div className="mt-0.5 text-xs text-[#A1A1B2]">
              {data.youtubeConnected
                ? 'Channel connected for uploads and analytics sync.'
                : 'Not connected. Configure OAuth credentials in Publishing to upload directly.'}
            </div>
          </div>
          <button
            onClick={() => navigate('/publishing')}
            className="rounded-md border border-[#252532] bg-[#191922] px-3 py-1.5 text-xs font-medium text-[#F4F4F7] hover:border-[#8B5CF6] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {data.youtubeConnected ? 'Manage' : 'Set up'}
          </button>
        </div>
      </div>

      {/* Main Split: Recent Clips + Processing Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-lg border border-[#252532] bg-[#121218]">
          <div className="flex items-center justify-between border-b border-[#252532] px-5 py-4">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Recent clips</h3>
            <button
              onClick={() => navigate('/editor')}
              className="text-xs font-medium text-[#A78BFA] hover:text-[#C4B5FD] cursor-pointer"
            >
              Open workspace
            </button>
          </div>
          {data.recentClips.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <div className="text-sm font-medium text-[#F4F4F7]">No clips created yet</div>
              <p className="mt-1 text-xs text-[#717182]">
                Upload a video or generate an FFmpeg sample clip source in Create Clips to start editing.
              </p>
              <button
                onClick={() => navigate('/create')}
                className="mt-4 rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] transition-colors cursor-pointer"
              >
                Import first video
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#252532] text-xs font-medium text-[#717182]">
                    <th className="px-5 py-3">Clip title</th>
                    <th className="px-3 py-3">Streamer</th>
                    <th className="px-3 py-3">Preset</th>
                    <th className="px-3 py-3 text-right">Length</th>
                    <th className="px-5 py-3 text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#252532]">
                  {data.recentClips.map((clip) => (
                    <tr
                      key={clip.id}
                      onClick={() => navigate(`/editor/${clip.id}`)}
                      className="cursor-pointer hover:bg-[#191922] transition-colors"
                    >
                      <td className="px-5 py-3 font-medium text-[#F4F4F7]">{clip.title}</td>
                      <td className="px-3 py-3 text-xs text-[#A1A1B2]">{clip.streamerName || 'Unassigned'}</td>
                      <td className="px-3 py-3 text-xs text-[#A1A1B2]">{clip.editingPreset}</td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-[#A1A1B2] tabular-nums">
                        {formatDuration(clip.endTime - clip.startTime)}
                      </td>
                      <td className={`px-5 py-3 text-right text-xs font-medium capitalize ${statusColorText(clip.status)}`}>
                        {clip.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#252532] bg-[#121218]">
          <div className="border-b border-[#252532] px-5 py-4">
            <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Recent activity</h3>
          </div>
          {data.recentActivity.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-[#717182]">
              No processing activity recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#252532]">
              {data.recentActivity.slice(0, 7).map((item) => (
                <div key={item.id} className="px-5 py-3.5">
                  <div className="text-xs text-[#F4F4F7] leading-relaxed">{item.message}</div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[#717182]">
                    <span className={`capitalize ${statusColorText(item.level)}`}>{item.level}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{item.entityType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatDateShort(item.createdAt)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
