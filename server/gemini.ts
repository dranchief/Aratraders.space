import { GoogleGenAI } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('ARATRADERS AI is unavailable because GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface VideoAiAssistResult {
  suggestedCaption: string;
  hashtags: string[];
  category: string;
  autoSubtitles: string;
}

export async function generateVideoMetadataAI(params: {
  topic: string;
  existingCaption?: string;
  posterBase64?: string | null;
  posterMime?: string | null;
}): Promise<VideoAiAssistResult> {
  const ai = getAiClient();

  const promptText = [
    'You are ARATRADERS AI Studio Assistant for short vertical social videos.',
    'Generate an engaging, concise video caption (max 220 chars), 5 relevant lowercase hashtags (without #), the best single category from [General, Music, Comedy, Sports, Education, Tech, Food, Travel, Gaming, Fashion], and clean short timed-style subtitle lines describing the clip.',
    `Creator topic/notes: ${params.topic.slice(0, 300)}`,
    params.existingCaption ? `Draft caption: ${params.existingCaption.slice(0, 300)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const input =
    params.posterBase64 && params.posterMime
      ? [
          {
            type: 'image' as const,
            mime_type: params.posterMime as 'image/jpeg' | 'image/png' | 'image/webp',
            data: params.posterBase64,
          },
          { type: 'text' as const, text: promptText },
        ]
      : promptText;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          suggestedCaption: { type: 'string' },
          hashtags: { type: 'array', items: { type: 'string' } },
          category: { type: 'string' },
          autoSubtitles: { type: 'string' },
        },
        required: ['suggestedCaption', 'hashtags', 'category', 'autoSubtitles'],
      },
    },
  });

  const raw = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(raw) as Partial<VideoAiAssistResult>;
  return {
    suggestedCaption: String(parsed.suggestedCaption || '').slice(0, 400),
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags
          .map((t) => String(t).replace(/^#+/, '').toLowerCase().replace(/[^a-z0-9_]/g, ''))
          .filter(Boolean)
          .slice(0, 8)
      : [],
    category: String(parsed.category || 'General').slice(0, 32),
    autoSubtitles: String(parsed.autoSubtitles || '').slice(0, 1000),
  };
}

export interface ContentModerationAIResult {
  safe: boolean;
  riskScore: number;
  spamDetected: boolean;
  harmfulDetected: boolean;
  flags: string[];
  summary: string;
}

export async function moderateContentAI(params: {
  text: string;
  contentType: 'video' | 'comment' | 'message' | 'profile' | 'report';
}): Promise<ContentModerationAIResult> {
  const ai = getAiClient();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are ARATRADERS Trust & Safety AI Moderator. Evaluate social media content for hate speech, violence, scams, spam, harassment, self-harm, or illegal content. Return calibrated JSON.',
    input: `Content type: ${params.contentType}\nContent:\n${params.text.slice(0, 1500)}`,
    store: false,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          safe: { type: 'boolean' },
          riskScore: { type: 'integer' },
          spamDetected: { type: 'boolean' },
          harmfulDetected: { type: 'boolean' },
          flags: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
        required: ['safe', 'riskScore', 'spamDetected', 'harmfulDetected', 'flags', 'summary'],
      },
    },
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as Partial<ContentModerationAIResult>;
  return {
    safe: Boolean(parsed.safe),
    riskScore: Math.max(0, Math.min(100, Number(parsed.riskScore || 0))),
    spamDetected: Boolean(parsed.spamDetected),
    harmfulDetected: Boolean(parsed.harmfulDetected),
    flags: Array.isArray(parsed.flags) ? parsed.flags.map((f) => String(f)).slice(0, 8) : [],
    summary: String(parsed.summary || 'Moderation analysis complete.').slice(0, 300),
  };
}

export async function rankRecommendationsAI(params: {
  viewerContext: string;
  candidates: Array<{ id: string; caption: string; category: string; hashtags: string[] }>;
}): Promise<string[]> {
  if (params.candidates.length <= 1) return params.candidates.map((c) => c.id);
  const ai = getAiClient();
  const compact = params.candidates.slice(0, 25).map((c) => ({
    id: c.id,
    cat: c.category,
    tags: c.hashtags.slice(0, 4),
    cap: c.caption.slice(0, 90),
  }));

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are ARATRADERS For You Recommendation Engine. Rank the given video IDs from most relevant to least relevant based on viewer interests. Return ONLY valid IDs from the provided list.',
    input: `Viewer interests: ${params.viewerContext.slice(0, 400)}\nVideos: ${JSON.stringify(compact)}`,
    store: false,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          rankedIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['rankedIds'],
      },
    },
  });

  const parsed = JSON.parse(interaction.output_text?.trim() || '{}') as { rankedIds?: string[] };
  const validSet = new Set(params.candidates.map((c) => c.id));
  const ranked = (parsed.rankedIds || []).filter((id) => validSet.has(id));
  for (const c of params.candidates) {
    if (!ranked.includes(c.id)) ranked.push(c.id);
  }
  return ranked;
}
