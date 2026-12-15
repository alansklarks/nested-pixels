import { UnauthorizedException } from '@nestjs/common';
import type { PasswordHasher, TokenService } from '@nestjs/authentication';
import { describe, expect, it, vi } from 'vitest';
import type { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';

const user = {
  id: 'user-1',
  email: 'alice@example.com',
  username: 'alice',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function setup(options: {
  credentials?: { user: typeof user; passwordHash: string } | null;
  needsRehash?: boolean;
  passwordValid?: boolean;
}) {
  const users = {
    create: vi.fn().mockResolvedValue(user),
    findCredentials: vi.fn().mockResolvedValue(options.credentials ?? null),
    updatePasswordHash: vi.fn().mockResolvedValue(undefined),
  };
  const passwords = {
    hash: vi.fn().mockResolvedValue('hashed'),
    verify: vi.fn().mockResolvedValue(options.passwordValid ?? true),
    needsRehash: vi.fn().mockReturnValue(options.needsRehash ?? false),
  };
  const tokens = {
    issue: vi.fn().mockResolvedValue({
      accessToken: 'access-token',
      expiresIn: 604_800,
    }),
  };

  const service = new AuthService(
    users as unknown as UsersService,
    passwords as unknown as PasswordHasher,
    tokens as unknown as TokenService,
  );

  return { service, users, passwords, tokens };
}

describe('AuthService', () => {
  it('hashes the password, creates the account and issues a token', async () => {
    const { service, users, passwords, tokens } = setup({});

    const result = await service.register({
      email: 'Alice@Example.com',
      username: 'alice',
      password: 'password123',
    });

    expect(passwords.hash).toHaveBeenCalledWith('password123');
    expect(users.create).toHaveBeenCalledWith({
      email: 'Alice@Example.com',
      username: 'alice',
      passwordHash: 'hashed',
    });
    expect(tokens.issue).toHaveBeenCalledWith(user.id, { method: 'password' });
    expect(result).toEqual({
      accessToken: 'access-token',
      expiresIn: 604_800,
      user,
    });
  });

  it('answers an unknown email exactly like a wrong password', async () => {
    const { service, passwords, tokens } = setup({
      credentials: null,
      passwordValid: false,
    });

    await expect(
      service.login({ email: 'nobody@example.com', password: 'password123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(passwords.verify).toHaveBeenCalledWith('password123', undefined);
    expect(tokens.issue).not.toHaveBeenCalled();
  });

  it('rejects a wrong password', async () => {
    const { service, tokens } = setup({
      credentials: { user, passwordHash: 'hashed' },
      passwordValid: false,
    });

    await expect(
      service.login({ email: user.email, password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(tokens.issue).not.toHaveBeenCalled();
  });

  it('signs in with the right password', async () => {
    const { service, tokens } = setup({
      credentials: { user, passwordHash: 'hashed' },
      passwordValid: true,
    });

    const result = await service.login({
      email: user.email,
      password: 'password123',
    });

    expect(tokens.issue).toHaveBeenCalledWith(user.id, { method: 'password' });
    expect(result.user).toBe(user);
    expect(result.accessToken).toBe('access-token');
  });

  it('upgrades an old hash while the plaintext is available', async () => {
    const { service, users, passwords } = setup({
      credentials: { user, passwordHash: 'old-hash' },
      passwordValid: true,
      needsRehash: true,
    });

    await service.login({ email: user.email, password: 'password123' });

    expect(passwords.hash).toHaveBeenCalledWith('password123');
    expect(users.updatePasswordHash).toHaveBeenCalledWith(user.id, 'hashed');
  });
});
