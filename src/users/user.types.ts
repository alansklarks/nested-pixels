import type { User } from '@prisma/client';

/** Everything about a user that is safe to send to a browser. */
export type PublicUser = Pick<User, 'id' | 'email' | 'username'> & {
  createdAt: Date;
};

export interface AuthUser {
  id: string;
  email: string;
  username: string;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    createdAt: user.createdAt,
  };
}

export function toAuthUser(user: PublicUser): AuthUser {
  return { id: user.id, email: user.email, username: user.username };
}
