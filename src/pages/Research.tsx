import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import type { ResearchReport } from '../types';

const NICHES = ['Gaming', 'Minecraft', 'GTA', 'Podcasts', 'Commentary', 'IRL streaming', 'Esports', 'Entertainment'];

export function Research() {
  const { user, updateUser } = useAuth();
  const [reports, setReports] = useState<ResearchReport[]>([]);
  const [niche, setNiche] = useState('Gaming');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get<ResearchReport[]>('/api/research').then(setReports).catch(() => undefined);
  }, []);

  async function handleGenerate() {
    setGenerating(true);
    setError('');
    try {
      const report = await api.post<ResearchReport>('/api/research/generate', { niche });
      setReports((prev) => [report, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setGenerating(false);
    }
  }

  async function toggleAutoOptimise() {
    const next = !(user?.autoOptimise ?? false);
    const updated = await api.patch<{ autoOptimise: boolean }>('/api/auth/preferences', { autoOptimise: next });
    updateUser({ autoOptimise: updated.autoOptimise });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Niche research</h2>
          <p className="mt-1 text-sm text-[#A1A1B2]">
            Generate weekly content niche reports using your configured AI provider and your own workspace history. Never claims private competitor analytics.
          </p>
        </div>

        <label className="flex items-center gap-2.5 rounded-md border border-[#252532] bg-[#121218] px-3.5 py-2 text-xs text-[#F4F4F7] cursor-pointer">
          <input
            type="checkbox"
            checked={user?.autoOptimise ?? false}
            onChange={() => void toggleAutoOptimise()}
            className="accent-[#8B5CF6]"
          />
          Auto-optimise future clips
        </label>
      </div>

      <section className="rounded-lg border border-[#252532] bg-[#121218] p-5 space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Select niche</label>
            <select
              value={niche}
              onChange={(e) => setNiche(e.target.value)}
              className="w-56 rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            >
              {NICHES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <button
            onClick={() => void handleGenerate()}
            disabled={generating}
            className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] disabled:opacity-50 cursor-pointer"
          >
            {generating ? 'Running AI research...' : 'Generate weekly report'}
          </button>
        </div>

        {error && (
          <div className="rounded-md border border-[#F43F5E]/40 bg-[#F43F5E]/10 px-3.5 py-2 text-xs text-[#FDA4AF]">{error}</div>
        )}
      </section>

      {reports.length === 0 ? (
        <div className="rounded-lg border border-[#252532] bg-[#121218] px-6 py-16 text-center text-xs text-[#717182]">
          No niche research reports generated yet. Connect an AI provider in AI Settings and run your first report.
        </div>
      ) : (
        <div className="space-y-4">
          {reports.map((rep) => (
            <article key={rep.id} className="rounded-lg border border-[#252532] bg-[#121218] p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#252532] pb-3">
                <h3 className="font-display text-base font-semibold text-[#F4F4F7]">{rep.niche}</h3>
                <div className="text-xs text-[#717182] font-mono tabular-nums">
                  {rep.reportDate} · {rep.source}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 text-xs">
                {[
                  { label: 'Emerging topics', items: rep.reportData.emergingTopics },
                  { label: 'Popular formats', items: rep.reportData.popularFormats },
                  { label: 'Hook patterns', items: rep.reportData.hookPatterns },
                  { label: 'Subtitle trends', items: rep.reportData.subtitleTrends },
                  { label: 'Title patterns', items: rep.reportData.titlePatterns },
                  { label: 'Suggested editing changes', items: rep.reportData.suggestedEditingChanges },
                ].map((block) => (
                  <div key={block.label}>
                    <div className="mb-1.5 font-semibold text-[#F4F4F7]">{block.label}</div>
                    <ul className="space-y-1 text-[#A1A1B2] list-disc list-inside">
                      {(block.items || []).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>

              {rep.reportData.recommendedDurations && (
                <div className="border-t border-[#252532] pt-3 text-xs text-[#A1A1B2]">
                  <span className="font-semibold text-[#F4F4F7]">Recommended clip durations: </span>
                  {rep.reportData.recommendedDurations}
                </div>
              )}
              {rep.reportData.caveats && (
                <div className="text-[11px] text-[#717182]">{rep.reportData.caveats}</div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
