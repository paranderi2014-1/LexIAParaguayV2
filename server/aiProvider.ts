import { GoogleGenAI } from '@google/genai';
import { DEFAULT_AI_MAX_CONCURRENCY, DEFAULT_AI_TIMEOUT_MS } from './envConfig';
import { db } from './db';

export type ProviderId = 'gemini' | 'none';

export interface WebSourceCitation {
  url: string;
  title?: string;
}

export interface ProviderHealthStatus {
  status: 'ok' | 'disabled';
  provider: ProviderId;
  configuredModel: string;
  researchModel: string;
  embedModel: string;
  availableModels: string[];
  missingModels: string[];
  googleSearchGrounding: boolean;
  detail: string;
}

export interface ChatTurnMessage {
  role: 'user' | 'ai' | 'assistant' | 'system';
  text: string;
}

export interface GenerateTextParams {
  mode?: 'Fast' | 'Pro' | 'Research' | 'AnalisisDocumental' | 'RedactorForense';
  systemInstruction: string;
  messages?: ChatTurnMessage[];
  prompt?: string;
  useGoogleSearch?: boolean;
  signal?: AbortSignal;
  tenantId?: string | null;
  endpoint?: string;
}

export interface GenerateJsonParams extends GenerateTextParams {
  schema?: Record<string, unknown>;
}

export interface AnalyzeDocumentMultimodalParams {
  mimeType: string;
  buffer: Buffer;
  fileName: string;
  systemInstruction: string;
  tenantId?: string | null;
  endpoint?: string;
}

export class AIProviderUnavailableError extends Error {
  readonly code: string;
  readonly provider: ProviderId;
  readonly statusCode: number;

  constructor(
    message: string,
    code = 'AI_PROVIDER_UNAVAILABLE',
    provider: ProviderId = 'gemini',
    statusCode = 503
  ) {
    super(message);
    this.name = 'AIProviderUnavailableError';
    this.code = code;
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

class BoundedSemaphore {
  private active = 0;
  private queue: Array<() => void> = [];

  constructor(private readonly maxConcurrency: number) {}

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrency) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active += 1;
    try {
      return await fn();
    } finally {
      this.active -= 1;
      const next = this.queue.shift();
      if (next) next();
    }
  }

  getQueueDepth(): number {
    return this.queue.length;
  }
}

const aiSemaphore = new BoundedSemaphore(DEFAULT_AI_MAX_CONCURRENCY);

export function getAiQueueDepth(): number {
  return aiSemaphore.getQueueDepth();
}

