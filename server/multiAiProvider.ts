/**
 * Aratraders Multi-AI Provider & Automatic Failover Engine
 *
 * Allows AI 7 Executive Council to run independently of any single AI vendor.
 * Supports: Groq, OpenRouter, xAI (Grok), DeepSeek, OpenAI, and Google Gemini via server-side
 * process.env keys only. Automatically fails over in <1s whenever a provider hits
 * high-demand spikes (503), rate limits (429), or quota caps.
 */

export type ExternalAiProviderId = 'groq' | 'openrouter' | 'xai' | 'deepseek' | 'openai';
export type AnyAiProviderId = 'gemini' | ExternalAiProviderId;

export interface AiProvidersStatus {
  primaryPreference: AnyAiProviderId | 'auto';
  gemini: boolean;
  groq: boolean;
  openrouter: boolean;
  xai: boolean;
  deepseek: boolean;
  openai: boolean;
  configuredProviders: AnyAiProviderId[];
}

interface ProviderEndpointConfig {
  id: ExternalAiProviderId;
  envKey: string;
  endpointUrl: string;
  models: string[];
  extraHeaders?: Record<string, string>;
}

const PROVIDER_CONFIGS: Record<ExternalAiProviderId, ProviderEndpointConfig> = {
  groq: {
    id: 'groq',
    envKey: 'GROQ_API_KEY',
    endpointUrl: 'https://api.groq.com/openai/v1/chat/completions',
    models: [
      String(process.env.GROQ_MODEL || '').trim() || 'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
    ],
  },
  openrouter: {
    id: 'openrouter',
    envKey: 'OPENROUTER_API_KEY',
    endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
    models: [
      String(process.env.OPENROUTER_MODEL || '').trim() || 'deepseek/deepseek-chat-v3-0324:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemini-2.0-flash-exp:free',
    ],
    extraHeaders: {
      'HTTP-Referer': 'https://aratraders.space',
      'X-Title': 'Aratraders AI Executive Council',
    },
  },
  xai: {
    id: 'xai',
    envKey: 'XAI_API_KEY',
    endpointUrl: 'https://api.x.ai/v1/chat/completions',
    models: [
      String(process.env.XAI_MODEL || '').trim() || 'grok-3-mini',
      'grok-2-latest',
    ],
  },
  deepseek: {
    id: 'deepseek',
    envKey: 'DEEPSEEK_API_KEY',
    endpointUrl: 'https://api.deepseek.com/chat/completions',
    models: [String(process.env.DEEPSEEK_MODEL || '').trim() || 'deepseek-chat'],
  },
  openai: {
    id: 'openai',
    envKey: 'OPENAI_API_KEY',
    endpointUrl: 'https://api.openai.com/v1/chat/completions',
    models: [String(process.env.OPENAI_MODEL || '').trim() || 'gpt-4o-mini', 'gpt-4.1-mini'],
  },
};

function readProviderKey(envName: string): string {
  const val = String(process.env[envName] || '').trim();
  if (!val || val.startsWith('MY_') || val === 'undefined' || val === 'null') {
    return '';
  }
  return val;
}

export function getPrimaryAiProviderPreference(): AnyAiProviderId | 'auto' {
  const pref = String(process.env.AI_PRIMARY_PROVIDER || 'auto')
    .trim()
    .toLowerCase();
  if (
    pref === 'gemini' ||
    pref === 'groq' ||
    pref === 'openrouter' ||
    pref === 'xai' ||
    pref === 'deepseek' ||
    pref === 'openai'
  ) {
    return pref;
  }
  return 'auto';
}

export function getConfiguredAiProvidersStatus(): AiProvidersStatus {
  const gemini = Boolean(readProviderKey('GEMINI_API_KEY'));
  const groq = Boolean(readProviderKey('GROQ_API_KEY'));
  const openrouter = Boolean(readProviderKey('OPENROUTER_API_KEY'));
  const xai = Boolean(readProviderKey('XAI_API_KEY'));
  const deepseek = Boolean(readProviderKey('DEEPSEEK_API_KEY'));
  const openai = Boolean(readProviderKey('OPENAI_API_KEY'));

  const configuredProviders: AnyAiProviderId[] = [];
  if (groq) configuredProviders.push('groq');
  if (openrouter) configuredProviders.push('openrouter');
  if (xai) configuredProviders.push('xai');
  if (deepseek) configuredProviders.push('deepseek');
  if (openai) configuredProviders.push('openai');
  if (gemini) configuredProviders.push('gemini');

  return {
    primaryPreference: getPrimaryAiProviderPreference(),
    gemini,
    groq,
    openrouter,
    xai,
    deepseek,
    openai,
    configuredProviders,
  };
}

