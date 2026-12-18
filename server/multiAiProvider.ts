/**
 * Aratraders Multi-AI Provider & Automatic Failover Engine
 *
 * Allows AI 7 Executive Council to run independently of any single AI vendor.
 * Supports: Groq, OpenRouter, xAI (Grok), DeepSeek, OpenAI, and Google Gemini via server-side
 * process.env keys only. Automatically fails over in <1s whenever a provider hits
 * high-demand spikes (503), rate limits (429), or quota caps.
 */

export type ExternalAiProviderId = 'groq' | 'cloudflare' | 'openrouter' | 'xai' | 'deepseek' | 'openai';
export type AnyAiProviderId = 'gemini' | ExternalAiProviderId;

export interface AiProvidersStatus {
  primaryPreference: AnyAiProviderId | 'auto';
  gemini: boolean;
  groq: boolean;
  cloudflare: boolean;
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
  cloudflare: {
    id: 'cloudflare',
    envKey: 'CLOUDFLARE_API_TOKEN',
    endpointUrl: 'https://api.cloudflare.com/client/v4/accounts/{accountId}/ai/v1/chat/completions',
    models: [
      String(process.env.CLOUDFLARE_MODEL || '').trim() || '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/meta/llama-3.1-8b-instruct-fast',
      '@cf/meta/llama-3.1-8b-instruct',
    ],
  },
  openrouter: {
    id: 'openrouter',
    envKey: 'OPENROUTER_API_KEY',
    endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
    models: [
      'openrouter/free',
      String(process.env.OPENROUTER_MODEL || '').trim() || 'meta-llama/llama-3.3-70b-instruct:free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'deepseek/deepseek-r1-0528:free',
      'qwen/qwen3-235b-a22b:free',
      'google/gemma-3-27b-it:free',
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
  const val = String(process.env[envName] || '')
    .replace(/\s+/g, '')
    .trim();
  if (!val || val.startsWith('MY_') || val === 'undefined' || val === 'null') {
    return '';
  }
  return val;
}

function readCloudflareAccountId(): string {
  const val = readProviderKey('CLOUDFLARE_ACCOUNT_ID');
  return /^[a-f0-9]{16,64}$/i.test(val) ? val : '';
}

function isExternalProviderConfigured(id: ExternalAiProviderId): boolean {
  if (!readProviderKey(PROVIDER_CONFIGS[id].envKey)) return false;
  if (id === 'cloudflare') return Boolean(readCloudflareAccountId());
  return true;
}

export function getPrimaryAiProviderPreference(): AnyAiProviderId | 'auto' {
  const pref = String(process.env.AI_PRIMARY_PROVIDER || 'auto')
    .trim()
    .toLowerCase();
  if (
    pref === 'gemini' ||
    pref === 'groq' ||
    pref === 'cloudflare' ||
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
  const groq = isExternalProviderConfigured('groq');
  const cloudflare = isExternalProviderConfigured('cloudflare');
  const openrouter = isExternalProviderConfigured('openrouter');
  const xai = isExternalProviderConfigured('xai');
  const deepseek = isExternalProviderConfigured('deepseek');
  const openai = isExternalProviderConfigured('openai');

  const configuredProviders: AnyAiProviderId[] = [];
  if (groq) configuredProviders.push('groq');
  if (cloudflare) configuredProviders.push('cloudflare');
  if (openrouter) configuredProviders.push('openrouter');
  if (xai) configuredProviders.push('xai');
  if (deepseek) configuredProviders.push('deepseek');
  if (openai) configuredProviders.push('openai');
  if (gemini) configuredProviders.push('gemini');

  return {
    primaryPreference: getPrimaryAiProviderPreference(),
    gemini,
    groq,
    cloudflare,
    openrouter,
    xai,
    deepseek,
    openai,
    configuredProviders,
  };
}

export function hasAnyExternalOpenAiCompatibleProvider(): boolean {
  const s = getConfiguredAiProvidersStatus();
  return s.groq || s.cloudflare || s.openrouter || s.xai || s.deepseek || s.openai;
}

export function hasAnyConfiguredAiProvider(): boolean {
  return getConfiguredAiProvidersStatus().configuredProviders.length > 0;
}

function getOrderedExternalProviders(): ExternalAiProviderId[] {
  const baseOrder: ExternalAiProviderId[] = ['groq', 'cloudflare', 'openrouter', 'xai', 'deepseek', 'openai'];
  const pref = getPrimaryAiProviderPreference();
  const ordered =
    pref !== 'auto' && pref !== 'gemini'
      ? [pref, ...baseOrder.filter((p) => p !== pref)]
      : baseOrder;

  return ordered.filter((id) => isExternalProviderConfigured(id));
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
      'No fallback AI provider configured (set GROQ_API_KEY, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID, OPENROUTER_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY in .env).'
    );
  }

  let lastError: unknown = new Error('All fallback AI providers failed.');
  const fullSystem = `${params.systemInstruction}\n${JSON_CONTRACT_REMINDER}`;
  // Keep prompt compact so free upstream providers respond quickly within cPanel gateway timeouts
  const boundedPrompt = params.userPrompt.slice(0, 20_000);

  for (const providerId of providers) {
    const cfg = PROVIDER_CONFIGS[providerId];
    const apiKey = readProviderKey(cfg.envKey);
    if (!apiKey) continue;

    let endpointUrl = cfg.endpointUrl;
    if (providerId === 'cloudflare') {
      const accountId = readCloudflareAccountId();
      if (!accountId) continue;
      endpointUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`;
    }

    // Deduplicate models list per provider
    const runtimeOverrideModel =
      providerId === 'cloudflare' ? String(process.env.CLOUDFLARE_MODEL || '').trim() : '';
    const uniqueModels = Array.from(new Set([runtimeOverrideModel, ...cfg.models].filter(Boolean)));
    for (const model of uniqueModels) {
      // OpenRouter free upstream providers frequently reject response_format: json_object with HTTP 400.
      // Omit response_format for OpenRouter free routes and rely on JSON_CONTRACT_REMINDER + JSON extractor.
      const isOpenRouterFree =
        providerId === 'openrouter' && (model === 'openrouter/free' || model.endsWith(':free'));

      const sendRequest = async (includeJsonFormat: boolean): Promise<string> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20_000);
        try {
          const payload: Record<string, unknown> = {
            model,
            temperature: 0.25,
            messages: [
              { role: 'system', content: fullSystem },
              { role: 'user', content: boundedPrompt },
            ],
          };
          if (includeJsonFormat) {
            payload.response_format = { type: 'json_object' };
          }
          const res = await fetch(endpointUrl, {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${apiKey}`,
              ...(cfg.extraHeaders || {}),
            },
            body: JSON.stringify(payload),
          });

