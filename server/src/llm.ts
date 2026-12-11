import "./env.js";
import { totalmem } from "node:os";

// Thin client for the language models. Two providers:
// - "ollama": a local Ollama server on the developer's server (this machine,
//   http://localhost:11434). Nothing leaves it.
// - "bfh": BFH's inference service (MLMP, OpenAI-compatible). Requests leave
//   this machine for BFH's servers; not yet cleared for personal data.
// LLM_PROVIDER picks the one for everything a student doesn't choose: plan
// steps, reading uploaded documents, key facts and search (default: ollama).
// In the chat the student picks per question; BFH is offered when
// BFH_API_KEY is set. Every model call in the app goes through this file.

export type Provider = "bfh" | "ollama";
const BFH_KEY = process.env.BFH_API_KEY ?? "";
/** BFH can be used (in the chat, when the student chooses it). */
export const BFH_ENABLED = BFH_KEY.length > 0;
export const PROVIDER: Provider = process.env.LLM_PROVIDER === "bfh" ? "bfh" : "ollama";
const BFH = PROVIDER === "bfh";
if (BFH && !BFH_ENABLED) {
  throw new Error("LLM_PROVIDER=bfh needs BFH_API_KEY in server/.env (see .env.example).");
}
// The proxy works from anywhere, without the BFH VPN.
const BFH_URL = process.env.BFH_URL ?? "https://inference.proxy.ti.bfh.ch/v1";
const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";

// Each provider has its own model names, so each has its own settings.
const OLLAMA_TEXT = process.env.OLLAMA_MODEL ?? "qwen3:8b";
const BFH_TEXT = process.env.BFH_MODEL ?? "qwen3.8-flash-next";
const MODELS: Record<Provider, { text: string; chat: string; extract: string; embed: string; vision: string }> = {
  ollama: {
    text: OLLAMA_TEXT,
    chat: OLLAMA_TEXT,
    // Key facts at ingest. Ingest runs rarely, so a larger, slower model is
    // affordable here (e.g. EXTRACT_MODEL=qwen3:14b).
    extract: process.env.EXTRACT_MODEL ?? OLLAMA_TEXT,
    // bge-m3 is multilingual: English questions match the German Bern pages and forms.
    embed: process.env.EMBED_MODEL ?? "bge-m3",
    vision: process.env.VISION_MODEL ?? "qwen3-vl:8b",
  },
  bfh: {
    // Short text written from given sources: the fast qwen3.8-flash-next does it well.
    text: BFH_TEXT,
    // The chat answers open questions and decides which tools to use: there
    // the stronger qwen3.8-27b is worth its slower answers (about 20 tokens a second).
    chat: process.env.BFH_CHAT_MODEL ?? "qwen3.8-27b",
    extract: process.env.BFH_EXTRACT_MODEL ?? BFH_TEXT,
    embed: process.env.BFH_EMBED_MODEL ?? "qwen3-embedding",
    vision: process.env.BFH_VISION_MODEL ?? BFH_TEXT,
  },
};

// The models for the work LLM_PROVIDER does.
export const LLM_MODEL = MODELS[PROVIDER].text;
export const EXTRACT_MODEL = MODELS[PROVIDER].extract;
// Changing it needs a re-ingest; chunks from another model are ignored until then.
export const EMBED_MODEL = MODELS[PROVIDER].embed;
// Vision model that reads photos and screenshots of documents the student uploads.
export const VISION_MODEL = MODELS[PROVIDER].vision;

/** The chat model of each provider (the student picks the provider in the chat). */
export function chatModel(provider: Provider): string {
  return MODELS[provider].chat;
}

// How long Ollama keeps a model in memory after a request. Loading one takes
// seconds, so keep both models warm between students.
const KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE ?? "30m";

/** For error messages shown to students when the model can't be reached. */
export function aiUnreachable(provider: Provider = PROVIDER): string {
  return provider === "bfh"
    ? "BFH's AI service isn't reachable right now. Please try again in a moment."
    : "The AI model on the developer's server isn't reachable. Start Ollama.";
}

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Base64-encoded images (PNG/JPEG), for a vision model. */
  images?: string[];
  /** On an assistant message: the tools the model asked to run. */
  tool_calls?: ToolCall[];
  /** On a tool message: which tool this result came from. */
  tool_name?: string;
  /** On a tool message: the id of the call it answers (BFH needs it). */
  tool_call_id?: string;
};

