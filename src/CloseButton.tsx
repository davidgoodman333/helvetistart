/** The drawers' and dialogs' close button: an × with an accessible name. */
export default function CloseButton({ onClick, className = "" }: { onClick: () => void; className?: string }) {
  return (
    <button aria-label="Close" className={`close-button ${className}`} title="Close" type="button" onClick={onClick}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20">
        <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" />
      </svg>
    </button>
  );
}