          if (!res.ok) {
            const errBody = (await res.text().catch(() => '')).slice(0, 220);
            if (providerId === 'openrouter' && /data policy|free model publication|guardrail/i.test(errBody)) {
              throw new Error(
                'OpenRouter Free Policy: Washa "Free model publication" kwenye https://openrouter.ai/settings/privacy ili modeli za bure zifanye kazi.'
              );
            }
            throw new Error(`${providerId}/${model} HTTP ${res.status}: ${errBody}`);
          }

          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string | null } }>;
          };
          const content = String(data?.choices?.[0]?.message?.content || '').trim();
          if (!content) {
            throw new Error(`${providerId}/${model} returned empty content.`);
          }
          return content;
        } finally {
          clearTimeout(timer);
        }
      };

      try {
        let content: string;
        try {
          content = await sendRequest(!isOpenRouterFree);
        } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
          if (!isOpenRouterFree && /HTTP 400/i.test(msg) && /response_format|json_object/i.test(msg)) {
            content = await sendRequest(false);
          } else {
            throw firstErr;
          }
        }

        return {
          text: content,
          provider: providerId,
          modelUsed: `${providerId}:${model}`,
        };
      } catch (err) {
        lastError = err;
        // Stop burning extra models on the same provider if account balance/key/policy blocks all models
        const errText = err instanceof Error ? err.message : String(err);
        if (/HTTP (401|402)\b|insufficient balance|OpenRouter Free Policy/i.test(errText)) {
          break;
        }
      }
    }
  }

  throw lastError;
}
