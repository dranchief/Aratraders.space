/**
 * Aratraders Multi-AI Provider & Automatic Failover Engine
 *
 * Allows AI 7 Executive Council to run independently of any single AI vendor.
 * Supports: Groq, Cloudflare Workers AI, OpenRouter, xAI (Grok), DeepSeek, OpenAI, and Google Gemini
 * via server-side process.env keys only.
 * Features:
 *  - Per-provider circuit breaker & cooldown on 429/503/401/402 (#12)
 *  - Token & USD cost telemetry per provider (#13)
 *  - Smart prompt budgeting preserving CEO directive + chat history (#9, #11)
 *  - OpenAI-compatible Vision image fallback when Gemini is unavailable (#4, #5)
 *  - Loose JSON recovery for external LLMs (#14)
 */

import {
  getProviderTelemetrySnapshot,
  isProviderCoolingDown,
  recordProviderFailure,
  recordProviderSuccess,
} from './aiCouncilHardeningCore.ts';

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
  telemetry: ReturnType<typeof getProviderTelemetrySnapshot>;
}

export interface ExternalVisionImage {
  mimeType: string;
  base64: string;
  name?: string;
}

interface ProviderEndpointConfig {
  id: ExternalAiProviderId;
  envKey: string;
  endpointUrl: string;
  models: string[];
  visionModels?: string[];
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
    visionModels: ['meta-llama/llama-4-scout-17b-16e-instruct'],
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
    visionModels: ['@cf/meta/llama-3.2-11b-vision-instruct'],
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
    visionModels: ['google/gemma-3-27b-it:free', 'openrouter/free'],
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
    visionModels: ['grok-2-vision-1212'],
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
    visionModels: ['gpt-4o-mini'],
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
    telemetry: getProviderTelemetrySnapshot(),
  };
}

export function hasAnyExternalOpenAiCompatibleProvider(): boolean {
  const s = getConfiguredAiProvidersStatus();
  return s.groq || s.cloudflare || s.openrouter || s.xai || s.deepseek || s.openai;
}

export function hasAnyConfiguredAiProvider(): boolean {
  return getConfiguredAiProvidersStatus().configuredProviders.length > 0;
}

function getOrderedExternalProviders(requireVision = false): ExternalAiProviderId[] {
  const baseOrder: ExternalAiProviderId[] = ['groq', 'cloudflare', 'openrouter', 'xai', 'deepseek', 'openai'];
  const pref = getPrimaryAiProviderPreference();
  const ordered =
    pref !== 'auto' && pref !== 'gemini'
      ? [pref, ...baseOrder.filter((p) => p !== pref)]
      : baseOrder;

  const configured = ordered.filter((id) => {
    if (!isExternalProviderConfigured(id)) return false;
    if (requireVision && !(PROVIDER_CONFIGS[id].visionModels?.length)) return false;
    return true;
  });

  // Circuit-breaker sorting: healthy providers first; cooling-down providers last as emergency fallback
  const ready = configured.filter((id) => !isProviderCoolingDown(id).coolingDown);
  const cooling = configured.filter((id) => isProviderCoolingDown(id).coolingDown);
  return ready.length > 0 ? [...ready, ...cooling] : configured;
}

/**
 * Smart prompt budgeter (#9, #11): keeps CEO directive (head) AND recent chat history (tail),
 * compressing only the verbose middle telemetry JSON if prompt exceeds maxChars.
 */
export function compactPromptForExternalProvider(userPrompt: string, maxChars = 24_000): string {
  const raw = String(userPrompt || '');
  if (raw.length <= maxChars) return raw;
  const headSize = Math.floor(maxChars * 0.42);
  const tailSize = Math.floor(maxChars * 0.48);
  const omitted = raw.length - headSize - tailSize;
  return `${raw.slice(0, headSize)}\n\n... [COMPACTED ${omitted} CHARS OF MIDDLE TELEMETRY TO PRESERVE CEO DIRECTIVE & CHAT HISTORY] ...\n\n${raw.slice(-tailSize)}`;
}

/**
 * Attempts to clean common minor JSON formatting mistakes emitted by external open-weight LLMs (#14).
 */