/** A tool the model asks the server to run (it never runs anything itself). */
export type ToolCall = { id?: string; function: { name: string; arguments: Record<string, unknown> } };

/** A tool as described to the model: a name, when to use it, and its arguments. */
export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

// --- Students first -------------------------------------------------------------
// The model answers few requests at once (Ollama one, BFH two per key), so a
// student's plan or question would otherwise queue behind background work
// (pre-writing plan steps, re-extracting key facts) that can take a minute per
// call. Requests a student is waiting for are counted here; background work
// checks in between its calls.
let studentsWaiting = 0;
// When a student last used the app (start-up counts: someone just started it).
let lastStudentAt = Date.now();

/** Run work a student is waiting for: background model calls pause meanwhile. */
export async function forStudent<T>(work: () => Promise<T>): Promise<T> {
  studentsWaiting++;
  lastStudentAt = Date.now();
  try {
    return await work();
  } finally {
    studentsWaiting--;
    lastStudentAt = Date.now();
  }
}

/** Someone opened the app (or used it without a model call). */
export function noteStudentActivity(): void {
  lastStudentAt = Date.now();
}

/** How long nobody has used the app, in milliseconds. */
export function idleFor(): number {
  return studentsWaiting > 0 ? 0 : Date.now() - lastStudentAt;
}

/** Background work calls this before each model call: it returns once no student is waiting. */
export async function afterStudents(): Promise<void> {
  while (studentsWaiting > 0) await new Promise((resolve) => setTimeout(resolve, 500));
}

let bfhAvailable: { ok: boolean; at: number } | null = null;

/** Is the model server reachable? */
export async function llmAvailable(provider: Provider = PROVIDER): Promise<boolean> {
  if (provider === "bfh") {
    // BFH counts every request against the key's limit (60 a minute), and this
    // is asked before most model calls: remember the answer for a while.
    if (bfhAvailable && Date.now() - bfhAvailable.at < (bfhAvailable.ok ? 60_000 : 10_000)) {
      return bfhAvailable.ok;
    }
    let ok = false;
    try {
      ok = (await fetch(`${BFH_URL}/models`, { headers: bfhHeaders(), signal: AbortSignal.timeout(5000) })).ok;
    } catch {
      ok = false;
    }
    bfhAvailable = { ok, at: Date.now() };
    return ok;
  }
  try {
    // A hung Ollama mustn't hang whoever is asking.
    const res = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Reasoning models (Qwen3, Apertus) emit <think>...</think> — hide it from users. */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

// Context window for the local model. Ollama's default is small and silently
// truncates long prompts, so we set it explicitly (fits comfortably in 16 GB).
const NUM_CTX = Number(process.env.OLLAMA_NUM_CTX ?? 12288);
// The hidden reasoning pass is slow (on a laptop especially); off unless enabled.
const THINK: Record<Provider, boolean> = {
  ollama: process.env.OLLAMA_THINK === "true",
  bfh: process.env.BFH_THINK === "true",
};

type ChatOptions = {
    temperature?: number;
    format?: Record<string, unknown>;
    think?: boolean;
    model?: string;
    /** Override how long the model stays loaded (e.g. "1m" for the rarely used vision model). Ollama only. */
    keepAlive?: string;
    /** Most tokens to generate: guards against a model stuck repeating itself. */
    maxTokens?: number;
    /** Above 1 discourages repeating the same text (Ollama's repeat_penalty). */
    repeatPenalty?: number;
    /** Tools the model may ask for (see tools.ts). Only chatTurn reports the requests. */
    tools?: ToolSpec[];
    /** Aborting it stops the model mid-answer (the server stops when the request is dropped). */
    signal?: AbortSignal;
    /** Who answers (default: LLM_PROVIDER). `model` must then be one of its models. */
    provider?: Provider;
};

/** Send a chat completion to the model and return the text reply. */
export async function chat(messages: ChatMessage[], opts: ChatOptions = {}): Promise<string> {
  return (await chatTurn(messages, opts)).content;
}

/**
 * One turn of the model: its text, plus any tools it asked to run. The caller
 * runs them and sends the results back in a further turn.
 */
export async function chatTurn(
  messages: ChatMessage[],
  opts: ChatOptions = {},
): Promise<{ content: string; toolCalls: ToolCall[] }> {
  return (opts.provider ?? PROVIDER) === "bfh" ? bfhChatTurn(messages, opts) : ollamaChatTurn(messages, opts);
}

async function ollamaChatTurn(
  messages: ChatMessage[],
  opts: ChatOptions,
): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.model ?? MODELS.ollama.text,
      messages,
      // Streamed, so the response starts at once: Node's fetch gives up after
      // 5 minutes without one, which long reasoning passes exceeded.
      stream: true,
      think: opts.think ?? THINK.ollama,
      keep_alive: opts.keepAlive ?? KEEP_ALIVE,
      // A JSON schema here forces the reply into exactly that structure.
      ...(opts.format ? { format: opts.format } : {}),
      ...(opts.tools?.length ? { tools: opts.tools } : {}),
      options: {
        temperature: opts.temperature ?? 0.2,
        num_ctx: NUM_CTX,
        ...(opts.maxTokens ? { num_predict: opts.maxTokens } : {}),
        ...(opts.repeatPenalty ? { repeat_penalty: opts.repeatPenalty } : {}),
      },
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Local LLM error ${res.status}: ${detail || "is Ollama running and the model pulled?"}`,
    );
  }

  // Ollama streams one JSON object per line; the reply is the joined content
  // (the reasoning, if any, arrives separately and is left out).
  let reply = "";
  const toolCalls: ToolCall[] = [];
  await eachLine(res, (line) => {
    if (!line.trim()) return;
    const part = JSON.parse(line) as {
      message?: { content?: string; tool_calls?: ToolCall[] };
      error?: string;
    };
    if (part.error) throw new Error(`Local LLM error: ${part.error}`);
    reply += part.message?.content ?? "";
    toolCalls.push(...(part.message?.tool_calls ?? []));
  });
  return { content: reply, toolCalls };
}

/** Call `read` with every line of a streamed response body. */
async function eachLine(res: Response, read: (line: string) => void): Promise<void> {
  let buffered = "";
  const decoder = new TextDecoder();
  for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffered += decoder.decode(bytes, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    lines.forEach(read);
  }
  read(buffered + decoder.decode());
}

// --- BFH inference ----------------------------------------------------------------

function bfhHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${BFH_KEY}`, "Content-Type": "application/json" };
}

