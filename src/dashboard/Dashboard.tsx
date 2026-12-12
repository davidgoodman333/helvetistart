// The dashboard: the header, the navigation, the main views ("My path",
// Documents, "How it works") and the drawers (the chat, documents, the profile,
// the questionnaire, the email draft). It holds their state, so nothing is lost
// when a drawer closes or another view opens:
//   - "My path": useRoute.ts (its state) and PlanView.tsx (the screen);
//   - the chat: useChat.ts (its state) and AssistantDrawer.tsx (the drawer);
//   - the email draft: EmailDraft.tsx.

import { useEffect, useMemo, useRef, useState } from "react";
import { clearSession, getKbStatus, Plan, SiteSession, UploadedDocument } from "../lib/api";
import CloseButton from "../ui/CloseButton";
import DocumentDropzone from "../documents/DocumentDropzone";
import DocumentRow from "../documents/DocumentRow";
import { byDeadline, DOCUMENTS_INTRO, URGENCY_LEGEND } from "../documents/documents";
import { useDocuments } from "../documents/useDocuments";
import Feedback from "../feedback/Feedback";
import HowItWorks from "../how-it-works/HowItWorks";
import { formatDay } from "../lib/format";
import { Profile } from "../lib/profile";
import { useWideScreen, View, VIEW_URLS, viewFromAddress } from "../lib/views";
import Presence, { EXIT_MS } from "../ui/Presence";
import ProfilePanel, { initialsOf } from "../profile/ProfilePanel";
import AppHeader, { NavItem } from "../ui/AppHeader";
import { EdelweissIcon, NavIcon } from "../ui/icons";
import { useExpandable } from "../ui/useExpandable";
import AssistantDrawer from "./AssistantDrawer";
import EmailDraft from "./EmailDraft";
import PlanView from "./PlanView";
import { useChat } from "./useChat";
import { useRoute } from "./useRoute";

