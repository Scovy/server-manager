import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Icon from '../components/Icon';
import type { IconName } from '../components/Icon';
import { useI18n } from '../i18n/LanguageProvider';
import { langNames, langs } from '../i18n/dictionary';
import type { Dictionary, Lang } from '../i18n/dictionary';
import './MainLayout.css';

/**
 * Main application layout: petrol rail (desktop) / masthead (mobile)
 * plus the light paper work area.
 *
 * - One semantic nav tree (`#app-nav-region` holds the single <nav>).
 *   Desktop shows it as a grouped left rail; ≤768px a named Menu button
 *   discloses it in flow (aria-expanded/aria-controls), closes after a
 *   selection — restoring focus to the visible trigger, never leaving it
 *   on a newly hidden element — and returns focus on Escape.
 *   Modified clicks (new tab) leave the disclosure open for the page
 *   the user stayed on.
 * - Desktop rail collapse collapses to icons (labels become
 *   visually-hidden, not display:none, so names survive).
 * - Active item: NavLink's aria-current="page" plus bold/underline —
 *   never color alone.
 */

interface NavItem {
  to: string;
  icon: IconName;
  label: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

/** Routes already localized below; other pages stay EN until their owners ship. */
const translatedPaths = ['/dashboard', '/settings'];

function navGroups(dict: Dictionary): NavGroup[] {
  return [
    {
      title: dict.navGroupOverview,
      items: [{ to: '/dashboard', icon: 'overview', label: dict.navDashboard }],
    },
    {
      title: dict.navGroupServices,
      items: [
        { to: '/containers', icon: 'containers', label: dict.navContainers },
        { to: '/marketplace', icon: 'marketplace', label: dict.navMarketplace },
      ],
    },
    {
      title: dict.navGroupInfrastructure,
      items: [
        { to: '/docker-resources', icon: 'storage', label: dict.navStorage },
        { to: '/domains', icon: 'domains', label: dict.navDomains },
      ],
    },
    {
      title: dict.navGroupAdministration,
      items: [
        { to: '/backup', icon: 'backup', label: dict.navBackup },
        { to: '/security', icon: 'security', label: dict.navSecurity },
        { to: '/settings', icon: 'settings', label: dict.navSettings },
      ],
    },
  ];
}

export default function MainLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { lang, dict, setLang } = useI18n();

  // Out-of-scope pages still render English: mark their content with
  // lang="en" while the document language is Polish (no attribute in EN).
  const scopedPath = translatedPaths.some((p) => pathname.startsWith(p));
  const foreignContentLang = lang === 'pl' && !scopedPath ? 'en' : undefined;

  // Disclosure opens with focus inside the nav (Baseline disclosure menu);
  // the Menu button only exists on mobile, so this never fires on desktop.
  useEffect(() => {
    if (!menuOpen) return;
    navRef.current?.querySelector<HTMLElement>('a')?.focus();
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
    menuBtnRef.current?.focus();
  }

  function handleNavLinkActivate(event: ReactMouseEvent<HTMLAnchorElement>) {
    // Modified clicks open a new tab/window without in-page navigation;
    // keep the disclosure open for the page the user stayed on.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    closeMenu();
  }

  function handleRailKeyDown(event: ReactKeyboardEvent) {
    if (event.key === 'Escape' && menuOpen) {
      event.preventDefault();
      closeMenu();
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate('/login', { replace: true });
  }

  return (
    <div className={collapsed ? 'layout layout--collapsed' : 'layout'}>
      <a className="skip-link" href="#main-content">
        {dict.navSkip}
      </a>

      <aside
        className={`rail${menuOpen ? ' rail--menu-open' : ''}`}
        onKeyDown={handleRailKeyDown}
      >
        <div className="rail__masthead">
          <span className="rail__brand">
            <Icon name="homelab" size={24} />
            <span className="rail__brand-text">Homelab</span>
          </span>
          <button
            type="button"
            ref={menuBtnRef}
            className="rail__menu-btn"
            aria-expanded={menuOpen}
            aria-controls="app-nav-region"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Icon name="menu" />
            <span>{menuOpen ? dict.navCloseMenu : dict.navMenu}</span>
          </button>
          <button
            type="button"
            className="rail__collapse-btn"
            onClick={() => setCollapsed((isCollapsed) => !isCollapsed)}
            aria-label={collapsed ? dict.navExpand : dict.navCollapse}
            title={collapsed ? dict.navExpand : dict.navCollapse}
          >
            <Icon name={collapsed ? 'expand' : 'collapse'} />
          </button>
        </div>

        <div id="app-nav-region" className="rail__body">
          <nav className="rail__nav" aria-label={dict.navPrimary} ref={navRef}>
            {navGroups(dict).map((group) => (
              <div className="rail__group" key={group.title}>
                <h2 className="rail__group-title">{group.title}</h2>
                <ul className="rail__list">
                  {group.items.map((item) => (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        title={collapsed ? item.label : undefined}
                        className={({ isActive }) =>
                          isActive ? 'rail__link rail__link--active' : 'rail__link'
                        }
                        onClick={handleNavLinkActivate}
                      >
                        <Icon name={item.icon} />
                        <span className="rail__label">{item.label}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div className="rail__footer">
            <div className="rail__lang">
              {/* Autonyms only — each language names itself. */}
              <label className="rail__lang-label" htmlFor="app-language">
                {dict.navLanguage}
              </label>
              <select
                id="app-language"
                className="rail__lang-select"
                value={lang}
                onChange={(event) => setLang(event.target.value as Lang)}
              >
                {langs.map((l) => (
                  <option key={l} value={l}>
                    {langNames[l]}
                  </option>
                ))}
              </select>
            </div>
            {user && (
              <p className="rail__user">
                {dict.navSignedInAs} <span className="rail__user-name">{user.username}</span>
              </p>
            )}
            <button type="button" className="rail__signout" onClick={() => void handleSignOut()}>
              <Icon name="signout" />
              <span className="rail__signout-label">{dict.navSignOut}</span>
            </button>
            <p className="rail__issue">v0.1.0</p>
          </div>
        </div>
      </aside>

      <main id="main-content" tabIndex={-1} className="content">
        <div className="content__inner animate-fade-in" lang={foreignContentLang}>
          <Outlet />
        </div>
      </main>
    </div>
  );
}
