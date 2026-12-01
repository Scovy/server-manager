/**
 * MainLayout regressions (app shell):
 * - one semantic nav tree serves both breakpoints (no duplicated nav)
 * - the mobile Menu button is a proper disclosure: expands and moves
 *   focus into the nav
 * - Escape closes the menu and restores focus to the trigger
 * - activating a destination closes the menu without losing focus
 *   (focus goes to the visible trigger, never to a hidden element)
 * - modified clicks (open in new tab) leave the menu open
 *
 * jsdom renders at a desktop width, so the Menu button's mobile-only
 * display is CSS-gated: its content-derived accessible name prunes
 * under display:none in jsdom even though real phones compute it from
 * the visible "Menu" text. Queries therefore pass `hidden: true`,
 * select the trigger by its aria-expanded disclosure state, and assert
 * the naming via the button's text.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import MainLayout from '../layouts/MainLayout';

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'ada' },
    signOut: vi.fn().mockResolvedValue(undefined),
  }),
}));

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <MainLayout />
    </MemoryRouter>,
  );
}

/** The disclosure trigger, selected by its aria-expanded state (see header). */
function menuButton(expanded: boolean) {
  return screen.getByRole('button', { expanded, hidden: true });
}

/** The named part of the trigger ("Menu" / "Close menu"). */
function menuLabel(menu: HTMLElement) {
  return within(menu).getByText(/^menu$/i);
}

describe('MainLayout shell', () => {
  it('renders one semantic nav tree with the grouped destinations', () => {
    renderLayout();

    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Services' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Containers' })).toBeInTheDocument();
  });

  it('Menu button expands the disclosure and moves focus into the nav', () => {
    renderLayout();

    const menu = menuButton(false);
    expect(menu).toHaveAttribute('aria-controls', 'app-nav-region');
    expect(menuLabel(menu)).toBeInTheDocument(); // named, not an icon-only button
    fireEvent.click(menu);

    expect(menuButton(true)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveFocus();
  });

  it('Escape closes the menu and returns focus to the Menu button', () => {
    renderLayout();

    fireEvent.click(menuButton(false)); // focus moved into the nav
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });

    const menu = menuButton(false);
    expect(menu).toHaveFocus();
  });

  it('activating a destination closes the menu without losing focus', () => {
    renderLayout();

    fireEvent.click(menuButton(false)); // disclosure open, focus inside the nav

    const containers = screen.getByRole('link', { name: 'Containers' });
    containers.focus();
    // keyboard activation path: a real browser turns Enter into a click
    fireEvent.keyDown(containers, { key: 'Enter' });
    fireEvent.click(containers);

    const menu = menuButton(false);
    expect(menu).toHaveFocus();
  });

  it('leaves the menu open for modified clicks (open in new tab)', () => {
    renderLayout();

    fireEvent.click(menuButton(false));

    const containers = screen.getByRole('link', { name: 'Containers' });
    fireEvent.click(containers, { ctrlKey: true });

    expect(menuButton(true)).toBeInTheDocument();
  });
});
