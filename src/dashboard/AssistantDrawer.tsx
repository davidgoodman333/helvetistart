// The "Ask HelvetiStart" drawer: the conversation, the documents attached to a
// message, the choice of model, and the composer. Everything it shows comes
// from useChat, which the dashboard runs, so closing the drawer keeps the conversation.

import { DOCUMENT_ACCEPT, SiteSession } from "../lib/api";
import CloseButton from "../ui/CloseButton";
import { useDocuments } from "../documents/useDocuments";
import { HOW_IT_WORKS_URL, View } from "../lib/views";
import Presence from "../ui/Presence";
import { ArrowIcon, ChevronIcon, EdelweissIcon, PaperclipIcon, StopIcon } from "../ui/icons";
import RichText from "../ui/RichText";
import { useChat } from "./useChat";

export default function AssistantDrawer({
  chat,
  site,
  firstName,
  userId,
  uploadError,
  keepUpload,
  setShowAssistant,
  showView,
}: {
  chat: ReturnType<typeof useChat>;
  site: SiteSession;
  firstName: string;
  userId: number | null;
  uploadError: ReturnType<typeof useDocuments>["uploadError"];
  keepUpload: ReturnType<typeof useDocuments>["keep"];
  setShowAssistant: (show: boolean) => void;
  showView: (next: View, section?: string) => void;
}) {
  const {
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
  } = chat;
  return (
    <div className="assistant-drawer">
      <div className="drawer-heading">
        <div>
          <p className="eyebrow">Official sources only</p>
          <h2>Ask HelvetiStart</h2>
        </div>
        <CloseButton onClick={() => setShowAssistant(false)} />
      </div>
      {bfhChatModel && (
        <div className="model-picker">
          <button
            type="button"
            className={`model-button ${chatModel === "bfh" ? "external" : ""}`}
            aria-haspopup="true"
            aria-expanded={modelMenu}
            onClick={() => setModelMenu((open) => !open)}
          >
            <span className="model-letter">{chatModel === "bfh" ? "B" : "A"}</span>
            {chatModel === "bfh" ? "Model on BFH’s server" : "Model on the developer’s server"}
            <ChevronIcon />
          </button>
          <Presence show={modelMenu}>
            {() => (
              <>
                <div className="model-backdrop" onClick={() => setModelMenu(false)} />
                <div className="model-menu" role="radiogroup" aria-label="Who answers">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={chatModel === "local"}
                    className={chatModel === "local" ? "chosen" : ""}
                    onClick={() => chooseChatModel("local")}
                  >
                    <span className="model-letter">A</span>
                    <span>
                      <strong>Local model on the developer’s server</strong>
                      <small>
                        {site.chatModels?.local} · Your questions, profile and documents stay on HelvetiStart’s
                        own server.
                      </small>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={chatModel === "bfh"}
                    className={chatModel === "bfh" ? "chosen" : ""}
                    onClick={() => chooseChatModel("bfh")}
                  >
                    <span className="model-letter">B</span>
                    <span>
                      <strong>Local model on BFH’s server</strong>
                      <em className="model-warning">Not yet safe for personal data</em>
                      <small>
                        {bfhChatModel} · A larger model, with slower answers. Your question, your profile details
                        and any attached document go to BFH’s inference service.
                      </small>
                    </span>
                  </button>
                  <a
                    className="model-more"
                    href={`${HOW_IT_WORKS_URL}#assistant`}
                    onClick={(event) => {
                      event.preventDefault();
                      setModelMenu(false);
                      showView("how", "assistant");
                    }}
                  >
                    What happens to your question
                  </a>
                </div>
              </>
            )}
          </Presence>
        </div>
      )}
      <div className="assistant-thread">
        {messages.length === 0 && !chatBusy && (
          <div className="assistant-empty">
            <EdelweissIcon size={34} />
            <p>Hi{firstName ? ` ${firstName}` : ""}, what would you like to know about your move?</p>
          </div>
        )}
        {messages.map((message, index) => (
          <div key={index} className={`chat-msg ${message.role}`}>
            {message.role === "ai" && <EdelweissIcon />}
            <div className="chat-bubble">
              {message.attachments && message.attachments.length > 0 && (
                <div className="chat-bubble-files">
                  {message.attachments.map((filename) => (
                    <span key={filename}>
                      <PaperclipIcon />
                      {filename}
                    </span>
                  ))}
                </div>
              )}
              {message.role === "ai" ? <RichText text={message.text} /> : message.text && <p>{message.text}</p>}
              {message.sources && message.sources.length > 0 && (
                <details className="chat-sources-toggle">
                  <summary>Sources ({message.sources.length})</summary>
                  <div className="chat-sources">
                    {message.sources.map((source) => {
                      const label = `[${(source.refs ?? [source.n]).join(", ")}] ${source.title}`;
                      // The app's own page opens inside the app, not in a new tab.
                      const inApp = source.url === "/how-it-works";
                      return inApp ? (
                        <a
                          key={source.n}
                          href={HOW_IT_WORKS_URL}
                          onClick={(event) => {
                            event.preventDefault();
                            showView("how");
                          }}
                        >
                          {label}
                        </a>
                      ) : source.url ? (
                        <a key={source.n} href={source.url} target="_blank" rel="noreferrer">
                          {label} ↗
                        </a>
                      ) : (
                        <span key={source.n}>{label}</span>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>
          </div>
        ))}
        {!chatBusy &&
          offeredDocs.map((document) => (
            <div key={`save-${document.id}`} className="chat-msg ai">
              <EdelweissIcon />
              <div className="chat-bubble save-offer">
                <p>
                  Do you want to keep{" "}
                  <strong>{document.title || document.documentType || document.filename}</strong> in your
                  Documents? You can come back to it there
                  {document.deadline ? " and see its deadline at a glance" : ""}.
                </p>
                <div className="save-offer-actions">
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => {
                      keepUpload(document.id);
                      setSaveOffers((current) => current.filter((id) => id !== document.id));
                    }}
                  >
                    Save to Documents
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setSaveOffers((current) => current.filter((id) => id !== document.id))}
                  >
                    No thanks
                  </button>
                </div>
              </div>
            </div>
          ))}
        {chatBusy && (
          <div className="chat-msg ai thinking">
            <EdelweissIcon thinking size={26} />
            <p className="chat-thinking">
              {chatStage === "reading" ? "Reading your document…" : "Checking official sources…"}
            </p>
          </div>
        )}
      </div>
      {messages.length === 0 && !chatBusy && (
        <div className="suggestions">
          <button type="button" onClick={() => sendChat("Can I work while studying?")}>
            Can I work while studying?
          </button>
          <button type="button" onClick={() => sendChat("Which insurance do I need?")}>
            Which insurance do I need?
          </button>
          <button type="button" onClick={() => sendChat("How do I register with my commune?")}>
            How do I register with my commune?
          </button>
        </div>
      )}
      {messages.length > 0 && !chatBusy && (
        <button className="chat-clear" type="button" onClick={clearChat}>
          Clear chat
        </button>
      )}
      {(attachedDocs.length > 0 || attaching || uploadError) && (
        <div className="chat-attachments">
          {attachedDocs.map((document) => (
            <span
              key={document.id}
              className={`chat-attachment ${document.status === "processing" ? "reading" : ""}`}
            >
              {document.filename}
              <em>
                {document.status === "processing"
                  ? "reading…"
                  : document.status === "ready"
                    ? "read"
                    : "couldn't read"}
              </em>
              <button
                type="button"
                aria-label={`Remove ${document.filename}`}
                title="Remove from this message"
                onClick={() => setAttachedIds((current) => current.filter((id) => id !== document.id))}
              >
                ×
              </button>
            </span>
          ))}
          {attaching && <span className="chat-attachment reading">Uploading…</span>}
          {uploadError && <span className="chat-attachment error">{uploadError}</span>}
        </div>
      )}
      <form
        className="assistant-input with-attach"
        onSubmit={(event) => {
          event.preventDefault();
          sendChat(chatInput);
        }}
      >
        <button
          type="button"
          className="attach-button"
          aria-label="Share a document"
          title={userId == null ? "Sign in to share documents" : "Share a document"}
          disabled={userId == null}
          onClick={() => chatFileInput.current?.click()}
        >
          <PaperclipIcon />
        </button>
        <input
          ref={chatFileInput}
          type="file"
          multiple
          hidden
          accept={DOCUMENT_ACCEPT}
          onChange={(event) => {
            if (event.target.files?.length) attachInChat(event.target.files);
            event.target.value = "";
          }}
        />
        <input
          aria-label="Ask a question"
          ref={chatTextInput}
          placeholder={attachedDocs.length > 0 ? "Ask about this document…" : "Ask about your move…"}
          value={chatInput}
          onChange={(event) => setChatInput(event.target.value)}
          disabled={chatBusy}
        />
        {chatBusy ? (
          // The keys make these two separate elements. As one reused element,
          // a click on Stop turned it into the submit button mid-click and
          // sent the question again.
          <button key="stop" type="button" aria-label="Stop the answer" title="Stop" onClick={stopChat}>
            <StopIcon />
          </button>
        ) : (
          <button
            key="send"
            type="submit"
            aria-label="Send question"
            disabled={(!chatInput.trim() && attachedIds.length === 0) || attaching}
          >
            <ArrowIcon />
          </button>
        )}
      </form>
      {chatModel === "bfh" ? (
        <p className="assistant-footnote external">
          BFH’s server · Not yet safe for personal data: leave out names, numbers and private documents
        </p>
      ) : (
        <p className="assistant-footnote">
          Local model on the developer’s server · Check details on the
          official source
        </p>
      )}
    </div>
  );
}
