// The app's small icons.

export function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <path d="M3 10h13M11 5l5 5-5 5" />
    </svg>
  );
}

export function ChevronIcon() {
  return (
    <svg className="chevron-icon" aria-hidden="true" viewBox="0 0 20 20">
      <path d="M6 8l4 4 4-4" />
    </svg>
  );
}

export function StopIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20">
      <rect x="5" y="5" width="10" height="10" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PaperclipIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l7.9-7.9"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MatterhornOutline() {
  return (
    <svg aria-hidden="true" className="matterhorn-outline" viewBox="0 0 760 620" preserveAspectRatio="xMidYMax meet">
      <path d="M28 570L116 526L174 470L232 436L276 364L320 324L350 252L374 218L396 128L423 57L450 166L476 228L503 260L530 336L574 388L608 462L656 503L733 552" />
      <path d="M174 470L260 474L320 412L350 252L388 308L423 57L450 166L428 246L476 228L456 326L530 336L496 400L608 462" />
      <path d="M320 412L372 390L407 332L456 326" />
      <path className="snow-line" d="M350 252L388 308L407 272L428 246L450 166" />
      <path className="ground-line" d="M10 570H214L242 558H508L548 570H750" />
      <g className="mountain-pixels">
        <rect x="91" y="510" width="8" height="8" />
        <rect x="551" y="420" width="8" height="8" />
        <rect x="620" y="494" width="8" height="8" />
        <rect x="243" y="420" width="8" height="8" />
      </g>
    </svg>
  );
}

/**
 * The assistant's mark: an edelweiss. While the assistant is thinking, the
 * flower turns and closes a little, then opens again.
 */
export function EdelweissIcon({ thinking = false, size = 22 }: { thinking?: boolean; size?: number }) {
  // Edelweiss bracts are uneven: four long ones and four shorter ones between them.
  const petal = (length: number) =>
    `M16 16C${16 - length * 0.2} ${16 - length * 0.3} ${16 - length * 0.17} ${16 - length * 0.75} 16 ${16 - length}` +
    `C${16 + length * 0.17} ${16 - length * 0.75} ${16 + length * 0.2} ${16 - length * 0.3} 16 16Z`;
  return (
    <svg
      aria-hidden="true"
      className={`edelweiss ${thinking ? "thinking" : ""}`}
      height={size}
      viewBox="0 0 32 32"
      width={size}
    >
      <g className="edelweiss-petals">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle, i) => (
          <path d={petal(i % 2 === 0 ? 13.5 : 10)} key={angle} transform={`rotate(${angle} 16 16)`} />
        ))}
      </g>
      <g className="edelweiss-heart">
        <circle cx="16" cy="16" r="2.3" />
        <circle cx="13.3" cy="14.6" r="1.6" />
        <circle cx="18.7" cy="14.6" r="1.6" />
        <circle cx="14.1" cy="18.4" r="1.6" />
        <circle cx="17.9" cy="18.4" r="1.6" />
      </g>
    </svg>
  );
}

export function BurgerIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" className={`burger-icon ${open ? "open" : ""}`} viewBox="0 0 20 20" width="20" height="20">
      <path className="burger-top" d="M2 5h16" />
      <path className="burger-middle" d="M2 10h16" />
      <path className="burger-bottom" d="M2 15h16" />
    </svg>
  );
}

export function NavIcon({ icon }: { icon: string }) {
  return icon === "edelweiss" ? (
    <span className="nav-icon">
      <EdelweissIcon size={16} />
    </span>
  ) : (
    <span className={`nav-icon ${icon}`} />
  );
}

export function LogoutIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16">
      <path
        d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.8"
      />
    </svg>
  );
}