// BFH refuses a request that contains a Swiss social security (AHV) number,
// and official letters often carry one. Nothing in the app needs the number,
// so it is replaced before anything is sent. (BFH masks IBANs itself.)
const AHV = /\b756[.\s-]?\d{4}[.\s-]?\d{4}[.\s-]?\d{2}\b/g;
function scrub(text: string): string {
  return text.replace(AHV, "[AHV number]");
}

// A key may have two requests open at a time; more are refused. Requests
// beyond that wait here, in the order they came.
const MAX_AT_ONCE = Math.max(1, Number(process.env.BFH_CONCURRENCY ?? 2));
let running = 0;
const waiting: (() => void)[] = [];

async function inSlot<T>(work: () => Promise<T>): Promise<T> {
  if (running < MAX_AT_ONCE) running++;
  // A finishing request hands its slot straight to the next one waiting.
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => (clearTimeout(timer), reject(signal.reason)), { once: true });
  });
}

/**
 * POST to BFH and hand the response to `read`. Retries when BFH is busy or over
 * the key's limits (429: 60 requests or 200,000 tokens a minute), waiting a
 * little longer each time.
 */
async function bfhPost<T>(
  path: string,
  body: Record<string, unknown>,
  read: (res: Response) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const outcome = await inSlot<{ value: T } | { status: number; detail: string; wait: number }>(async () => {
      try {
        const res = await fetch(`${BFH_URL}${path}`, {
          method: "POST",
          headers: bfhHeaders(),
          body: JSON.stringify(body),
          signal,
        });
        if (res.ok) return { value: await read(res) };
        return {
          status: res.status,
          detail: await res.text().catch(() => ""),
          wait: Number(res.headers.get("retry-after")) * 1000,
        };
      } catch (err) {
        if (signal?.aborted) throw err;
        return { status: 0, detail: (err as Error).message, wait: 0 };
      }
    });
    if ("value" in outcome) return outcome.value;
    const { status, detail, wait } = outcome;
    if (status === 401 || status === 403) {
      bfhAvailable = { ok: false, at: Date.now() };
      throw new Error(`BFH LLM error ${status}: the API key was refused (it expires after 90 days).`);
    }
    const busy = status === 0 || status === 429 || status >= 500;
    if (!busy || attempt >= 4) {
      // BFH explains a refusal in error.message.
      let message = detail;
      try {
        message = (JSON.parse(detail) as { error?: { message?: string } }).error?.message ?? detail;
      } catch {
        // not JSON: keep the text
      }
      throw new Error(`BFH LLM error ${status || "network"}: ${message.slice(0, 300)}`);
    }
    await sleep(wait > 0 ? wait : 2000 * 2 ** attempt, signal);
  }
}

