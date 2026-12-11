// The header: the logo, "My profile", and the menu that replaces the sidebar on smaller screens.

import { useEffect, useState } from "react";
import Presence from "./Presence";
import SwissMark from "./SwissMark";
import { BurgerIcon, NavIcon } from "./icons";

/** One entry of the dashboard's navigation (the sidebar, or the menu on smaller screens). */
export type NavItem = {
  id: string;
  label: string;
  icon: string;
  active: boolean;
  onClick: () => void;
};

export default function AppHeader({
  compact = false,
  onReset,
  onOpenProfile,
  profileActive = false,
  initials = "",
  nav = [],
  menuFooter,
  onMenuButton,
}: {
  compact?: boolean;
  onReset?: () => void;
  onOpenProfile?: () => void;
  profileActive?: boolean;
  initials?: string;
  nav?: NavItem[];
  /** Shown in the menu that replaces the sidebar on smaller screens. */
  menuFooter?: React.ReactNode;
  /** Called when the menu button is pressed (the dashboard closes its drawers). */
  onMenuButton?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);

  // The menu closes with Escape, as a dropdown should.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <header className={`app-header ${compact ? "compact" : ""}`}>
      <button className="brand" onClick={onReset} type="button" aria-label="Start over">
        <SwissMark dark />
        <span>HelvetiStart</span>
      </button>
      {compact && (
        <div className="header-actions">
          <button
            className={`profile-button ${profileActive ? "active" : ""}`}
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onOpenProfile?.();
            }}
          >
            <span className="profile-initials" aria-hidden="true">
              {initials || "Me"}
            </span>
            My profile
          </button>
          {nav.length > 0 && (
            <button
              className="burger-button"
              type="button"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="app-menu"
              onClick={() => {
                onMenuButton?.();
                setMenuOpen((open) => !open);
              }}
            >
              <BurgerIcon open={menuOpen} />
            </button>
          )}
        </div>
      )}
      <Presence show={compact && menuOpen}>
        {() => (
          <>
            <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
            <nav className="app-menu" id="app-menu" aria-label="Main">
              {nav.map((item) => (
                <button
                  key={item.id}
                  className={`nav-item ${item.active ? "active" : ""}`}
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    item.onClick();
                  }}
                >
                  <NavIcon icon={item.icon} /> {item.label}
                </button>
              ))}
              {menuFooter && <div className="app-menu-footer">{menuFooter}</div>}
            </nav>
          </>
        )}
      </Presence>
    </header>
  );
}
