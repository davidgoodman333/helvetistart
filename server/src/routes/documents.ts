// Documents the student uploads: read and summarised by the local models
// (documents.ts) and stored only in the local database. Like the plan and the
// chat, they open only for the student who is logged in (auth.ts).

import express from "express";
import { userExists } from "../auth.js";
import {
  addDocument,
  deleteDocument,
  getDocument,
  listDocuments,
  MAX_UPLOAD_BYTES,
  saveDocument,
} from "../documents.js";

export const documentsRouter = express.Router();

documentsRouter.get("/api/documents/:userId", (req, res) => {
  const userId = Number(req.params.userId);
  if (!userExists(userId)) return res.status(404).json({ error: "User not found." });
  res.json({ documents: listDocuments(userId) });
});

documentsRouter.get("/api/documents/:userId/:docId", (req, res) => {
  const doc = getDocument(Number(req.params.userId), Number(req.params.docId));
  if (!doc) return res.status(404).json({ error: "Document not found." });
  res.json({ document: doc });
});

// The file is the raw request body; its name comes in the X-Filename header.
documentsRouter.post(
  "/api/documents/:userId",
  express.raw({ type: () => true, limit: MAX_UPLOAD_BYTES }),
  (req, res) => {
    const userId = Number(req.params.userId);
    if (!userExists(userId)) return res.status(404).json({ error: "Sign in to upload documents." });
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (bytes.length === 0) return res.status(400).json({ error: "The file is empty." });
    let filename = "document";
    try {
      filename = decodeURIComponent(String(req.get("X-Filename") ?? "document"));
    } catch {
      // keep the default name
    }
    filename = filename.split(/[\\/]/).pop()!.slice(0, 200) || "document";
    const mime = String(req.get("Content-Type") ?? "application/octet-stream").split(";")[0].trim();
    try {
      // "X-Save: 0": shared in the chat, not (yet) kept in the Documents section.
      const saved = req.get("X-Save") !== "0";
      res.status(202).json({ document: addDocument(userId, { filename, mime, bytes }, saved) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  },
);

// The student chose to keep a document shared in the chat in Documents.
documentsRouter.post("/api/documents/:userId/:docId/save", (req, res) => {
  const doc = saveDocument(Number(req.params.userId), Number(req.params.docId));
  if (!doc) return res.status(404).json({ error: "Document not found." });
  res.json({ document: doc });
});

documentsRouter.delete("/api/documents/:userId/:docId", (req, res) => {
  if (!deleteDocument(Number(req.params.userId), Number(req.params.docId))) {
    return res.status(404).json({ error: "Document not found." });
  }
  res.json({ ok: true });
});