/** The image's type from its first bytes (base64): BFH needs it in the data URL. */
function imageType(base64: string): string {
  if (base64.startsWith("/9j/")) return "image/jpeg";
  if (base64.startsWith("UklGR")) return "image/webp";
  if (base64.startsWith("R0lGOD")) return "image/gif";
  return "image/png";
}

/** A message in the OpenAI format BFH expects. */
function toOpenAI(m: ChatMessage, i: number): Record<string, unknown> {
  const content = scrub(m.content);
  if (m.role === "tool") return { role: "tool", tool_call_id: m.tool_call_id ?? `call_${i}`, content };
  if (m.tool_calls?.length) {
    return {
      role: "assistant",
      content: content || null,
      tool_calls: m.tool_calls.map((call, n) => ({
        id: call.id ?? `call_${i}_${n}`,
        type: "function",
        function: { name: call.function.name, arguments: JSON.stringify(call.function.arguments ?? {}) },
      })),
    };
  }
  if (m.images?.length) {
    return {
      role: m.role,
      content: [
        { type: "text", text: content },
        ...m.images.map((b64) => ({ type: "image_url", image_url: { url: `data:${imageType(b64)};base64,${b64}` } })),
      ],
    };
  }
  return { role: m.role, content };
}

async function bfhChatTurn(
  messages: ChatMessage[],
  opts: ChatOptions,
): Promise<{ content: string; toolCalls: ToolCall[] }> {
  const body = {
    model: opts.model ?? MODELS.bfh.text,
    messages: messages.map(toOpenAI),
    // Streamed, so the response starts at once (see ollamaChatTurn).
    stream: true,
    temperature: opts.temperature ?? 0.2,
    // Without it the models reason before every answer, which is much slower.
    ...((opts.think ?? THINK.bfh) ? {} : { reasoning_effort: "none" }),
    ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
    ...(opts.repeatPenalty ? { repetition_penalty: opts.repeatPenalty } : {}),
    // A JSON schema here forces the reply into exactly that structure.
    ...(opts.format
      ? { response_format: { type: "json_schema", json_schema: { name: "reply", schema: opts.format } } }
      : {}),
    ...(opts.tools?.length ? { tools: opts.tools } : {}),
  };

  return bfhPost(
    "/chat/completions",
    body,
    async (res) => {
      // Server-sent events: "data: {...}" lines, ending with "data: [DONE]".
      // Text and tool calls arrive in pieces; the reasoning, if any, is left out.
      let reply = "";
      const calls: { id?: string; name: string; args: string }[] = [];
      await eachLine(res, (line) => {
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (!data || data === "[DONE]") return;
        const part = JSON.parse(data) as {
          error?: { message?: string };
          choices?: {
            delta?: {
              content?: string | null;
              tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
            };
          }[];
        };
        if (part.error) throw new Error(`BFH LLM error: ${part.error.message ?? "stream failed"}`);
        const delta = part.choices?.[0]?.delta;
        reply += delta?.content ?? "";
        for (const piece of delta?.tool_calls ?? []) {
          const call = (calls[piece.index ?? calls.length] ??= { name: "", args: "" });
          if (piece.id) call.id = piece.id;
          call.name += piece.function?.name ?? "";
          call.args += piece.function?.arguments ?? "";
        }
      });
      const toolCalls = calls.filter(Boolean).map((call) => {
        let args: Record<string, unknown> = {};
        try {
          args = call.args ? (JSON.parse(call.args) as Record<string, unknown>) : {};
        } catch {
          // a malformed call runs with no arguments; the tool reports what's missing
        }
        return { id: call.id, function: { name: call.name, arguments: args } };
      });
      return { content: reply, toolCalls };
    },
    opts.signal,
  );
}

// --- Embeddings --------------------------------------------------------------------

