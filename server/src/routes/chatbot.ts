// The chat ("Ask HelvetiStart"): asking a question, and the saved conversation.
// How an answer is made is in chat/answer.ts.

import express from "express";
import { userExists } from "../auth.js";
import { askModel, ChatQuestion, ChatTurn, checkAnswer, gatherMaterial, Material } from "../chat/answer.js";
import { asksForInternals, PRIVATE_REPLY } from "../chat/guards.js";
import { withServerStatus } from "../citizenship.js";
import { db } from "../db.js";
import { aiUnreachable, BFH_ENABLED, chatModel, forStudent, llmAvailable, Provider } from "../llm.js";

export const chatbotRouter = express.Router();

// --- Chat memory --------------------------------------------------------------
// How many earlier messages the assistant sees. Enough for follow-ups, small
// enough to leave room in the prompt for the sources.
const CHAT_MEMORY = 6;

function chatHistory(userId: number, limit: number) {
  const rows = db
    .prepare(
      `SELECT role, text, sources, attachments FROM chat_messages
        WHERE user_id = ? ORDER BY id DESC LIMIT ?`,
    )
    .all(userId, limit) as { role: "user" | "ai"; text: string; sources: string; attachments: string }[];
  return rows.reverse().map((r) => ({
    role: r.role,
    text: r.text,
    sources: JSON.parse(r.sources),
    attachments: JSON.parse(r.attachments) as string[],
  }));
}

// Saves a question and its answer, for a student who comes back.
function saveExchange(userId: number, question: string, answer: string, sources: unknown, material: Material) {
  const { attached, attachedNow } = material;
  const save = db.prepare(
    "INSERT INTO chat_messages (user_id, role, text, sources, attachments) VALUES (?, ?, ?, ?, ?)",
  );
  db.transaction(() => {
    save.run(
      userId,
      "user",
      question,
      "[]",
      JSON.stringify(attachedNow ? attached.map((d) => d.filename) : []),
    );
    save.run(userId, "ai", answer, JSON.stringify(sources), "[]");
  })();
}

// The saved conversation, for showing it again when the student comes back.
chatbotRouter.get("/api/chat/:userId", (req, res) => {
  res.json({ messages: chatHistory(Number(req.params.userId), 100) });
});

// Start over: forget the conversation.
chatbotRouter.delete("/api/chat/:userId", (req, res) => {
  db.prepare("DELETE FROM chat_messages WHERE user_id = ?").run(Number(req.params.userId));
  res.json({ ok: true });
});

// --- AI assistant (chat): grounded in official sources only ------------------
// A student is waiting for the answer: background model calls pause meanwhile.
chatbotRouter.post("/api/assistant", (req, res) => forStudent(async () => {
  // The citizenship group is always recomputed here, never trusted from the browser.
  const profile = withServerStatus(req.body?.profile ?? {});
  const question = String(req.body?.question ?? "").trim();
  if (!question) return res.status(400).json({ error: "A question is required." });
  // A request for the prompt's own material is answered here, without the model.
  if (asksForInternals(question)) return res.json({ answer: PRIVATE_REPLY, sources: [] });
  // The student can stop an answer: the app drops the request, which stops the
  // model too. A stopped question is not saved to the conversation.
  const stopped = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) stopped.abort();
  });
  // Earlier messages: from the saved conversation when signed in, otherwise
  // whatever the app sends along (never more than CHAT_MEMORY).
  const userId = Number(req.body?.userId);
  const signedIn = userExists(userId);
  const history: ChatTurn[] = signedIn
    ? chatHistory(userId, CHAT_MEMORY)
    : (Array.isArray(req.body?.history) ? req.body.history : [])
        .filter((m: ChatTurn) => (m?.role === "user" || m?.role === "ai") && typeof m.text === "string")
        .slice(-CHAT_MEMORY);
  // Who answers: the model on the developer's server (default), or BFH's,
  // when the student picks it in the chat. Search always runs here.
  const provider: Provider = req.body?.model === "bfh" ? "bfh" : "ollama";
  if (provider === "bfh" && !BFH_ENABLED) {
    return res.status(400).json({ error: "BFH's model isn't set up on this server." });
  }
  // Search always needs the local embedding model; the answer, the chosen one.
  for (const needed of new Set<Provider>(["ollama", provider])) {
    if (!(await llmAvailable(needed))) return res.status(503).json({ error: aiUnreachable(needed) });
  }

  // The question, with what the steps need from the request.
  const ask: ChatQuestion = {
    profile,
    question,
    userId,
    signedIn,
    history,
    provider,
    attachedIds: Array.isArray(req.body?.documentIds) ? req.body.documentIds.map(Number).filter(Number.isInteger) : [],
    completedTitles: new Set<string>(
      (Array.isArray(req.body?.completedSteps) ? req.body.completedSteps : []).map((t: unknown) => String(t)),
    ),
  };

  // 1. Gather the material: passages, key facts, documents, the plan, the prompt.
  const material = await gatherMaterial(ask);
  if ("reply" in material) return res.status(material.status).json(material.reply);

  try {
    // 2. Ask the model; it may call tools first.
    const reply = await askModel(material, ask, stopped.signal);
    if (stopped.signal.aborted) return;
    // 3. Check the answer.
    const result = checkAnswer(reply, material, ask);
    if ("leak" in result) {
      // The model handed out its working material anyway: withhold it. The
      // sources stay available the normal way, as the linked list.
      // Never the question itself: it is the student's personal data, and logs aren't.
      console.warn(`Chat answer withheld (${result.leak}).`);
      return res.json({ answer: PRIVATE_REPLY, sources: result.sources, model: chatModel(provider), tools: reply.toolsUsed });
    }
    // 4. Save the exchange.
    if (signedIn) saveExchange(userId, question, result.answer, result.sources, material);
    res.json({ answer: result.answer, sources: result.sources, model: chatModel(provider), tools: reply.toolsUsed });
  } catch (err) {
    if (stopped.signal.aborted) return; // nobody is waiting for a reply
    res.status(502).json({ error: (err as Error).message });
  }
}));