export function hasAnyExternalOpenAiCompatibleProvider(): boolean {
  const s = getConfiguredAiProvidersStatus();
  return s.groq || s.openrouter || s.xai || s.deepseek || s.openai;
}

export function hasAnyConfiguredAiProvider(): boolean {
  return getConfiguredAiProvidersStatus().configuredProviders.length > 0;
}

function getOrderedExternalProviders(): ExternalAiProviderId[] {
  const baseOrder: ExternalAiProviderId[] = ['groq', 'openrouter', 'xai', 'deepseek', 'openai'];
  const pref = getPrimaryAiProviderPreference();
  const ordered =
    pref !== 'auto' && pref !== 'gemini'
      ? [pref, ...baseOrder.filter((p) => p !== pref)]
      : baseOrder;

  return ordered.filter((id) => Boolean(readProviderKey(PROVIDER_CONFIGS[id].envKey)));
}

const JSON_CONTRACT_REMINDER = [
  '',
  'STRICT JSON RESPONSE CONTRACT (MANDATORY — RETURN RAW VALID JSON ONLY, NO MARKDOWN FENCES):',
  '{',
  '  "sessionSummary": "Concise executive summary string",',
  '  "dialogue": [',
  '    {',
  '      "roleId": "cfo_accountant | ciso_security | lead_developer | devops_updater | chief_compliance | partner_api_lead | coo_orchestrator",',
  '      "replyTo": "ceo | all | <roleId>",',
  '      "message": "Formatted executive message string"',
  '    }',
  '  ],',
  '  "decisions": ["Decision 1"],',
  '  "actions": [',
  '    {',
  '      "actionType": "<allowed action name>",',
  '      "initiatedBy": "<roleId>",',
  '      "reason": "Exact justification",',
  '      "...optionalActionParams": "..."',
  '    }',
  '  ]',
  '}',
].join('\n');

export async function generateCouncilJsonViaOpenAiCompatibleFailover(params: {
  systemInstruction: string;
  userPrompt: string;
}): Promise<{ text: string; provider: ExternalAiProviderId; modelUsed: string }> {
  const providers = getOrderedExternalProviders();
  if (providers.length === 0) {
    throw new Error(
      'No fallback AI provider configured (set GROQ_API_KEY, OPENROUTER_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY in .env).'
    );
  }

  let lastError: unknown = new Error('All fallback AI providers failed.');
  const fullSystem = `${params.systemInstruction}\n${JSON_CONTRACT_REMINDER}`;
  // Trim oversized telemetry safely for 32k-128k context models while keeping all critical data
  const boundedPrompt = params.userPrompt.slice(0, 64_000);

  for (const providerId of providers) {
    const cfg = PROVIDER_CONFIGS[providerId];
    const apiKey = readProviderKey(cfg.envKey);
    if (!apiKey) continue;

    // Deduplicate models list per provider
    const uniqueModels = Array.from(new Set(cfg.models.filter(Boolean)));
    for (const model of uniqueModels) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 35_000);
      try {
        const res = await fetch(cfg.endpointUrl, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(cfg.extraHeaders || {}),
          },
          body: JSON.stringify({
            model,
            temperature: 0.25,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: fullSystem },
              { role: 'user', content: boundedPrompt },
            ],
          }),
        });

        if (!res.ok) {
          const errBody = (await res.text().catch(() => '')).slice(0, 220);
          throw new Error(`${providerId}/${model} HTTP ${res.status}: ${errBody}`);
        }

        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const content = String(data?.choices?.[0]?.message?.content || '').trim();
        if (!content) {
          throw new Error(`${providerId}/${model} returned empty content.`);
        }

        return {
          text: content,
          provider: providerId,
          modelUsed: `${providerId}:${model}`,
        };
      } catch (err) {
        lastError = err;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  throw lastError;
}
