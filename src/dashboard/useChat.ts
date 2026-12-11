// "Ask HelvetiStart": the conversation, the documents attached to a message,
// the choice of model, and sending a question. The dashboard runs this hook, so
// the conversation stays while the drawer is closed (Presence removes the
// drawer itself, AssistantDrawer.tsx, when it closes).

import { useEffect, useRef, useState } from "react";
import {
  askAssistant,
  ChatMessage,
  ChatModel,
  clearChatHistory,
  getChatHistory,
  SiteSession,
  UploadedDocument,
  waitForDocuments,
} from "../lib/api";
import { useDocuments } from "../documents/useDocuments";
import { Task } from "../lib/plan";
import { Profile } from "../lib/profile";

// The student's choice of chat model, remembered on this device.
const CHAT_MODEL_KEY = "helvetistart.chatModel";

export function useChat({
  userId,
  profile,
  site,
  stops,
  completed,
  uploads,
  upload,
  mergeUploads,
}: {
  userId: number | null;
  profile: Profile;
  site: SiteSession;
  /** The plan's stops, and the ids of those marked done (the answer mustn't call a done step late). */
  stops: Task[];
  completed: number[];
  /** The student's documents (useDocuments, which the dashboard runs for its Documents section too). */
  uploads: UploadedDocument[];
  upload: ReturnType<typeof useDocuments>["upload"];
  mergeUploads: ReturnType<typeof useDocuments>["merge"];
}) {
  // "Ask HelvetiStart" chat state. A signed-in student's conversation is saved on
  // the server, so it is loaded back when they return.
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  // Lets the student stop an answer that is still being written.
  const chatStop = useRef<AbortController | null>(null);

  useEffect(() => {
    if (userId == null) return;
    getChatHistory(userId)
      .then(setMessages)
      .catch(() => {
        // backend unreachable — start with an empty conversation
      });
  }, [userId]);

  async function clearChat() {
    if (userId != null) await clearChatHistory(userId).catch(() => {});
    setMessages([]);
  }

  // Uploaded documents. One attached in the chat is uploaded at once, so the
  // local AI reads it while the student is still typing. It waits in the
  // composer and is sent together with the text, as one message.
  const [attachedIds, setAttachedIds] = useState<number[]>([]);
  const [attaching, setAttaching] = useState(false);
  const chatTextInput = useRef<HTMLInputElement>(null);
  // Who answers in the chat: A, the model on HelvetiStart's own (the
  // developer's) server, or B, BFH's model, which isn't cleared for personal
  // data yet. B is only offered when the server has it.
  const bfhChatModel = site.chatModels?.bfh ?? null;
  const [chatModelChoice, setChatModelChoice] = useState<ChatModel>(() =>
    localStorage.getItem(CHAT_MODEL_KEY) === "bfh" ? "bfh" : "local",
  );
  const chatModel: ChatModel = bfhChatModel ? chatModelChoice : "local";
  const [modelMenu, setModelMenu] = useState(false);
  function chooseChatModel(model: ChatModel) {
    setChatModelChoice(model);
    localStorage.setItem(CHAT_MODEL_KEY, model);
    setModelMenu(false);
  }
  // What the assistant is doing for the message just sent.
  const [chatStage, setChatStage] = useState<"reading" | "answering">("answering");
  const chatFileInput = useRef<HTMLInputElement>(null);
  const attachedDocs = uploads.filter((document) => attachedIds.includes(document.id));
  // Files shared in the chat: after the answer, the student is asked whether to
  // keep each one in Documents.
  const [saveOffers, setSaveOffers] = useState<number[]>([]);
  // Files the student was already asked about: never asked twice, whether they
  // said no, or just went on chatting.
  const askedToSave = useRef(new Set<number>());
  const offeredDocs = uploads.filter(
    (document) => saveOffers.includes(document.id) && !document.saved && document.status === "ready",
  );

  async function attachInChat(files: FileList) {
    setAttaching(true);
    const added = await upload(files, { saved: false });
    setAttaching(false);
    setAttachedIds((current) => [...current, ...added.map((document) => document.id)]);
  }

  // What a document is, from what the AI worked out while reading it (no new
  // model call): the reply when a document is sent without a question.
  const describeDocument = (document: UploadedDocument) =>
    [
      // The English title first, then the file name the student recognises.
      `I've read **${document.title || document.documentType || document.filename}**${
        document.title || document.documentType ? ` (${document.filename})` : ""
      }.`,
      document.summary,
      ...document.keyDetails.slice(0, 5).map((detail) => `- ${detail.label}: **${detail.value}**`),
      "Ask me anything about it, for example what you need to do next.",
    ]
      .filter(Boolean)
      .join("\n");

  // Send a question to the local AI assistant, together with any documents
  // attached to it. If one is still being read, the question waits for it, so
  // there is one answer that covers both.
  async function sendChat(text: string, withDocuments: number[] = attachedIds) {
    const question = text.trim();
    if ((!question && withDocuments.length === 0) || chatBusy) return;
    setChatInput("");
    setAttachedIds([]);
    // Sending another message without answering the save question means no.
    setSaveOffers([]);
    // Error replies shown in the chat aren't part of the conversation.
    const history = messages.filter((m) => (m.role === "user" && m.text) || m.sources);
    const attachments = uploads
      .filter((document) => withDocuments.includes(document.id))
      .map((document) => document.filename);
    setMessages((current) => [...current, { role: "user", text: question, attachments }]);
    setChatBusy(true);
    const stop = new AbortController();
    chatStop.current = stop;
    try {
      let read: UploadedDocument[] = [];
      if (withDocuments.length > 0 && userId != null) {
        setChatStage("reading");
        read = await waitForDocuments(userId, withDocuments, stop.signal);
        // The list refreshes every few seconds; the files just read are newer.
        mergeUploads(read);
      }
      setChatStage("answering");
      // A file with nothing to do with the move (a photo of people, a meme)
      // isn't worked through: the assistant says so, gently, and asks what the
      // student needs.
      const read_ = read.filter((document) => document.status === "ready");
      const ready = read_.filter((document) => document.relevant);
      const unrelated = read_
        .filter((document) => !document.relevant)
        .map(
          (document) =>
            `I'm not sure how **${document.filename}** relates to your move to Switzerland, so I haven't gone through it. I can help with letters, contracts, forms, policies or anything from your university or the authorities. If there's something in it you need help with, just tell me what you'd like to know.`,
        );
      const unreadable = read
        .filter((document) => document.status === "failed")
        .map((document) => `I couldn't read **${document.filename}**. ${document.error ?? ""}`);
      // Ask once per file whether to keep it in Documents.
      const offer = () => {
        const unsaved = ready
          .filter((document) => !document.saved && !askedToSave.current.has(document.id))
          .map((document) => document.id);
        unsaved.forEach((id) => askedToSave.current.add(id));
        if (unsaved.length) setSaveOffers(unsaved);
      };
      // No question, or only unrelated files: answer without the model.
      if (!question || (withDocuments.length > 0 && ready.length === 0 && unrelated.length > 0)) {
        const text = [...ready.map(describeDocument), ...unrelated, ...unreadable].join("\n\n");
        setMessages((current) => [...current, { role: "ai", text }]);
        offer();
        return;
      }
      const { answer, sources } = await askAssistant(
        profile,
        question,
        userId,
        history,
        stop.signal,
        ready.map((document) => document.id),
        // So the assistant doesn't call a step late that the student has done.
        stops.filter((task) => completed.includes(task.id)).map((task) => task.title),
        chatModel,
      );
      setMessages((current) => [
        ...current,
        {
          role: "ai",
          text: [...unrelated, ...unreadable, answer].join("\n\n"),
          sources,
        },
      ]);
      offer();
    } catch (err) {
      if (stop.signal.aborted) {
        // Stopped by the student: take the message back out of the conversation
        // and return it to the composer, ready to edit or resend.
        setMessages((current) => {
          const last = current[current.length - 1];
          return last?.role === "user" && last.text === question ? current.slice(0, -1) : current;
        });
        setChatInput(question);
        setAttachedIds(withDocuments);
      } else {
        setMessages((current) => [...current, { role: "ai", text: (err as Error).message }]);
      }
    } finally {
      chatStop.current = null;
      setChatBusy(false);
    }
  }

  function stopChat() {
    chatStop.current?.abort();
  }

  return {
    messages,
    chatInput,
    setChatInput,
    chatBusy,
    chatStage,
    clearChat,
    attachedIds,
    setAttachedIds,
    attachedDocs,
    attaching,
    attachInChat,
    chatTextInput,
    chatFileInput,
    bfhChatModel,
    chatModel,
    modelMenu,
    setModelMenu,
    chooseChatModel,
    offeredDocs,
    setSaveOffers,
    sendChat,
    stopChat,
  };
}
