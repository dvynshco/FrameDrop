import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import type { ProcessingLog } from '../types';
import { statusColorText } from '../utils/format';

interface SystemInfo {
  audioLibraryDir: string;
  ffmpegAvailable: boolean;
  allowLocalOllama: boolean;
  youtubeOAuthConfigured: boolean;
  twitchApiConfigured: boolean;
  maxUploadMb: number;
}

export function Settings() {
  const { user, updateUser } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [timezone, setTimezone] = useState(user?.defaultTimezone || 'UTC');
  const [autoOptimise, setAutoOptimise] = useState(user?.autoOptimise ?? false);
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [logs, setLogs] = useState<ProcessingLog[]>([]);
  const [savedMsg, setSavedMsg] = useState('');

  useEffect(() => {
    Promise.all([api.get<SystemInfo>('/api/system/info'), api.get<ProcessingLog[]>('/api/logs')])
      .then(([info, logRows]) => {
        setSysInfo(info);
        setLogs(logRows);
      })
      .catch(() => undefined);
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSavedMsg('');
    const updated = await api.patch<{ displayName: string; autoOptimise: boolean; defaultTimezone: string }>(
      '/api/auth/preferences',
      { displayName, defaultTimezone: timezone, autoOptimise }
    );
    updateUser(updated);
    setSavedMsg('Preferences saved.');
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">Settings</h2>
        <p className="mt-1 text-sm text-[#A1A1B2]">Manage account defaults, self-hosting configuration status, and processing logs.</p>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="rounded-lg border border-[#252532] bg-[#121218] p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-[#F4F4F7]">Account preferences</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Creator name</label>
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Default timezone</label>
            <input
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-xs text-[#F4F4F7] cursor-pointer">
          <input
            type="checkbox"
            checked={autoOptimise}
            onChange={(e) => setAutoOptimise(e.target.checked)}
            className="accent-[#8B5CF6]"
          />
          Enable auto-optimise future clips based on weekly niche research
        </label>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
          >
            Save preferences
          </button>
          {savedMsg && <span className="text-xs text-[#6EE7B7]">{savedMsg}</span>}
        </div>
      </form>

      {sysInfo && (
        <section className="rounded-lg border border-[#252532] bg-[#121218] p-6">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Environment summary</h3>
          <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <div>
              <dt className="text-[#717182]">Audio library directory</dt>
              <dd className="mt-0.5 truncate font-mono text-[#F4F4F7]">{sysInfo.audioLibraryDir}</dd>
            </div>
            <div>
              <dt className="text-[#717182]">Max video upload size</dt>
              <dd className="mt-0.5 font-mono text-[#F4F4F7] tabular-nums">{sysInfo.maxUploadMb} MB</dd>
            </div>
            <div>
              <dt className="text-[#717182]">FFmpeg video engine</dt>
              <dd className="mt-0.5 text-[#34D399]">{sysInfo.ffmpegAvailable ? 'Available' : 'Unavailable'}</dd>
            </div>
            <div>
              <dt className="text-[#717182]">YouTube OAuth 2.0</dt>
              <dd className="mt-0.5 text-[#A1A1B2]">{sysInfo.youtubeOAuthConfigured ? 'Configured' : 'Not configured'}</dd>
            </div>
            <div>
              <dt className="text-[#717182]">Twitch API credentials</dt>
              <dd className="mt-0.5 text-[#A1A1B2]">{sysInfo.twitchApiConfigured ? 'Configured' : 'Not configured'}</dd>
            </div>
            <div>
              <dt className="text-[#717182]">Local Ollama endpoints</dt>
              <dd className="mt-0.5 text-[#A1A1B2]">{sysInfo.allowLocalOllama ? 'Allowed' : 'Disabled in cloud mode'}</dd>
            </div>
          </dl>
        </section>
      )}

      <section className="rounded-lg border border-[#252532] bg-[#121218]">
        <div className="border-b border-[#252532] px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Processing logs</h3>
        </div>
        {logs.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#717182]">No logs recorded yet.</div>
        ) : (
          <div className="divide-y divide-[#252532] max-h-96 overflow-y-auto">
            {logs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
                <span className="text-[#F4F4F7]">{log.message}</span>
                <span className={`font-mono text-[11px] tabular-nums ${statusColorText(log.level)}`}>
                  {log.level} · {new Date(log.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
