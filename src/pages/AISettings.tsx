import { useEffect, useState, type FormEvent } from 'react';
import { Check, PlugZap, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import type { AiProviderRecord } from '../types';
import { statusColorText } from '../utils/format';

const PROVIDER_DEFAULTS: Record<string, { endpoint: string; model: string }> = {
  openai_compatible: { endpoint: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  anthropic: { endpoint: 'https://api.anthropic.com', model: 'claude-3-5-sonnet-latest' },
  ollama: { endpoint: 'http://localhost:11434', model: 'llama3.1' },
  custom: { endpoint: 'https://', model: '' },
};

export function AISettings() {
  const [providers, setProviders] = useState<AiProviderRecord[]>([]);
  const [name, setName] = useState('');
  const [provider, setProvider] = useState<AiProviderRecord['provider']>('openai_compatible');
  const [endpoint, setEndpoint] = useState(PROVIDER_DEFAULTS.openai_compatible.endpoint);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(PROVIDER_DEFAULTS.openai_compatible.model);
  const [temperature, setTemperature] = useState(0.4);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [timeoutSeconds, setTimeoutSeconds] = useState(45);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  async function loadProviders() {
    const list = await api.get<AiProviderRecord[]>('/api/ai-providers');
    setProviders(list);
  }

  useEffect(() => {
    void loadProviders();
  }, []);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      await api.post('/api/ai-providers', {
        name: name.trim() || `${provider} (${model})`,
        provider,
        endpoint: endpoint.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
        temperature,
        maxTokens,
        timeoutSeconds,
        isActive: true,
      });
      setName('');
      setApiKey('');
      setFeedback({ type: 'ok', text: 'AI provider saved. API key is encrypted on the server and never sent back to the browser.' });
      await loadProviders();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save provider.' });
    }
  }

  async function handleTest(id: string) {
    setTestingId(id);
    setFeedback(null);
    try {
      const res = await api.post<{ ok: boolean; message: string }>(`/api/ai-providers/${id}/test`);
      setFeedback({ type: res.ok ? 'ok' : 'error', text: res.message });
      await loadProviders();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Connection test failed.' });
    } finally {
      setTestingId(null);
    }
  }

  async function handleActivate(id: string) {
    await api.post(`/api/ai-providers/${id}/activate`);
    await loadProviders();
  }

  async function handleDelete(id: string) {
    await api.delete(`/api/ai-providers/${id}`);
    await loadProviders();
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#F4F4F7]">AI settings</h2>
        <p className="mt-1 text-sm text-[#A1A1B2]">
          Bring your own AI provider (OpenAI-compatible, Anthropic, Ollama, or custom endpoint). FrameDrop has zero Gemini dependency.
        </p>
      </div>

      <form onSubmit={(e) => void handleAdd(e)} className="rounded-lg border border-[#252532] bg-[#121218] p-6 space-y-4">
        <h3 className="font-display text-base font-semibold text-[#F4F4F7]">Add AI provider</h3>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Provider type</label>
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as AiProviderRecord['provider'];
                setProvider(next);
                setEndpoint(PROVIDER_DEFAULTS[next].endpoint);
                setModel(PROVIDER_DEFAULTS[next].model);
              }}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            >
              <option value="openai_compatible">OpenAI-compatible</option>
              <option value="anthropic">Anthropic-compatible</option>
              <option value="ollama">Ollama (self-hosted)</option>
              <option value="custom">Custom endpoint</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Label</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Primary OpenAI / Groq / Local"
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">Model name</label>
            <input
              required
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="gpt-4o-mini / llama3.1 / claude..."
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 font-mono text-xs text-[#F4F4F7]"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">API endpoint URL</label>
            <input
              required
              type="url"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 font-mono text-xs text-[#F4F4F7]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#A1A1B2]">
              API key {provider === 'ollama' ? '(optional)' : ''}
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Encrypted server-side with AES-256-GCM"
              className="w-full rounded-md border border-[#252532] bg-[#0B0B0F] px-3 py-2 text-sm text-[#F4F4F7]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs text-[#A1A1B2]">Temperature ({temperature})</label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.1}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="w-full accent-[#8B5CF6] mt-2"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#A1A1B2]">Max tokens</label>
            <input
              type="number"
              min={128}
              max={16384}
              value={maxTokens}
              onChange={(e) => setMaxTokens(Number(e.target.value) || 2048)}
              className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 font-mono text-xs text-[#F4F4F7]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#A1A1B2]">Timeout (s)</label>
            <input
              type="number"
              min={5}
              max={120}
              value={timeoutSeconds}
              onChange={(e) => setTimeoutSeconds(Number(e.target.value) || 45)}
              className="w-full rounded border border-[#252532] bg-[#0B0B0F] px-3 py-1.5 font-mono text-xs text-[#F4F4F7]"
            />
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
          className="rounded-md bg-[#8B5CF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#7C3AED] cursor-pointer"
        >
          Save provider
        </button>
      </form>

      {/* Configured Providers List */}
      <section className="rounded-lg border border-[#252532] bg-[#121218]">
        <div className="border-b border-[#252532] px-5 py-4">
          <h3 className="font-display text-sm font-semibold text-[#F4F4F7]">Configured providers</h3>
        </div>
        {providers.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#717182]">
            No AI providers configured yet. Local editing, subtitles, audio mixing, and FFmpeg exports continue to work normally without one.
          </div>
        ) : (
          <div className="divide-y divide-[#252532]">
            {providers.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#F4F4F7]">
                    <span>{p.name}</span>
                    {p.isActive && <span className="text-xs font-medium text-[#C4B5FD]">· Active</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#717182]">
                    <span>{p.provider.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{p.model}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{p.hasApiKey ? p.keyPreview : 'No key'}</span>
                  </div>
                  {p.lastTestMessage && (
                    <div className={`mt-1 text-[11px] ${statusColorText(p.lastTestStatus)}`}>{p.lastTestMessage}</div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleTest(p.id)}
                    disabled={testingId === p.id}
                    className="flex items-center gap-1 rounded border border-[#252532] bg-[#191922] px-2.5 py-1.5 text-xs text-[#F4F4F7] hover:border-[#8B5CF6] cursor-pointer"
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    {testingId === p.id ? 'Testing...' : 'Test'}
                  </button>
                  {!p.isActive && (
                    <button
                      onClick={() => void handleActivate(p.id)}
                      className="flex items-center gap-1 rounded border border-[#252532] px-2.5 py-1.5 text-xs text-[#A1A1B2] hover:text-[#F4F4F7] cursor-pointer"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Set active
                    </button>
                  )}
                  <button
                    onClick={() => void handleDelete(p.id)}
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
