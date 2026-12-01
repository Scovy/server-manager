import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Settings from './Settings';

describe('Settings page', () => {
  it('indexes the configuration surfaces that exist today', () => {
    render(
      <MemoryRouter>
        <Settings />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();

    const securityLink = screen.getByRole('link', { name: /two-factor authentication/i });
    expect(securityLink).toHaveAttribute('href', '/security');

    const alertsLink = screen.getByRole('link', { name: /alert thresholds and webhooks/i });
    expect(alertsLink).toHaveAttribute('href', '/dashboard#alerts');
  });
});
