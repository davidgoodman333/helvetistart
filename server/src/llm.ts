import { totalmem } from "node:os";

// Thin client for the LOCAL language model, served by Ollama on this machine.
// No external AI service is contacted — only http://localhost:11434.
// The model is configurable so we can swap Qwen3 <-> Apertus with one env var.

const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
export const LLM_MODEL = process.env.OLLAMA_MODEL ?? "qwen3:8b";
// Model for extracting key facts at ingest. Ingest runs rarely, so a larger,
// slower model is affordable here (e.g. EXTRACT_MODEL=qwen3:14b).
export const EXTRACT_MODEL = process.env.EXTRACT_MODEL ?? LLM_MODEL;
// bge-m3 is multilingual: English questions match the German Bern pages and forms.
// Changing this needs a re-ingest; chunks from another model are ignored until then.
export const EMBED_MODEL = process.env.EMBED_MODEL ?? "bge-m3";
// Vision model that reads photos and screenshots of documents the student uploads.
export const VISION_MODEL = process.env.VISION_MODEL ?? "qwen3-vl:8b";
// How long Ollama keeps a model in memory after a request. Loading one takes
// seconds, so keep both models warm between students.
const KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE ?? "30m";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** Base64-encoded images (PNG/JPEG), for a vision model. */
  images?: string[];
  /** On an assistant message: the tools the model asked to run. */
  tool_calls?: ToolCall[];
  /** On a tool message: which tool this result came from. */
  tool_name?: string;
};

/** A tool the model asks the server to run (it never runs anything itself). */
export type ToolCall = { function: { name: string; arguments: Record<string, unknown> } };

/** A tool as described to the model: a name, when to use it, and its arguments. */
export type ToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

// --- Students first -------------------------------------------------------------
// Ollama answers one request after another, so a student's plan or question
// would otherwise queue behind background work (pre-writing plan steps,
// re-extracting key facts) that can take a minute per call. Requests a student
// is waiting for are counted here; background work checks in between its calls.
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

/** Is the local Ollama server reachable? */
export async function llmAvailable(): Promise<boolean> {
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
// Qwen3's hidden "thinking" pass is slow on a laptop; off unless enabled.
const THINK = process.env.OLLAMA_THINK === "true";

type ChatOptions = {
    temperature?: number;
    format?: Record<string, unknown>;
    think?: boolean;
    model?: string;
    /** Override how long the model stays loaded (e.g. "1m" for the rarely used vision model). */
    keepAlive?: string;
    /** Most tokens to generate: guards against a model stuck repeating itself. */
    maxTokens?: number;
    /** Above 1 discourages repeating the same text (Ollama's repeat_penalty). */
    repeatPenalty?: number;
    /** Tools the model may ask for (see tools.ts). Only chatTurn reports the requests. */
    tools?: ToolSpec[];
    /** Aborting it stops the model mid-answer (Ollama stops when the request is dropped). */
    signal?: AbortSignal;
};

/** Send a chat completion to the local model and return the text reply. */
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
  const res = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: opts.signal,
    body: JSON.stringify({
      model: opts.model ?? LLM_MODEL,
      messages,
      // Streamed, so the response starts at once: Node's fetch gives up after
      // 5 minutes without one, which long reasoning passes exceeded.
      stream: true,
      think: opts.think ?? THINK,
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
  let buffered = "";
  const decoder = new TextDecoder();
  const read = (line: string) => {
    if (!line.trim()) return;
    const part = JSON.parse(line) as {
      message?: { content?: string; tool_calls?: ToolCall[] };
      error?: string;
    };
    if (part.error) throw new Error(`Local LLM error: ${part.error}`);
    reply += part.message?.content ?? "";
    toolCalls.push(...(part.message?.tool_calls ?? []));
  };
  for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffered += decoder.decode(bytes, { stream: true });
    const lines = buffered.split("\n");
    buffered = lines.pop() ?? "";
    lines.forEach(read);
  }
  read(buffered + decoder.decode());
  return { content: reply, toolCalls };
}

// nomic-embed-text was trained with task prefixes and matches noticeably worse
// without them. bge-m3 and most other models take plain text.
function withTaskPrefix(text: string, kind: "query" | "document"): string {
  if (!EMBED_MODEL.startsWith("nomic-embed")) return text;
  return `${kind === "query" ? "search_query" : "search_document"}: ${text}`;
}

/** Embed several texts in ONE request (much faster than one call per text). */
export async function embedMany(texts: string[], kind: "query" | "document"): Promise<number[][]> {
  if (texts.length === 0) return [];
  const res = await fetch(`${OLLAMA_URL}/api/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: EMBED_MODEL,
      input: texts.map((t) => withTaskPrefix(t, kind)),
      keep_alive: KEEP_ALIVE,
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Embedding error ${res.status}: ${detail || `is the "${EMBED_MODEL}" model pulled?`}`,
    );
  }
  const data = (await res.json()) as { embeddings?: number[][] };
  const vectors = data.embeddings ?? [];
  if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
    throw new Error("Embedding response had missing vectors.");
  }
  return vectors;
}

/** Embed a piece of text into a vector, using the local embedding model. */
export async function embed(text: string, kind: "query" | "document"): Promise<number[]> {
  return (await embedMany([text], kind))[0];
}

/**
 * Load both models into memory ahead of time, so the first plan or chat answer
 * doesn't also pay for loading them. An empty chat request only loads the model.
 * It must use the same num_ctx as chat(): Ollama reloads a model when it changes.
 */
export async function warmUp(): Promise<void> {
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