export default function Dashboard({
  profile,
  plan,
  userId,
  onReset,
  onLogout,
  onDeleteAccount,
  onSaveProfile,
  onRebuildPlan,
  onRetryPlan,
  updatingPlan,
  planProblem,
  onDismissProblem,
  site,
}: {
  profile: Profile;
  plan: Plan | null;
  userId: number | null;
  onReset: () => void;
  onLogout: () => void;
  onDeleteAccount: () => Promise<void>;
  onSaveProfile: (draft: Profile) => Promise<void>;
  onRebuildPlan: () => void;
  onRetryPlan: () => void;
  /** A profile update is rebuilding the plan: the skiing animation covers the route. */
  updatingPlan: boolean;
  /** Why the plan couldn't be updated (the old plan is still shown). */
  planProblem: string | null;
  onDismissProblem: () => void;
  site: SiteSession;
}) {
  // The plan's stops, which are done, and the rest of "My path" (useRoute.ts).
  const route = useRoute({ plan, userId, profile });
  const { stops, completed, selectedTask, arrivalText } = route;

  // Stops and documents open on hover (mouse) or tap, the same way.

  const { expanded: expandedDocument, rowProps: documentRowProps } = useExpandable<number>();
  const [showEmail, setShowEmail] = useState(false);
  const [showAssistant, setShowAssistant] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);

  const [showDocuments, setShowDocuments] = useState(false);
  // The questionnaire (src/feedback/Feedback.tsx), for testers and the team.
  const [showFeedback, setShowFeedback] = useState(false);

  // One drawer at a time; "My path" closes them all.
  function openDrawer(drawer: "assistant" | "profile" | "documents" | "feedback" | null) {
    setShowAssistant(drawer === "assistant");
    setShowProfile(drawer === "profile");
    setShowDocuments(drawer === "documents");
    setShowFeedback(drawer === "feedback");
  }
  const openAssistant = () => openDrawer("assistant");
  const anyDrawerOpen = showAssistant || showProfile || showDocuments || showFeedback;

  // The main area shows the plan ("My path"), "How HelvetiStart works" or (on
  // wide screens) Documents, each at its own address, so the browser's back
  // button and a reload keep it.
  const [view, setView] = useState<View>(viewFromAddress);
  useEffect(() => {
    const onHistory = () => setView(viewFromAddress());
    window.addEventListener("popstate", onHistory);
    return () => {
      window.removeEventListener("popstate", onHistory);
      // Leaving the dashboard (log out): the address goes back to the start.
      if (viewFromAddress() !== "path") window.history.replaceState(null, "", import.meta.env.BASE_URL);
    };
  }, []);
  function showView(next: View, section = "") {
    openDrawer(null);
    const url = `${VIEW_URLS[next]}${section ? `#${section}` : ""}`;
    if (`${window.location.pathname}${window.location.hash}` !== url) window.history.pushState(null, "", url);
    if (next === view && section) document.getElementById(section)?.scrollIntoView();
    else if (!section) window.scrollTo(0, 0);
    setView(next);
  }

  // Documents: a page on wide screens, a drawer otherwise. Crossing the width
  // (a resized window, a link opened on a phone) moves it to the other form.
  const wide = useWideScreen();
  const openDocuments = () => (wide ? showView("documents") : openDrawer("documents"));
  useEffect(() => {
    if (!wide && view === "documents") {
      window.history.replaceState(null, "", VIEW_URLS.path);
      setView("path");
      openDrawer("documents");
    } else if (wide && showDocuments) {
      showView("documents");
    }
    // showView and openDrawer only set state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wide, view, showDocuments]);

  const activeNav = showAssistant
    ? "assistant"
    : showProfile
      ? "profile"
      : showDocuments
        ? "documents"
        : showFeedback
          ? "feedback"
          : view;

  // The "Ask HelvetiStart" button in the title scrolls away with the page; once
  // it's out of view, the same button floats at the bottom of the screen.
  const titleAskButton = useRef<HTMLButtonElement>(null);
  const [titleAskVisible, setTitleAskVisible] = useState(true);
  useEffect(() => {
    const button = titleAskButton.current;
    if (!button || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setTitleAskVisible(entry.isIntersecting), {
      // The fixed header covers the top 72px of the page.
      rootMargin: "-72px 0px 0px 0px",
    });
    observer.observe(button);
    return () => observer.disconnect();
    // Each view has its own copy of the button.
  }, [view]);

  // When the knowledge base was last checked against the official sources.
  const [sourcesChecked, setSourcesChecked] = useState<string | null>(null);
  useEffect(() => {
    getKbStatus()
      .then((status) => setSourcesChecked(status.lastChecked))
      .catch(() => setSourcesChecked(null));
  }, []);

  // Uploaded documents: the Documents section's, and the ones shared in the chat.
  const {
    documents: uploads,
    upload,
    remove: removeUpload,
    keep: keepUpload,
    merge: mergeUploads,
    uploadError,
  } = useDocuments(userId, () => {});

  // The Documents section lists the files the student chose to keep there.
  const savedDocs = useMemo(() => uploads.filter((document) => document.saved).sort(byDeadline), [uploads]);

  // "Ask HelvetiStart" (useChat.ts). Its state lives here, in the dashboard, so
  // the conversation stays while the drawer is closed.
  const chat = useChat({ userId, profile, site, stops, completed, uploads, upload, mergeUploads });
  const { setAttachedIds, chatTextInput } = chat;

  // "Ask about it": the chat opens with the document attached, and the student
  // asks their own question; it is sent together with the document.
  function askAboutDocument(document: UploadedDocument) {
    openDrawer("assistant");
    setAttachedIds((current) => (current.includes(document.id) ? current : [...current, document.id]));
    // Once the drawer is open.
    window.setTimeout(() => chatTextInput.current?.focus(), EXIT_MS);
  }

  const firstName = profile.firstName.trim();

  // The email draft, built from the student's own answers.
  const emailParagraphs = [
    "Dear Sir or Madam,",
    [
      firstName ? `My name is ${firstName} and I am` : "I am",
      `an incoming ${profile.degree.toLowerCase()} student at ${profile.university}.`,
      arrivalText && `I plan to arrive in Bern on ${arrivalText}.`,
    ]
      .filter(Boolean)
      .join(" "),
    `I'm writing to confirm the required documents and next steps for ${selectedTask.title.toLowerCase()}. Could you please let me know if I need to book an appointment in advance?`,
    `Kind regards,${firstName ? `\n${firstName}` : ""}`,
  ];

  // Documents, shown as a page on wide screens and as a drawer otherwise.
  const documentsUpload = (
    <>
      <DocumentDropzone onFiles={(files) => upload(files)} disabled={userId == null} />
      {userId == null && <p className="document-note error">Sign in to upload documents.</p>}
      {uploadError && <p className="document-note error">{uploadError}</p>}
    </>
  );
  const documentsList = savedDocs.length > 0 && (
    <>
      <ul className="urgency-legend" aria-label="Colours show how soon a document is due">
        {URGENCY_LEGEND.map(([urgency, label]) => (
          <li key={urgency} className={`urgency-${urgency}`}>
            {label}
          </li>
        ))}
      </ul>
      <ul className="document-rows">
        {savedDocs.map((document) => (
          <DocumentRow
            key={document.id}
            document={document}
            expanded={expandedDocument === document.id}
            rowProps={documentRowProps(document.id)}
            onAsk={() => askAboutDocument(document)}
            onDelete={() => removeUpload(document.id)}
          />
        ))}
      </ul>
    </>
  );
  const askButton = (
    <button ref={titleAskButton} className="assistant-button" type="button" onClick={openAssistant}>
      <EdelweissIcon />
      Ask HelvetiStart
    </button>
  );

  // The navigation: in the sidebar on wide screens, in the header's menu otherwise.
  const nav: NavItem[] = [
    {
      id: "path",
      label: "My path",
      icon: "nav-pixel",
      active: activeNav === "path",
      onClick: () => showView("path"),
    },
    {
      id: "assistant",
      label: "Ask HelvetiStart",
      icon: "edelweiss",
      active: activeNav === "assistant",
      onClick: openAssistant,
    },
    {
      id: "documents",
      label: "Documents",
      icon: "nav-lines",
      active: activeNav === "documents",
      onClick: openDocuments,
    },
    {
      id: "how",
      label: "How it works",
      icon: "nav-how",
      active: activeNav === "how",
      onClick: () => showView("how"),
    },
    // The user test's questionnaire (src/feedback/Feedback.tsx), as in Flatty.
    {
      id: "feedback",
      label: "Feedback",
      icon: "nav-feedback",
      active: activeNav === "feedback",
      onClick: () => openDrawer("feedback"),
    },
  ];
  // Online test (server/src/site_gate.ts): forget the tester code, or the
  // developer password, on this device. The saved login goes too, so the next
  // person on a shared device starts fresh.
  const sessionInfo = site.tester ? (
    <div className="site-session">
      <p>User test</p>
      <strong>Session {site.tester.id}</strong>
      <a href="/__gate/logout" onClick={() => clearSession()}>
        End test session
      </a>
    </div>
  ) : site.developer ? (
    <div className="site-session">
      <a href="/__gate/logout" onClick={() => clearSession()}>
        Lock site
      </a>
    </div>
  ) : null;
  const sourcesInfo = (
    <>
      {sessionInfo}
      <p>Sources last checked</p>
      <strong>{sourcesChecked ? formatDay(sourcesChecked) : "—"}</strong>
      <details className="verify-info">
        <summary>How we verify information</summary>
        <p>
          Answers come only from official federal, Canton of Bern and City of Bern pages, fetched from an approved list
          of sites, and from BFH Business School’s own handbook and information sheets for incoming students. Which
          steps you get, which forms and BFH’s deadlines are decided by fixed rules; the AI only explains them. Any
          figure the AI writes must appear in the sources, and pages are re-checked so changes get noticed. Always
          confirm on the linked official source.
        </p>
      </details>
    </>
  );

  return (
    <main className="dashboard-shell">
      <AppHeader
        compact
        onReset={onReset}
        // Pressing "My profile" again closes it.
        onOpenProfile={() => openDrawer(showProfile ? null : "profile")}
        // The menu drops down over the section that is open; only "My profile" closes.
        onMenuButton={() => showProfile && openDrawer(null)}
        profileActive={showProfile}
        initials={initialsOf(profile.firstName)}
        nav={nav}
        menuFooter={sourcesInfo}
      />
      <div className="dashboard-layout">
        <aside className="sidebar">
          <nav aria-label="Main">
            {nav.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${item.active ? "active" : ""}`}
                type="button"
                onClick={item.onClick}
              >
                <NavIcon icon={item.icon} /> {item.label}
              </button>
            ))}
          </nav>
          <div className="sidebar-bottom">{sourcesInfo}</div>
        </aside>

        {view === "how" ? (
          <section className="dashboard-main how-main">
            <HowItWorks embedded askButton={askButton} />
          </section>
        ) : view === "documents" ? (
          <section className="dashboard-main documents-main">
            <div className="dashboard-title">
              <div>
                <h1>Documents</h1>
                <p>{DOCUMENTS_INTRO}</p>
              </div>
              {askButton}
            </div>
            <div className="documents-page">
              <div className="documents-page-upload">{documentsUpload}</div>
              <div className="documents-page-list">
                {documentsList || (
                  <p className="documents-empty">
                    No documents yet. Upload one, or share one in the chat and keep it here.
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <PlanView
            route={route}
            profile={profile}
            plan={plan}
            firstName={firstName}
            askButton={askButton}
            planProblem={planProblem}
            onRetryPlan={onRetryPlan}
            onDismissProblem={onDismissProblem}
            updatingPlan={updatingPlan}
            setShowEmail={setShowEmail}
          />
        )}
      </div>

      {/* The user test's questionnaire, opened from the sidebar or the menu. */}
      <Presence show={showFeedback}>
        {() => <Feedback tester={site.tester} onClose={() => openDrawer(null)} />}
      </Presence>

      {/* The same button, kept in reach once the title has scrolled away (always on phones). */}
      <button
        className={`assistant-fab ${
          !titleAskVisible && !anyDrawerOpen ? "visible" : ""
        } ${anyDrawerOpen ? "hidden" : ""}`}
        type="button"
        onClick={openAssistant}
        aria-label="Ask HelvetiStart"
        tabIndex={!titleAskVisible && !anyDrawerOpen ? 0 : -1}
      >
        <EdelweissIcon />
        <span>Ask HelvetiStart</span>
      </button>

      <Presence show={showEmail}>
        {() => (
          <EmailDraft
            selectedTask={selectedTask}
            emailParagraphs={emailParagraphs}
            emailCopied={emailCopied}
            setEmailCopied={setEmailCopied}
            setShowEmail={setShowEmail}
          />
        )}
      </Presence>

      <Presence show={showAssistant}>
        {() => (
          <AssistantDrawer
            chat={chat}
            site={site}
            firstName={firstName}
            userId={userId}
            uploadError={uploadError}
            keepUpload={keepUpload}
            setShowAssistant={setShowAssistant}
            showView={showView}
          />
        )}
      </Presence>

      <Presence show={showDocuments && !wide}>
        {() => (
          <div className="assistant-drawer documents-drawer">
            <div className="drawer-heading">
              <div>
                <p className="eyebrow">Translate and understand</p>
                <h2>Documents</h2>
              </div>
              <CloseButton onClick={() => openDrawer(null)} />
            </div>
            <section className="documents-section">
              <p className="profile-intro">{DOCUMENTS_INTRO}</p>
              {documentsUpload}
              {documentsList}
            </section>
          </div>
        )}
      </Presence>

      <Presence show={showProfile}>
        {() => (
          <ProfilePanel
            profile={profile}
            userId={userId}
            onClose={() => setShowProfile(false)}
            onLogout={site.tester ? undefined : onLogout}
            onDeleteAccount={site.tester ? undefined : onDeleteAccount}
            onSave={onSaveProfile}
            onRebuildPlan={() => {
              // Close the drawer so the student sees their plan being redone.
              openDrawer(null);
              onRebuildPlan();
            }}
          />
        )}
      </Presence>
    </main>
  );
}
