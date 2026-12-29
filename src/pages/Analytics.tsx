import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../services/api';

interface AnalyticsOverview {
  youtubeConnected: boolean;
  hasRemoteMetrics: boolean;
  summary: {
    totalUploads: number;
    totalClips: number;
    exportedClips: number;
    totalViews: number | null;
    totalLikes: number | null;
    avgViewsPerUpload: number | null;
  };
  timeSeries: Array<{ date: string; views: number | null; likes: number | null; clipTitle: string }>;
  clipsByPreset: Array<{ name: string; clips: number }>;
  clipsByStreamer: Array<{ name: string; clips: number }>;
}

export function Analytics() {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<AnalyticsOverview>('/api/analytics/overview')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-64 animate-pulse rounded-lg border border-[#252532] bg-[#121218]" />;
  }

  if (!data) {
    return <div className="text-sm text-[#FDA4AF]">Unable to load analytics.</div>;
  }

  const s = data.summary;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Analytics</h2>
        <p className="mt-1 text-sm text-[#A1A1B2]">
          Real workspace production counts and YouTube Analytics metrics. Unavailable remote metrics are explicitly marked rather than replaced with zero or estimates.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <div className="text-xs text-[#A1A1B2]">Total clips produced</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{s.totalClips}</div>
          <div className="mt-1 text-xs text-[#717182]">{s.exportedClips} exported via FFmpeg</div>
        </div>
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <div className="text-xs text-[#A1A1B2]">Total uploads</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">{s.totalUploads}</div>
          <div className="mt-1 text-xs text-[#717182]">{data.youtubeConnected ? 'Channel connected' : 'YouTube not connected'}</div>
        </div>
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <div className="text-xs text-[#A1A1B2]">YouTube views</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">
            {s.totalViews !== null ? s.totalViews.toLocaleString() : 'Unavailable'}
          </div>
          <div className="mt-1 text-xs text-[#717182]">
            {s.avgViewsPerUpload !== null ? `${s.avgViewsPerUpload.toLocaleString()} avg / upload` : 'Requires YouTube Analytics API'}
          </div>
        </div>
        <div className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <div className="text-xs text-[#A1A1B2]">YouTube likes</div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#F4F4F7] tabular-nums">
            {s.totalLikes !== null ? s.totalLikes.toLocaleString() : 'Unavailable'}
          </div>
          <div className="mt-1 text-xs text-[#717182]">Synced only from authorised API</div>
        </div>
      </div>

      {/* Remote views chart */}
      <section className="rounded-lg border border-[#252532] bg-[#121218] p-5">
        <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Performance over time</h3>
        {!data.hasRemoteMetrics ? (
          <div className="flex h-52 items-center justify-center text-center text-xs text-[#717182]">
            <div>
              <div className="text-sm font-medium text-[#A1A1B2]">YouTube Analytics data unavailable</div>
              <p className="mt-1 max-w-md">
                Connect your YouTube channel with OAuth 2.0 in Publishing and sync published videos to chart real views, likes, comments, and watch time.
              </p>
            </div>
          </div>
        ) : (
          <div className="mt-4 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.timeSeries}>
                <CartesianGrid stroke="#252532" strokeDasharray="3 3" />
                <XAxis dataKey="date" stroke="#717182" fontSize={11} />
                <YAxis stroke="#717182" fontSize={11} />
                <Tooltip contentStyle={{ backgroundColor: '#121218', borderColor: '#252532', fontSize: 12 }} />
                <Line type="monotone" dataKey="views" stroke="#8B5CF6" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Real Workspace Distribution Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Clips by editing preset</h3>
          {data.clipsByPreset.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-[#717182]">No clips created yet.</div>
          ) : (
            <div className="mt-4 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.clipsByPreset}>
                  <CartesianGrid stroke="#252532" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#717182" fontSize={11} />
                  <YAxis stroke="#717182" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#121218', borderColor: '#252532', fontSize: 12 }} />
                  <Bar dataKey="clips" fill="#8B5CF6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-[#252532] bg-[#121218] p-5">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Clips by streamer</h3>
          {data.clipsByStreamer.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-[#717182]">No clips created yet.</div>
          ) : (
            <div className="mt-4 h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.clipsByStreamer}>
                  <CartesianGrid stroke="#252532" strokeDasharray="3 3" />
                  <XAxis dataKey="name" stroke="#717182" fontSize={11} />
                  <YAxis stroke="#717182" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#121218', borderColor: '#252532', fontSize: 12 }} />
                  <Bar dataKey="clips" fill="#A78BFA" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
