// "My profile": the saved answers, changing them, and logging out.

import { FormEvent, useContext, useEffect, useRef, useState } from "react";
import { getProfileDetails } from "../lib/api";
import CloseButton from "../ui/CloseButton";
import { AiHost } from "../lib/aiHost";
import { ARRIVAL_IN_PAST, mergeProfile, OPTIONS, Profile, todayIso, withAnswer } from "../lib/profile";
import { useCitizenship } from "../lib/useCitizenship";
import { ArrowIcon, LogoutIcon } from "../ui/icons";
import Options from "../ui/Options";

export function initialsOf(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

/**
 * "My profile": shows what HelvetiStart has stored for the student (loaded from the
 * server, not just this browser), how their citizenship was classified, and
 * lets them correct it and rebuild their plan.
 */
export default function ProfilePanel({
  profile,
  userId,
  onClose,
  onSave,
  onRebuildPlan,
  onLogout,
  onDeleteAccount,
  /** Absent in the user test, where "End test session" does it. */
}: {
  profile: Profile;
  userId: number | null;
  onClose: () => void;
  onLogout?: () => void;
  onDeleteAccount?: () => Promise<void>;
  onSave: (draft: Profile) => Promise<void>;
  onRebuildPlan: () => void;
}) {
  const { bfhChat } = useContext(AiHost);
  const [draft, setDraft] = useState<Profile>(profile);
  const [stored, setStored] = useState<"loading" | "ok" | "unavailable">("loading");
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<"saved" | "error" | "past" | null>(null);
  const citizenship = useCitizenship(draft.nationality);
  const updateButton = useRef<HTMLButtonElement>(null);

  // After a save, bring "Update my plan" into view and focus it.
  useEffect(() => {
    if (saveResult !== "saved") return;
    updateButton.current?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
    updateButton.current?.focus({ preventScroll: true });
  }, [saveResult]);

  useEffect(() => {
    if (userId == null) {
      setStored("unavailable");
      return;
    }
    getProfileDetails(userId)
      .then((details) => {
        if (details) setDraft((current) => mergeProfile(current, details.profile));
        setStored(details ? "ok" : "unavailable");
      })
      .catch(() => setStored("unavailable"));
  }, [userId]);

  // The citizenship group is derived on the server, so it doesn't count as an edit.
  const dirty = (Object.keys(draft) as (keyof Profile)[]).some(
    (key) => key !== "status" && draft[key] !== profile[key],
  );

  function set(field: keyof Profile, value: string) {
    setDraft((current) => withAnswer(current, field, value));
    setSaveResult(null);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (draft.arrival < todayIso()) {
      setSaveResult("past");
      return;
    }
    setSaving(true);
    try {
      await onSave(draft);
      setSaveResult("saved");
    } catch {
      setSaveResult("error");
    } finally {
      setSaving(false);
    }
  }

  const select = (field: keyof typeof OPTIONS) => (
    <select value={draft[field]} onChange={(event) => set(field, event.target.value)}>
      <Options field={field} />
    </select>
  );

  return (
    <div className="assistant-drawer profile-drawer">
      <div className="drawer-heading">
        <h2>My profile</h2>
        <CloseButton onClick={onClose} />
      </div>

      <p className="profile-intro">
        {stored === "ok"
          ? `These are the details saved for your account. Only HelvetiStart's AI uses them: on HelvetiStart's own server${bfhChat ? ", or on BFH's server for chat questions you send there" : ""}.`
          : stored === "loading"
            ? "Loading your saved details…"
            : "Couldn't load your saved details — showing what this browser remembers."}
      </p>

      <form className="profile-form" onSubmit={save}>
        <div className="profile-citizenship">
          <span>Citizenship group</span>
          <strong>{citizenship?.group ?? draft.status}</strong>
          {citizenship?.country && <em>Detected country: {citizenship.country}</em>}
        </div>

        <label>
          Email
          <input value={draft.email} disabled />
        </label>
        <div className="two-columns">
          <label>
            First name
            <input value={draft.firstName} onChange={(event) => set("firstName", event.target.value)} />
          </label>
          <label>
            Age
            <input
              type="number"
              min="16"
              max="99"
              value={draft.age}
              onChange={(event) => set("age", event.target.value)}
            />
          </label>
        </div>
        <label>
          Citizenship (as on your passport)
          <input value={draft.nationality} onChange={(event) => set("nationality", event.target.value)} />
        </label>
        <div className="fixed-field">
          <span>University</span>
          <strong>BFH Business School, Bern</strong>
        </div>
        <label>
          Type of stay
          {select("degree")}
        </label>
        <div className="two-columns even">
          <label>
            Where will you live?
            {select("municipality")}
          </label>
          <label>
            Length of stay
            {select("stayLength")}
          </label>
        </div>
        <div className="two-columns even">
          <label>
            Arrival date
            <input
              type="date"
              required
              min={todayIso()}
              value={draft.arrival}
              onChange={(event) => set("arrival", event.target.value)}
            />
          </label>
          <label>
            Accommodation
            {select("housingStatus")}
          </label>
        </div>
        <div className="two-columns even">
          <label>
            Work in Switzerland?
            {select("plansToWork")}
          </label>
          <label>
            Current health insurance
            {select("healthCoverage")}
          </label>
        </div>

        {saveResult === "error" && <p className="form-error">Couldn't save your changes. Is the backend running?</p>}
        {saveResult === "past" && <p className="form-error">{ARRIVAL_IN_PAST}</p>}
        {saveResult === "saved" && !dirty && (
          <div className="plan-note">
            <strong>Details saved</strong>
            <p>Your plan still uses your previous answers. Update it to use the new ones.</p>
          </div>
        )}
        {/* Once saved, the next step is updating the plan: the same button leads there. */}
        {saveResult === "saved" && !dirty ? (
          <button ref={updateButton} className="primary-button" type="button" onClick={onRebuildPlan}>
            Update my plan <ArrowIcon />
          </button>
        ) : (
          <button className="primary-button" type="submit" disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        )}
      </form>
      {onLogout && (
        <button className="logout-button" type="button" onClick={onLogout}>
          <LogoutIcon /> Log out
        </button>
      )}
      {onDeleteAccount && <DeleteAccount onDelete={onDeleteAccount} />}
    </div>
  );
}

/**
 * "Delete my account", below "Log out": asks once, then deletes the account and
 * everything stored with it (profile, plan progress, chat, documents).
 */
function DeleteAccount({ onDelete }: { onDelete: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  if (!asking) {
    return (
      <button className="delete-account-link" type="button" onClick={() => setAsking(true)}>
        Delete my account
      </button>
    );
  }
  return (
    <div className="delete-account" role="alertdialog" aria-labelledby="delete-account-title">
      <p id="delete-account-title">
        <strong>Delete your account?</strong> Your profile, plan progress, chat and documents are deleted from
        HelvetiStart for good. This can't be undone.
      </p>
      {failed && <p className="delete-account-error">That didn't work. Please try again.</p>}
      <div className="delete-account-actions">
        <button
          className="delete-account-confirm"
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setFailed(false);
            try {
              await onDelete();
            } catch {
              setFailed(true);
              setBusy(false);
            }
          }}
        >
          {busy ? "Deleting…" : "Delete for good"}
        </button>
        <button className="delete-account-cancel" type="button" disabled={busy} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