// Some embedding models match noticeably better when told what a text is for.
// nomic-embed-text was trained with task prefixes; Qwen3-Embedding with an
// instruction before each query (documents go in as they are).
// bge-m3 and most other models take plain text.
function withTaskPrefix(text: string, kind: "query" | "document"): string {
  if (EMBED_MODEL.startsWith("nomic-embed")) {
    return `${kind === "query" ? "search_query" : "search_document"}: ${text}`;
  }
  if (EMBED_MODEL.startsWith("qwen3-embedding") && kind === "query") {
    return `Instruct: Given a question, retrieve passages that answer the question\nQuery: ${text}`;
  }
  return text;
}

// BFH limits the tokens in one request: long sources go in several.
const EMBED_BATCH = 32;

/** Embed several texts in ONE request (much faster than one call per text). */
export async function embedMany(texts: string[], kind: "query" | "document"): Promise<number[][]> {
  if (texts.length === 0) return [];
  const input = texts.map((t) => withTaskPrefix(t, kind));
  let vectors: number[][] = [];
  if (BFH) {
    for (let start = 0; start < input.length; start += EMBED_BATCH) {
      const batch = input.slice(start, start + EMBED_BATCH).map(scrub);
      const data = await bfhPost("/embeddings", { model: EMBED_MODEL, input: batch }, async (res) => {
        const json = (await res.json()) as { data?: { index: number; embedding: number[] }[] };
        return (json.data ?? []).sort((a, b) => a.index - b.index).map((d) => d.embedding);
      });
      vectors.push(...data);
    }
  } else {
    const res = await fetch(`${OLLAMA_URL}/api/embed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBED_MODEL, input, keep_alive: KEEP_ALIVE }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `Embedding error ${res.status}: ${detail || `is the "${EMBED_MODEL}" model pulled?`}`,
      );
    }
    vectors = ((await res.json()) as { embeddings?: number[][] }).embeddings ?? [];
  }
  if (vectors.length !== texts.length || vectors.some((v) => !v?.length)) {
    throw new Error("Embedding response had missing vectors.");
  }
  return vectors;
}

/** Embed a piece of text into a vector, using the embedding model. */
export async function embed(text: string, kind: "query" | "document"): Promise<number[]> {
  return (await embedMany([text], kind))[0];
}

/**
 * Load both models into memory ahead of time, so the first plan or chat answer
 * doesn't also pay for loading them. An empty chat request only loads the model.
 * It must use the same num_ctx as chat(): Ollama reloads a model when it changes.
 * BFH keeps its models loaded: there, one embedding only checks the key works.
 */
export async function warmUp(): Promise<void> {
  if (BFH) {
    await embed("warm-up", "query");
    console.log(`Models: BFH inference (${LLM_MODEL}; images ${VISION_MODEL}; embeddings ${EMBED_MODEL}).`);
    return;
  }
  // One after the other: loading both at once, when memory is short, made
  // Ollama evict one model to load the other, and back again.
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: LLM_MODEL,
      messages: [],
      keep_alive: KEEP_ALIVE,
      options: { num_ctx: NUM_CTX },
    }),
  });
  if (!res.ok) throw new Error(`Loading ${LLM_MODEL} failed (${res.status}): ${await res.text()}`);
  await embed("warm-up", "query");
  await checkMemoryUse();
}

let memoryWarned = false;

/**
 * Warn (once) when the loaded models take more than half of this computer's
 * memory. The usual cause is OLLAMA_NUM_PARALLEL above 1: Ollama then reserves
 * memory for that many conversations at once (4 x 12288 tokens of context made
 * qwen3:8b need 11.6 GB on a 16 GB Mac, which pushed everything else into swap
 * and made the laptop unusable).
 */
async function checkMemoryUse(): Promise<void> {
  if (memoryWarned) return;
  try {
    const { models = [] } = (await (await fetch(`${OLLAMA_URL}/api/ps`)).json()) as {
      models?: { name: string; size: number }[];
    };
    const used = models.reduce((sum, m) => sum + m.size, 0);
    if (used <= totalmem() * 0.5) return;
    memoryWarned = true;
    const gb = (bytes: number) => (bytes / 2 ** 30).toFixed(1);
    console.warn(
      `Ollama is using ${gb(used)} GB of this computer's ${gb(totalmem())} GB ` +
        `(${models.map((m) => `${m.name} ${gb(m.size)} GB`).join(", ")}). ` +
        "Other apps may slow down. If OLLAMA_NUM_PARALLEL is set above 1, set it to 1 " +
        "(launchctl setenv OLLAMA_NUM_PARALLEL 1) and restart Ollama.",
    );
  } catch {
    // only a hint: never fail the warm-up over it
  }
}
