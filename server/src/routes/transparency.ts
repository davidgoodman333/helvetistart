// The "How HelvetiStart works" page (src/how-it-works/HowItWorks.tsx): the models, the
// sources, the key facts and their review, read live from this server.

import express from "express";
import { ALLOWED_HOSTS } from "../allowlist.js";
import { loadFacts } from "../facts.js";
import { FORMS } from "../forms.js";
import { kbStatus } from "../knowledge.js";
import { BFH_ENABLED, chatModel, EMBED_MODEL, EXTRACT_MODEL, LLM_MODEL, VISION_MODEL } from "../llm.js";
import { PHASES } from "../plan-rules.js";
import { REFRESH_HOURS } from "../refresh.js";
import { SOURCES } from "../sources.js";

export const transparencyRouter = express.Router();

// What the "How HelvetiStart works" page shows: the models, the sources and
// their last check, the key facts and their review, read live from this
// server so the page can't drift from what the app really does.
export function transparencyData() {
  const kb = kbStatus();
  const facts = loadFacts(null, { approvedOnly: false });
  return {
    models: {
      text: LLM_MODEL,
      vision: VISION_MODEL,
      embed: EMBED_MODEL,
      extract: EXTRACT_MODEL,
      chatLocal: chatModel("ollama"),
      chatBfh: BFH_ENABLED ? chatModel("bfh") : null,
    },
    knowledge: {
      sources: kb.sources,
      passages: kb.chunks,
      lastFullRefresh: kb.lastFullRefresh,
      refreshHours: REFRESH_HOURS,
      allowedHosts: ALLOWED_HOSTS,
    },
    sources: SOURCES.map((src) => ({
      id: src.id,
      title: src.title,
      // A local coordinator note has no web page unless it names one.
      url: src.link ?? (src.url.startsWith("local:") ? null : src.url),
      authority: src.authority,
      topic: src.topic,
      appliesTo: src.appliesTo,
      lang: src.lang,
    })),
    facts: facts.map((f) => ({ question: f.question, value: f.value, status: f.status, title: f.title, url: f.url })),
    forms: FORMS.length,
    phases: PHASES,
  };
}

transparencyRouter.get("/api/transparency", (_req, res) => {
  res.json(transparencyData());
});

// Whether the knowledge base is built, and when the sources were last checked.
transparencyRouter.get("/api/kb/status", (_req, res) => {
  res.json(kbStatus());
});