export function repairLooseJsonString(raw: string): string {
  let s = String(raw || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence && fence[1]) s = fence[1].trim();
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    s = s.slice(first, last + 1);
  }
  // Normalize curly/smart quotes emitted by some open-weight LLMs
  s = s.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  // Remove trailing commas before } or ]
  s = s.replace(/,\s*([}\]])/g, '$1');
  return s;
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
  images?: ExternalVisionImage[];
  maxTokens?: number;
  maxPromptChars?: number;
}): Promise<{ text: string; provider: ExternalAiProviderId; modelUsed: string }> {
  const hasImages = Array.isArray(params.images) && params.images.length > 0;
  let providers = getOrderedExternalProviders(hasImages);
  if (providers.length === 0 && hasImages) {
    // Fallback to text-only external providers if none have vision models configured
    providers = getOrderedExternalProviders(false);
  }
  if (providers.length === 0) {
    throw new Error(
      'No fallback AI provider configured (set GROQ_API_KEY, CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID, OPENROUTER_API_KEY, XAI_API_KEY, DEEPSEEK_API_KEY, or OPENAI_API_KEY in .env).'
    );
  }

  let lastError: unknown = new Error('All fallback AI providers failed.');
  const fullSystem = `${params.systemInstruction}\n${JSON_CONTRACT_REMINDER}`;
  const promptBudget = Math.max(4_000, Math.min(24_000, params.maxPromptChars ?? 16_000));
  const maxOutTokens = Math.max(400, Math.min(3_200, params.maxTokens ?? 1_200));
  const boundedPrompt = compactPromptForExternalProvider(params.userPrompt, promptBudget);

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

    const runtimeOverrideModel =
      providerId === 'cloudflare'
        ? String(process.env.CLOUDFLARE_MODEL || '').trim()
        : providerId === 'groq'
        ? String(process.env.GROQ_MODEL || '').trim()
        : providerId === 'openrouter'
        ? String(process.env.OPENROUTER_MODEL || '').trim()
        : '';

    const canSendVision = hasImages && Boolean(cfg.visionModels?.length);
    const candidateModels = canSendVision
      ? [...(cfg.visionModels || []), runtimeOverrideModel, ...cfg.models]
      : [runtimeOverrideModel, ...cfg.models];
    const uniqueModels = Array.from(new Set(candidateModels.filter(Boolean)));

    for (const model of uniqueModels) {
      const isOpenRouterFree =
        providerId === 'openrouter' && (model === 'openrouter/free' || model.endsWith(':free'));
      const useVisionPayload = canSendVision && Boolean(cfg.visionModels?.includes(model));

      const sendRequest = async (includeJsonFormat: boolean): Promise<string> => {
        const startedAt = Date.now();
        const controller = new AbortController();
        // 35s timeout allows large 70B models to complete structured JSON safely (#11)
        const timer = setTimeout(() => controller.abort(), 35_000);
        try {
          const userMessageContent: unknown = useVisionPayload
            ? [
                { type: 'text', text: boundedPrompt },
                ...(params.images || []).slice(0, 3).map((img) => ({
                  type: 'image_url',
                  image_url: {
                    url: `data:${img.mimeType || 'image/png'};base64,${img.base64}`,
                  },
                })),
              ]
            : boundedPrompt;

          const payload: Record<string, unknown> = {
            model,
            temperature: 0.25,
            max_tokens: maxOutTokens,
            messages: [
              { role: 'system', content: fullSystem },
              { role: 'user', content: userMessageContent },
            ],
          };
          if (includeJsonFormat && !useVisionPayload) {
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
              recordProviderFailure({
                provider: providerId,
                errorMessage: 'OpenRouter Free Policy disabled',
                statusCode: res.status,
              });
              throw new Error(
                'OpenRouter Free Policy: Washa "Free model publication" kwenye https://openrouter.ai/settings/privacy ili modeli za bure zifanye kazi.'
              );
            }
            recordProviderFailure({
              provider: providerId,
              errorMessage: `${model} HTTP ${res.status}: ${errBody}`,
              statusCode: res.status,
            });
            throw new Error(`${providerId}/${model} HTTP ${res.status}: ${errBody}`);
          }

          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: unknown } }>;
            result?: { response?: unknown };
          };
          const rawChoice = data?.choices?.[0]?.message?.content ?? data?.result?.response;
          let content = '';
          if (typeof rawChoice === 'string') {
            content = rawChoice.trim();
          } else if (rawChoice && typeof rawChoice === 'object') {
            content = JSON.stringify(rawChoice).trim();
          }
          if (!content) {
            recordProviderFailure({ provider: providerId, errorMessage: `${model} returned empty content` });
            throw new Error(`${providerId}/${model} returned empty content.`);
          }

          recordProviderSuccess({
            provider: providerId,
            inputChars: fullSystem.length + boundedPrompt.length,
            outputChars: content.length,
            latencyMs: Date.now() - startedAt,
          });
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
          if (!isOpenRouterFree && /HTTP 400/i.test(msg) && /response_format|json_object|schema/i.test(msg)) {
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
        const errText = err instanceof Error ? err.message : String(err);
        // Immediately skip remaining models on the SAME provider on auth/billing/rate-limit/overload errors to avoid burning quota
        if (
          /HTTP (401|402|429|503)\b|insufficient balance|rate limit|quota|neurons|overloaded|OpenRouter Free Policy/i.test(
            errText
          )
        ) {
          break;
        }
      }
    }
  }

  throw lastError;
}
