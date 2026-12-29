import { z } from 'zod';
import { validateAiEndpointUrl } from './security.ts';

// FrameDrop is 100% provider-independent and NEVER integrates Gemini.
export type SupportedProvider = 'openai_compatible' | 'anthropic' | 'ollama' | 'custom';

export interface ProviderConfig {
  provider: SupportedProvider;
  endpoint: string;
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  timeoutSeconds: number;
}

export const HighlightCandidateSchema = z.object({
  startTime: z.number().nonnegative(),
  endTime: z.number().positive(),
  title: z.string().min(1).max(120),
  description: z.string().max(500).default(''),
  category: z.string().max(60).default('Highlight'),
  aiExplanation: z.string().max(600).default(''),
  confidenceScore: z.number().min(0).max(100),
  hookStart: z.number().nonnegative().nullable().optional(),
  hookEnd: z.number().positive().nullable().optional(),
  hookOverlayText: z.string().max(80).default(''),
  suggestedCaptionStyle: z.string().max(60).default('Gaming Fast'),
});

export const HighlightResponseSchema = z.object({
  highlights: z.array(HighlightCandidateSchema).min(1).max(12),
});

export const AudioSuggestionSchema = z.object({
  backgroundMusicFilename: z.string().nullable().optional(),
  musicReason: z.string().max(300).default(''),
  sfxSuggestions: z
    .array(
      z.object({
        filename: z.string(),
        timestamp: z.number().nonnegative(),
        volume: z.number().min(0.05).max(1).default(0.65),
        reason: z.string().max(200).default(''),
      })
    )
    .max(6)
    .default([]),
});

export const ResearchReportSchema = z.object({
  emergingTopics: z.array(z.string()).max(8),
  popularFormats: z.array(z.string()).max(8),
  hookPatterns: z.array(z.string()).max(8),
  subtitleTrends: z.array(z.string()).max(6),
  editingTrends: z.array(z.string()).max(6),
  recommendedDurations: z.string(),
  titlePatterns: z.array(z.string()).max(6),
  suggestedEditingChanges: z.array(z.string()).max(8),
  caveats: z.string(),
});

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('AI provider did not return valid JSON.');
  }
}

export async function callAiProvider(
  cfg: ProviderConfig,
  systemPrompt: string,
  userPrompt: string
): Promise<string> {
  const endpointCheck = validateAiEndpointUrl(cfg.endpoint, cfg.provider);
  if (!endpointCheck.ok) {
    throw new Error(endpointCheck.error);
  }

  const controller = new AbortController();
  const timeoutMs = Math.max(5, Math.min(120, cfg.timeoutSeconds || 45)) * 1000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const base = endpointCheck.normalizedUrl;

    if (cfg.provider === 'anthropic') {
      const url = base.endsWith('/messages') ? base : `${base}/v1/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: cfg.maxTokens || 2048,
          temperature: cfg.temperature ?? 0.4,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Anthropic-compatible endpoint returned HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as { content?: Array<{ text?: string }> };
      return data?.content?.[0]?.text ?? '';
    }

    if (cfg.provider === 'ollama') {
      const url = base.endsWith('/api/chat') ? base : `${base}/api/chat`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model,
          stream: false,
          options: { temperature: cfg.temperature ?? 0.4, num_predict: cfg.maxTokens || 2048 },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Ollama returned HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as { message?: { content?: string } };
      return data?.message?.content ?? '';
    }

    // OpenAI-compatible or Custom endpoint
    const url = base.endsWith('/chat/completions')
      ? base
      : base.endsWith('/v1')
        ? `${base}/chat/completions`
        : `${base}/v1/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (cfg.apiKey) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model,
        temperature: cfg.temperature ?? 0.4,
        max_tokens: cfg.maxTokens || 2048,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`AI endpoint returned HTTP ${res.status}: ${text.slice(0, 200)}`);
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data?.choices?.[0]?.message?.content ?? '';
  } finally {
    clearTimeout(timer);
  }
}

