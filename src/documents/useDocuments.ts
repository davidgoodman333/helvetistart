// The student's uploaded documents, kept up to date while the AI reads them.

import { useEffect, useRef, useState } from "react";
import { deleteDocument, listDocuments, saveDocument, uploadDocument, UploadedDocument } from "../lib/api";

/**
 * The student's uploaded documents. While any is still being read by the local
 * AI, the list is refreshed every few seconds. `onReady` is called once for each
 * document that finishes reading during this visit.
 */
export function useDocuments(userId: number | null, onReady: (document: UploadedDocument) => void) {
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [uploadError, setUploadError] = useState("");
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const statuses = useRef(new Map<number, UploadedDocument["status"]>());

  const refresh = async () => {
    if (userId == null) return;
    const next = await listDocuments(userId).catch(() => null);
    if (!next) return;
    for (const document of next) {
      if (statuses.current.get(document.id) === "processing" && document.status !== "processing") {
        onReadyRef.current(document);
      }
      statuses.current.set(document.id, document.status);
    }
    setDocuments(next);
  };

  useEffect(() => {
    statuses.current.clear();
    setDocuments([]);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const processing = documents.some((document) => document.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const timer = window.setInterval(refresh, 2500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [processing, userId]);

  async function upload(files: FileList | File[], options: { saved?: boolean } = {}): Promise<UploadedDocument[]> {
    if (userId == null) {
      setUploadError("Sign in to upload documents.");
      return [];
    }
    setUploadError("");
    const added: UploadedDocument[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        const document = await uploadDocument(userId, file, options);
        statuses.current.set(document.id, document.status);
        added.push(document);
        setDocuments((current) => [document, ...current]);
      } catch (err) {
        errors.push((err as Error).message);
      }
    }
    setUploadError(errors.join(" "));
    return added;
  }

  async function remove(documentId: number) {
    if (userId == null) return;
    setDocuments((current) => current.filter((document) => document.id !== documentId));
    statuses.current.delete(documentId);
    await deleteDocument(userId, documentId).catch(() => refresh());
  }

  /** Keep a document shared in the chat in the Documents section. */
  async function keep(documentId: number) {
    if (userId == null) return;
    setDocuments((current) =>
      current.map((document) => (document.id === documentId ? { ...document, saved: true } : document)),
    );
    await saveDocument(userId, documentId).catch(() => refresh());
  }

  /** Newer copies of some documents (e.g. just read for the chat): shown at once. */
  function merge(fresh: UploadedDocument[]) {
    for (const document of fresh) statuses.current.set(document.id, document.status);
    setDocuments((current) => current.map((document) => fresh.find((f) => f.id === document.id) ?? document));
  }

  return { documents, upload, remove, keep, merge, uploadError, processing };
}
