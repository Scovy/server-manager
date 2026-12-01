import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Login from './Login';

const authMocks = vi.hoisted(() => ({
  establishSession: vi.fn(),
  signOut: vi.fn(),
  reloadSession: vi.fn(),
}));

const apiMocks = vi.hoisted(() => ({
  login: vi.fn(),
}));

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    establishSession: authMocks.establishSession,
    signOut: authMocks.signOut,
    reloadSession: authMocks.reloadSession,
  }),
}));

vi.mock('../api/authApi', () => ({
  login: apiMocks.login,
}));

describe('Login page', () => {
  beforeEach(() => {
    apiMocks.login.mockReset();
    authMocks.establishSession.mockReset();
    navigateMock.mockReset();
  });

  it('reveals the two-factor step with a live notice when the backend requires 2FA', async () => {
    apiMocks.login.mockResolvedValue({
      status: '2fa_required',
      message: 'Two-factor code required.',
    });

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/^username$/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('status')).toHaveTextContent('Two-factor code required.');
    expect(screen.getByLabelText(/two-factor code/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /verify 2fa/i })).toBeInTheDocument();
  });

  it('sends the TOTP code on the second attempt and establishes the session', async () => {
    const session = {
      status: 'ok',
      access_token: 'token-456',
      token_type: 'bearer',
      expires_in: 900,
      user: {
        id: 1,
        username: 'admin',
        role: 'admin',
        two_factor_enabled: true,
      },
    };
    apiMocks.login
      .mockResolvedValueOnce({ status: '2fa_required', message: 'Two-factor code required.' })
      .mockResolvedValueOnce(session);

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText(/^username$/i), { target: { value: 'admin' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    const codeField = await screen.findByLabelText(/two-factor code/i);
    fireEvent.change(codeField, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: /verify 2fa/i }));

    await waitFor(() => {
      expect(apiMocks.login).toHaveBeenLastCalledWith({
        username: 'admin',
        password: 'password123',
        totp_code: '123456',
      });
    });
    expect(authMocks.establishSession).toHaveBeenCalledWith(session);
    expect(navigateMock).toHaveBeenCalledWith('/dashboard', { replace: true });
  });
});