export async function testAiProviderConnection(cfg: ProviderConfig): Promise<{ ok: boolean; message: string }> {
  try {
    const reply = await callAiProvider(
      { ...cfg, maxTokens: 32, timeoutSeconds: 15 },
      'Respond with the single word OK.',
      'Connection check.'
    );
    return {
      ok: true,
      message: `Connected to ${cfg.model}. Response: "${reply.trim().slice(0, 40) || 'OK'}"`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Unable to reach AI provider.',
    };
  }
}

export async function detectHighlightsWithAi(
  cfg: ProviderConfig,
  transcriptText: string,
  durationSeconds: number,
  niche: string,
  preferredDuration: number
): Promise<z.infer<typeof HighlightResponseSchema>> {
  const systemPrompt =
    'You are a video clipping editor analyzing timestamped transcripts. Return strictly valid JSON matching {"highlights": [{"startTime": number, "endTime": number, "title": string, "description": string, "category": string, "aiExplanation": string, "confidenceScore": number, "hookStart": number|null, "hookEnd": number|null, "hookOverlayText": string, "suggestedCaptionStyle": string}]}. Never claim a clip is guaranteed to go viral. Do not fabricate misleading hooks.';
  const userPrompt = [
    `Niche: ${niche}`,
    `Total source duration (seconds): ${durationSeconds.toFixed(1)}`,
    `Preferred clip duration (seconds): ${preferredDuration}`,
    `Transcript:\n${transcriptText.slice(0, 12000)}`,
    'Identify 2 to 5 strong self-contained moments inside the video duration.',
  ].join('\n\n');

  const raw = await callAiProvider(cfg, systemPrompt, userPrompt);
  const parsed = extractJsonObject(raw);
  return HighlightResponseSchema.parse(parsed);
}

export async function selectAudioWithAi(
  cfg: ProviderConfig,
  clipTitle: string,
  clipDescription: string,
  clipDuration: number,
  musicOptions: Array<{ filename: string; displayName: string; tags: string[] }>,
  sfxOptions: Array<{ filename: string; displayName: string; tags: string[] }>
): Promise<z.infer<typeof AudioSuggestionSchema>> {
  const systemPrompt =
    'Select fitting background music and sound effects strictly from the provided lists. Return strictly valid JSON matching {"backgroundMusicFilename": string|null, "musicReason": string, "sfxSuggestions": [{"filename": string, "timestamp": number, "volume": number, "reason": string}]}. Never use a sound effect as background music and never invent filenames.';
  const userPrompt = JSON.stringify({
    clipTitle,
    clipDescription,
    clipDuration,
    availableBackgroundMusic: musicOptions,
    availableSoundEffects: sfxOptions,
  });

  const raw = await callAiProvider(cfg, systemPrompt, userPrompt);
  const parsed = extractJsonObject(raw);
  return AudioSuggestionSchema.parse(parsed);
}

export async function generateNicheResearchWithAi(
  cfg: ProviderConfig,
  niche: string,
  channelSummary: string
): Promise<z.infer<typeof ResearchReportSchema>> {
  const systemPrompt =
    'You are a short-form content strategist. Produce honest, practical niche recommendations based strictly on the provided channel summary and general public format knowledge. Never claim access to private competitor analytics or illegal audio reuse. Return strictly valid JSON matching {"emergingTopics": string[], "popularFormats": string[], "hookPatterns": string[], "subtitleTrends": string[], "editingTrends": string[], "recommendedDurations": string, "titlePatterns": string[], "suggestedEditingChanges": string[], "caveats": string}.';
  const userPrompt = `Content niche: ${niche}\nUser's own channel performance summary:\n${channelSummary}`;

  const raw = await callAiProvider(cfg, systemPrompt, userPrompt);
  const parsed = extractJsonObject(raw);
  return ResearchReportSchema.parse(parsed);
}