export interface AIProvider {
  readonly id: ProviderId;
  checkHealth(): Promise<ProviderHealthStatus>;
  generateText(
    params: GenerateTextParams
  ): Promise<{
    text: string;
    modelUsed: string;
    provider: ProviderId;
    webSources: WebSourceCitation[];
    searchGrounded: boolean;
  }>;
  generateJson<T>(
    params: GenerateJsonParams
  ): Promise<{ data: T; modelUsed: string; provider: ProviderId }>;
  streamChat(
    params: GenerateTextParams
  ): AsyncGenerator<{
    delta: string;
    modelUsed: string;
    provider: ProviderId;
    webSources?: WebSourceCitation[];
    searchGrounded?: boolean;
  }>;
  analyzeDocumentMultimodal<T>(
    params: AnalyzeDocumentMultimodalParams & { schema: Record<string, unknown> }
  ): Promise<{ data: T; modelUsed: string; provider: ProviderId }>;
  embed(text: string): Promise<number[] | null>;
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) return trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractWebCitationsFromSteps(steps: any[] | undefined): WebSourceCitation[] {
  const byUrl = new Map<string, WebSourceCitation>();
  for (const step of steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string' && ann.url.startsWith('http')) {
              if (!byUrl.has(ann.url)) {
                byUrl.set(ann.url, {
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values());
}

function buildInteractionsInput(params: GenerateTextParams) {
  if (params.messages && params.messages.length > 0) {
    if (params.messages.length === 1) {
      return params.messages[0].text.slice(0, 22000);
    }
    return params.messages.map((m) => ({
      type: m.role === 'ai' || m.role === 'assistant' ? 'model_output' : 'user_input',
      content: [{ type: 'text', text: m.text.slice(0, 12000) }],
    }));
  }
  return (params.prompt || '').slice(0, 22000);
}

// ============================================================================
// PROVEEDOR OFICIAL ÚNICO: GEMINI (@google/genai Interactions API)
// ============================================================================
const MODEL_FAST = 'gemini-helium';
const MODEL_PRO = 'gemini-helium';
const MODEL_RESEARCH = 'gemini-4-hydrogen';
const MODEL_EMBED = 'gemini-embedding-2';

export class GeminiProvider implements AIProvider {
  readonly id: ProviderId = 'gemini';
  private client: GoogleGenAI | null = null;
  private cachedKey: string | null = null;

  private getClient(): GoogleGenAI | null {
    const key = process.env.GEMINI_API_KEY?.trim();
    if (!key) return null;
    if (!this.client || this.cachedKey !== key) {
      this.cachedKey = key;
      this.client = new GoogleGenAI({
        apiKey: key,
        httpOptions: {
          headers: { 'User-Agent': 'aistudio-build' },
          timeout: DEFAULT_AI_TIMEOUT_MS,
        },
      });
    }
    return this.client;
  }

  private pickModel(mode?: GenerateTextParams['mode']): {
    model: string;
    thinkingLevel: 'low' | 'medium' | 'high';
  } {
    if (mode === 'Research') {
      return { model: MODEL_RESEARCH, thinkingLevel: 'high' };
    }
    if (mode === 'Pro' || mode === 'RedactorForense') {
      return { model: MODEL_PRO, thinkingLevel: 'medium' };
    }
    return { model: MODEL_FAST, thinkingLevel: 'low' };
  }

  async checkHealth(): Promise<ProviderHealthStatus> {
    const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim());
    if (!hasKey) {
      return {
        status: 'disabled',
        provider: 'gemini',
        configuredModel: MODEL_FAST,
        researchModel: MODEL_RESEARCH,
        embedModel: MODEL_EMBED,
        availableModels: [],
        missingModels: ['GEMINI_API_KEY'],
        googleSearchGrounding: true,
        detail: 'GEMINI_API_KEY pendiente de inyección automática en el servidor.',
      };
    }
    return {
      status: 'ok',
      provider: 'gemini',
      configuredModel: MODEL_FAST,
      researchModel: MODEL_RESEARCH,
      embedModel: MODEL_EMBED,
      availableModels: [MODEL_FAST, MODEL_RESEARCH, MODEL_EMBED],
      missingModels: [],
      googleSearchGrounding: true,
      detail: `Gemini Interactions API activo (${MODEL_FAST} / ${MODEL_RESEARCH}) con Google Search grounding.`,
    };
  }

  private formatGeminiError(err: unknown): AIProviderUnavailableError {
    if (err instanceof AIProviderUnavailableError) return err;
    const msg = err instanceof Error ? err.message : String(err || '');
    if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(msg)) {
      return new AIProviderUnavailableError(
        'La clave GEMINI_API_KEY no es válida o no tiene permisos. Verifica la configuración en Settings > Secrets.',
        'MISSING_API_KEY',
        'gemini',
        503
      );
    }
    if (/RESOURCE_EXHAUSTED|429/i.test(msg)) {
      return new AIProviderUnavailableError(
        'Se alcanzó el límite temporal de cuota de Gemini API. Reintenta en unos segundos.',
        'RATE_LIMITED',
        'gemini',
        429
      );
    }
    return new AIProviderUnavailableError(
      `No se pudo completar la consulta en Gemini API: ${msg.slice(0, 180)}`,
      'AI_PROVIDER_ERROR',
      'gemini',
      502
    );
  }

  async generateText(params: GenerateTextParams) {
    const ai = this.getClient();
    if (!ai) {
      throw new AIProviderUnavailableError(
        'Gemini API no está disponible porque falta GEMINI_API_KEY en el servidor.',
        'MISSING_API_KEY',
        'gemini',
        503
      );
    }
    const { model, thinkingLevel } = this.pickModel(params.mode);
    const input = buildInteractionsInput(params);
    const wantSearch = params.useGoogleSearch !== false;
    const t0 = Date.now();

    return aiSemaphore.run(async () => {
      try {
        // Intenta primero con Google Search grounding; si falla/no está disponible, hace fallback limpio a respuesta directa.
        let interaction;
        let searchGrounded = false;
        if (wantSearch) {
          try {
            interaction = await ai.interactions.create({
              model,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              input: input as any,
              system_instruction: params.systemInstruction,
              tools: [{ type: 'google_search' }],
              generation_config: { thinking_level: thinkingLevel },
              store: false,
            });
            searchGrounded = true;
          } catch {
            interaction = await ai.interactions.create({
              model,
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              input: input as any,
              system_instruction: params.systemInstruction,
              generation_config: { thinking_level: thinkingLevel },
              store: false,
            });
            searchGrounded = false;
          }
        } else {
          interaction = await ai.interactions.create({
            model,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            input: input as any,
            system_instruction: params.systemInstruction,
            generation_config: { thinking_level: thinkingLevel },
            store: false,
          });
        }

        const text = (interaction.output_text || '').trim();
        const webSources = searchGrounded ? extractWebCitationsFromSteps(interaction.steps) : [];

        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model,
            endpoint: params.endpoint || 'generateText',
            durationMs: Date.now() - t0,
            status: 'ok',
          })
          .catch(() => {});

        return { text, modelUsed: model, provider: 'gemini' as const, webSources, searchGrounded };
      } catch (err) {
        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model,
            endpoint: params.endpoint || 'generateText',
            durationMs: Date.now() - t0,
            status: 'error',
            errorCode: 'GEMINI_ERROR',
          })
          .catch(() => {});
        throw this.formatGeminiError(err);
      }
    });
  }

  async generateJson<T>(params: GenerateJsonParams) {
    const ai = this.getClient();
    if (!ai) {
      throw new AIProviderUnavailableError(
        'Gemini API no está disponible porque falta GEMINI_API_KEY en el servidor.',
        'MISSING_API_KEY',
        'gemini',
        503
      );
    }
    const { model } = this.pickModel(params.mode);
    const input = buildInteractionsInput(params);
    const t0 = Date.now();

    return aiSemaphore.run(async () => {
      try {
        const interaction = await ai.interactions.create({
          model,
          store: false,
          system_instruction: params.systemInstruction,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          input: input as any,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            ...(params.schema ? { schema: params.schema } : {}),
          },
        });
        const raw = extractJsonObject(interaction.output_text || '{}');
        const data = JSON.parse(raw) as T;

        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model,
            endpoint: params.endpoint || 'generateJson',
            durationMs: Date.now() - t0,
            status: 'ok',
          })
          .catch(() => {});

        return { data, modelUsed: model, provider: 'gemini' as const };
      } catch (err) {
        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model,
            endpoint: params.endpoint || 'generateJson',
            durationMs: Date.now() - t0,
            status: 'error',
            errorCode: 'GEMINI_JSON_ERROR',
          })
          .catch(() => {});
        throw this.formatGeminiError(err);
      }
    });
  }

  async *streamChat(params: GenerateTextParams) {
    const ai = this.getClient();
    if (!ai) {
      throw new AIProviderUnavailableError(
        'Gemini API no está disponible porque falta GEMINI_API_KEY en el servidor.',
        'MISSING_API_KEY',
        'gemini',
        503
      );
    }
    const { model, thinkingLevel } = this.pickModel(params.mode);
    const input = buildInteractionsInput(params);
    const wantSearch = params.useGoogleSearch !== false;
    const t0 = Date.now();

    const openStream = async (withSearch: boolean) =>
      ai.interactions.create({
        model,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        input: input as any,
        system_instruction: params.systemInstruction,
        generation_config: { thinking_level: thinkingLevel },
        ...(withSearch ? { tools: [{ type: 'google_search' }] } : {}),
        stream: true,
        store: false,
      });

    let stream;
    let searchGrounded = false;
    try {
      if (wantSearch) {
        try {
          stream = await openStream(true);
          searchGrounded = true;
        } catch {
          stream = await openStream(false);
          searchGrounded = false;
        }
      } else {
        stream = await openStream(false);
      }

      const collectedUrls = new Map<string, WebSourceCitation>();
      let yieldedAny = false;

      const consume = async function* (
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        activeStream: AsyncIterable<any>,
        isGrounded: boolean
      ) {
        for await (const event of activeStream) {
          if (params.signal?.aborted) break;
          if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event.delta.text) {
            yieldedAny = true;
            yield {
              delta: event.delta.text as string,
              modelUsed: model,
              provider: 'gemini' as const,
            };
          } else if (
            isGrounded &&
            (event?.event_type === 'interaction.completed' || event?.event_type === 'step.stop')
          ) {
            const steps = event?.interaction?.steps || (event?.step ? [event.step] : []);
            for (const src of extractWebCitationsFromSteps(steps)) {
              if (!collectedUrls.has(src.url)) collectedUrls.set(src.url, src);
            }
          }
        }
      };

      try {
        for await (const chunk of consume(stream, searchGrounded)) {
          yield chunk;
        }
      } catch (streamErr) {
        // Fallback limpio si falla el streaming con Google Search antes de emitir texto
        if (searchGrounded && !yieldedAny && !params.signal?.aborted) {
          searchGrounded = false;
          const fallbackStream = await openStream(false);
          for await (const chunk of consume(fallbackStream, false)) {
            yield chunk;
          }
        } else {
          throw streamErr;
        }
      }

      const webSources = searchGrounded ? Array.from(collectedUrls.values()) : [];
      if (webSources.length > 0 || searchGrounded) {
        yield {
          delta: '',
          modelUsed: model,
          provider: 'gemini' as const,
          webSources,
          searchGrounded,
        };
      }

      await db
        .recordAiExecution({
          tenantId: params.tenantId ?? null,
          provider: 'gemini',
          model,
          endpoint: params.endpoint || 'streamChat',
          durationMs: Date.now() - t0,
          status: 'ok',
        })
        .catch(() => {});
    } catch (err) {
      await db
        .recordAiExecution({
          tenantId: params.tenantId ?? null,
          provider: 'gemini',
          model,
          endpoint: params.endpoint || 'streamChat',
          durationMs: Date.now() - t0,
          status: 'error',
          errorCode: 'GEMINI_STREAM_ERROR',
        })
        .catch(() => {});
      throw this.formatGeminiError(err);
    }
  }

  async analyzeDocumentMultimodal<T>(
    params: AnalyzeDocumentMultimodalParams & { schema: Record<string, unknown> }
  ) {
    const ai = this.getClient();
    if (!ai) {
      throw new AIProviderUnavailableError(
        'Gemini API no está disponible porque falta GEMINI_API_KEY en el servidor.',
        'MISSING_API_KEY',
        'gemini',
        503
      );
    }
    const base64Data = params.buffer.toString('base64');
    const isImage = params.mimeType.startsWith('image/');
    const block = isImage
      ? { type: 'image', mime_type: params.mimeType, data: base64Data }
      : { type: 'document', mime_type: params.mimeType, data: base64Data };

    const t0 = Date.now();
    return aiSemaphore.run(async () => {
      try {
        const interaction = await ai.interactions.create({
          model: MODEL_FAST,
          store: false,
          system_instruction: params.systemInstruction,
          input: [
            block,
            {
              type: 'text',
              text: `Extrae fielmente TODO el texto legible del archivo "${params.fileName}" respetando el orden de páginas ([Página 1], [Página 2]...) y devuelve además clasificación jurídica paraguaya, entidades detectadas y resumen ejecutivo.`,
            },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          ] as any,
          generation_config: { thinking_level: 'low' },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: params.schema,
          },
        });
        const raw = extractJsonObject(interaction.output_text || '{}');
        const data = JSON.parse(raw) as T;

        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model: MODEL_FAST,
            endpoint: params.endpoint || 'analyzeDocumentMultimodal',
            durationMs: Date.now() - t0,
            status: 'ok',
          })
          .catch(() => {});

        return { data, modelUsed: MODEL_FAST, provider: 'gemini' as const };
      } catch (err) {
        await db
          .recordAiExecution({
            tenantId: params.tenantId ?? null,
            provider: 'gemini',
            model: MODEL_FAST,
            endpoint: params.endpoint || 'analyzeDocumentMultimodal',
            durationMs: Date.now() - t0,
            status: 'error',
            errorCode: 'GEMINI_DOC_ERROR',
          })
          .catch(() => {});
        throw this.formatGeminiError(err);
      }
    });
  }

  async embed(text: string): Promise<number[] | null> {
    const ai = this.getClient();
    if (!ai) return null;
    try {
      const embRes = await ai.models.embedContent({
        model: MODEL_EMBED,
        contents: text.slice(0, 2000),
      });
      const vals = embRes.embeddings?.[0]?.values;
      return Array.isArray(vals) && vals.length > 0 ? vals : null;
    } catch {
      return null;
    }
  }
}

const geminiInstance = new GeminiProvider();

export function resolveAIProvider(): AIProvider {
  return geminiInstance;
}

export async function getAllProvidersHealth() {
  const gemini = await geminiInstance.checkHealth();
  return {
    activeProvider: gemini.provider,
    activeStatus: gemini,
    gemini,
    queueDepth: getAiQueueDepth(),
    maxConcurrency: DEFAULT_AI_MAX_CONCURRENCY,
  };
}
