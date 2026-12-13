// What the chat knows about HelvetiStart itself: one more context item for a
// question about the app, written from the same live data as the "How it
// works" page (routes/transparency.ts).

import { APP_PAGE_URL, RetrievedChunk } from "../knowledge.js";
import { embedMany } from "../llm.js";
import { transparencyData } from "../routes/transparency.js";

// A question about the app ("why aren't the key facts approved?", "can I delete
// my account?") can't be answered from the official sources. Such a question
// gets one more item, written from the same live data as the "How it works"
// page. Whether a question is about the app is decided by meaning, not by
// keywords: it is compared with example questions about the app and about the
// move (the search model, a few milliseconds). Tested on 32 questions (Dec
// 2026): it kept the app out of every rules answer, on both models, where
// adding the item to every question made the local model mix the two.
// APP_INFO=always adds it to every question, APP_INFO=off to none.
const APP_INFO = process.env.APP_INFO === "off" ? "off" : process.env.APP_INFO === "always" ? "always" : "auto";

const APP_EXAMPLES = [
  "How does this app work?", "What is HelvetiStart?", "Who made this website?", "Why can't I see my key facts?",
  "What does approved mean for a fact?", "Is my information safe in this app?", "Where is my data stored?",
  "Can you forget my conversation?", "How do I remove my uploaded letter from the app?", "Which AI model are you?",
  "What is the difference between the two models in the chat?", "Is the BFH model private?",
  "Why does the plan show these steps?", "How do you calculate my deadlines?", "Can I trust what you say?",
  "Do you sell my data?", "How up to date is your information?", "What does the developer's server mean?",
  "Who reviews the information in this app?", "Where can I read how the app works?",
];
const MOVE_EXAMPLES = [
  "Do I need a visa to study in Switzerland?", "How much does a room in Bern cost?", "When does the semester start?",
  "What is the Halbtax travelcard?", "Do I have to register with the city?", "How long can I stay with an L permit?",
  "What does health insurance cost?", "How do I pay my Serafe bill?", "Where is the migration office?",
  "What documents do I need for the residence permit?", "Can I work during the semester break?",
  "How do I choose my modules?", "What is IS-Academia?", "Which bank should I open an account with?",
  "How do I get a Swiss phone number?", "What is the AHV contribution?", "Where do I get my BFH card?",
  "Is my EHIC valid in Switzerland?", "What happens at the Welcome Days?", "How do I apply for the SEMP grant?",
];
let exampleVectors: Promise<{ app: number[][]; move: number[][] }> | null = null;

function similarity(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** Is the question about HelvetiStart itself: closer to an app example than to any move example? */
export async function asksAboutApp(question: string): Promise<boolean> {
  if (APP_INFO !== "auto") return APP_INFO === "always";
  try {
    exampleVectors ??= Promise.all([embedMany(APP_EXAMPLES, "document"), embedMany(MOVE_EXAMPLES, "document")]).then(
      ([app, move]) => ({ app, move }),
    );
    const examples = await exampleVectors;
    const [q] = await embedMany([question], "document");
    const best = (vectors: number[][]) => Math.max(...vectors.map((v) => similarity(q, v)));
    return best(examples.app) > best(examples.move);
  } catch {
    exampleVectors = null; // try again next time
    return false;
  }
}

function aboutAppText(): string {
  const t = transparencyData();
  const approved = t.facts.filter((f) => f.status === "approved").length;
  const checked = t.knowledge.lastFullRefresh
    ? new Date(`${t.knowledge.lastFullRefresh.replace(" ", "T")}Z`).toUTCString().slice(5, 16)
    : "not yet";
  const statusName = { approved: "approved by a person", pending: "waiting for review, not checked by a person yet", rejected: "rejected" };
  return [
    "HelvetiStart is a prototype that plans your move to Switzerland as an incoming student at BFH Business School living in the City of Bern. It is not an official service of BFH or of the authorities.",
    "Your plan: which steps you get, and in which order, is decided by fixed rules in HelvetiStart's code from your onboarding answers. Your deadlines are calculated by the code from your arrival date. The AI only writes each step's explanation from the official passages.",
    `Sources: ${t.sources.length} sources (pages of the federal offices, the Canton and the City of Bern, BFH Business School, and HelvetiStart's coordinator notes), fetched only from ${t.knowledge.allowedHosts.length} approved websites. They are re-read ${
      t.knowledge.refreshHours > 0 ? `every ${t.knowledge.refreshHours} hours` : "by hand"
    }; the last full check was on ${checked}.`,
    `Key facts: the most important figures, such as how much you may work and the health insurance and registration deadlines. The AI finds each one in the official sources with a word-for-word quote. A person on the HelvetiStart team must approve it before answers and plans use it, and a figure that changes when the sources are re-read goes back for review. Right now ${approved} of ${t.facts.length} are approved${
      approved === 0 ? ", so no key fact has been checked by a person yet" : ""
    }. Until a fact is approved, answers rely on the official passages themselves. Each key fact and its status:`,
    ...t.facts.map((f) => `- ${f.question} ${f.value} (${statusName[f.status] ?? f.status})`),
    `This chat answers only from the official sources, the approved key facts and your own documents, and cites them. You choose who answers in the chat: A, the local model ${
      t.models.chatLocal ?? ""
    } on HelvetiStart's own server (the default; nothing leaves that server)${
      t.models.chatBfh
        ? `, or B, ${t.models.chatBfh} on BFH's inference service: a larger model with slower answers. With B, your question, your last few messages, your profile without your name and the passages (also from documents you attach) are sent to BFH, so B is not yet safe for personal data. Choosing B doesn't change your plan; it only changes who answers in the chat`
        : ""
    }.`,
    "Your data: your email, your password (stored only as a hash), your onboarding answers, your plan, your chat and the text read from documents you upload (not the files themselves) are kept in your account on HelvetiStart's own server, which the HelvetiStart team runs. Nothing is sold, shared or used to train AI. You can clear your chat and delete your documents yourself, and you can delete your whole account in 'My profile' ('Delete my account'): your profile, plan progress, chat and documents are deleted at once. On the live server, copies in its backups are deleted with those backups after 14 days.",
    "The \"How it works\" page explains all of this step by step, with every source and every key fact. You open it with \"How it works\" in the app's menu; it has no web address of its own. It explains the app only: Swiss rules, fees and deadlines (for example the Serafe fee) are in your plan and the official sources, not on that page.",
  ].join("\n");
}

export const aboutAppChunk = (): RetrievedChunk => ({
  text: aboutAppText(),
  title: "How HelvetiStart works",
  url: APP_PAGE_URL,
  topic: "app",
  authority: "app",
  score: 0,
});
