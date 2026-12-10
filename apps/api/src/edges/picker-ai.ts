import type { PickerAnswers } from '@lummi/contracts';

/**
 * The edge of «Подобрать аромат» (ADR 0066): the AI only WRITES one or two sentences «почему вам
 * подходит» for fragrances the server already picked. It receives the survey answers, the free
 * text and the candidates, never a name, phone, address, id or order data of the customer.
 */
export interface PickerAiCandidate {
  /** The fragrance's own id: the key of its text in the answer. */
  id: number;
  brand: string;
  name: string;
  family: string | null;
  /** Note names in the customer's language. */
  notes: string[];
  /** Season in words, in the customer's language. */
  season: string;
}

export interface PickerAiInput {
  lang: 'ru' | 'uz';
  answers: PickerAnswers;
  /** The free question or the refinement text, with phone-like and handle-like parts removed. */
  freeText: string | null;
  candidates: PickerAiCandidate[];
}

export interface PickerAi {
  /** The key is set; false means the service never asks. */
  readonly configured: boolean;
  /**
   * The provider's parsed JSON, unchecked (`sanitizeWhy` validates it), or a throw. The service
   * turns any throw or timeout into «no text», never an error to the customer.
   */
  write(input: PickerAiInput, timeoutMs: number): Promise<unknown>;
}

export class UnconfiguredPickerAi implements PickerAi {
  readonly configured = false;
  write(): Promise<unknown> {
    return Promise.reject(new Error('PickerAi is not configured'));
  }
}

/** Phone numbers, e-mails and @handles the customer may type into the free text never leave. */
export function redactFreeText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '')
    .replace(/@\w+/g, '')
    .replace(/\+?\d[\d\s().-]{4,}\d/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const LANG_NAME = { ru: 'Russian', uz: 'Uzbek (Latin script)' } as const;

const TASTE_WORDS: Record<string, string> = {
  fresh: 'fresh',
  floral: 'floral',
  woody: 'woody',
  sweet: 'sweet',
  spicy: 'spicy',
  musky: 'musky',
};

/** The prompt, built from the input alone (so a test can check nothing else is in it). */
export function buildPickerPrompt(input: PickerAiInput): { system: string; user: string } {
  const you = input.lang === 'ru' ? '«вы»' : '«siz»';
  const motive = input.lang === 'ru' ? '«по мотивам»' : '«asosida»';
  const system = [
    'You write short product copy for LUMMI, a perfume brand in Uzbekistan.',
    `Write in ${LANG_NAME[input.lang]}. Address the reader as ${you}. Warm, modern, confident tone.`,
    'For EACH candidate write one or two sentences: why this fragrance suits the reader, based on the survey answers and its notes. Talk about moments and feelings, not chemistry.',
    `When you name the original, say ${motive} (the fragrance is inspired by, never the original itself).`,
    'Forbidden words and ideas: copy, replica, original perfume, oil perfume, oil-based, fragrance numbers, concentration percentages, any digits.',
    'Use only the candidates given. Never invent a fragrance, price, stock or promise. At most one emoji in total, usually none.',
    'Answer with JSON only: {"why": {"<candidate id>": "<text>"}} with every candidate id as a key.',
  ].join('\n');
  const a = input.answers;
  const lines = [
    `Survey: audience=${a.audience}; season=${a.season}; tastes=${a.tastes.map((t) => TASTE_WORDS[t] ?? t).join(', ')}; intensity=${a.intensity}; budget=${a.budget}`,
  ];
  if (input.freeText) lines.push(`Reader's own words: ${input.freeText}`);
  lines.push('Candidates:');
  for (const c of input.candidates) {
    lines.push(
      `- id ${c.id}: ${c.name} (${input.lang === 'ru' ? 'по мотивам' : 'asosida'} ${c.brand}); family: ${c.family ?? 'n/a'}; notes: ${c.notes.join(', ')}; season: ${c.season}`,
    );
  }
  return { system, user: lines.join('\n') };
}

export interface GeminiOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

/**
 * Gemini over REST: `POST /v1beta/models/<model>:generateContent`, key in `x-goog-api-key`, a
 * system instruction, one user turn and JSON structured output (`responseMimeType` +
 * `responseJsonSchema`, one required string per candidate id).
 */
export class GeminiPickerAi implements PickerAi {
  readonly configured = true;
  constructor(private readonly opts: GeminiOptions) {}

  buildRequest(input: PickerAiInput) {
    const { system, user } = buildPickerPrompt(input);
    const properties = Object.fromEntries(
      input.candidates.map((c) => [String(c.id), { type: 'string' }]),
    );
    return {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            why: {
              type: 'object',
              properties,
              required: input.candidates.map((c) => String(c.id)),
            },
          },
          required: ['why'],
        },
        temperature: 0.7,
        maxOutputTokens: 1024,
      },
    };
  }

  async write(input: PickerAiInput, timeoutMs: number): Promise<unknown> {
    const base = (this.opts.baseUrl ?? 'https://generativelanguage.googleapis.com').replace(
      /\/$/,
      '',
    );
    const res = await (this.opts.fetch ?? fetch)(
      `${base}/v1beta/models/${encodeURIComponent(this.opts.model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.opts.apiKey },
        body: JSON.stringify(this.buildRequest(input)),
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!res.ok) throw new Error(`Gemini answered ${res.status}`);
    const body = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = body.candidates?.[0]?.content?.parts?.find(
      (p) => typeof p.text === 'string',
    )?.text;
    if (!text) throw new Error('Gemini answered without text');
    return JSON.parse(text);
  }
}

/** Production wiring: Gemini when `GEMINI_API_KEY` is set, otherwise the picker runs without text. */
export function createPickerAi(env: {
  GEMINI_API_KEY?: string | undefined;
  GEMINI_MODEL: string;
  GEMINI_BASE_URL: string;
}): PickerAi {
  return env.GEMINI_API_KEY
    ? new GeminiPickerAi({
        apiKey: env.GEMINI_API_KEY,
        model: env.GEMINI_MODEL,
        baseUrl: env.GEMINI_BASE_URL,
      })
    : new UnconfiguredPickerAi();
}
