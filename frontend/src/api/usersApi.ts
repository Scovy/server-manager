import { requestJson } from './client';

export interface UserItem {
  id: number;
  username: string;
  role: 'admin' | 'viewer' | string;
  two_factor_enabled: boolean;
  recovery_codes_remaining: number;
  created_at: string;
}

export async function fetchUsers(): Promise<UserItem[]> {
  return requestJson<UserItem[]>('/api/users', undefined, 'Failed to load users');
}

export async function createUser(payload: {
  username: string;
  password: string;
  role: 'admin' | 'viewer';
}): Promise<UserItem> {
  return requestJson<UserItem>(
    '/api/users',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to create user',
  );
}

export async function updateUser(
  userId: number,
  payload: { role?: 'admin' | 'viewer'; password?: string; reset_2fa?: boolean },
): Promise<UserItem> {
  return requestJson<UserItem>(
    `/api/users/${userId}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    'Failed to update user',
  );
}

export async function deleteUser(userId: number): Promise<void> {
  await requestJson<{ status: string }>(
    `/api/users/${userId}`,
    { method: 'DELETE' },
    'Failed to delete user',
  );
}
