import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { toPublicUser, type PublicUser } from './user.types.js';

export interface UserCredentials {
  user: PublicUser;
  passwordHash: string;
}

export const normalizeEmail = (email: string): string =>
  email.trim().normalize('NFC').toLowerCase();

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    return user ? toPublicUser(user) : null;
  }

  async findByEmail(email: string): Promise<PublicUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
    });
    return user ? toPublicUser(user) : null;
  }

  /** For password sign-in only: the hash never leaves this method's caller. */
  async findCredentials(email: string): Promise<UserCredentials | null> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
    });
    return user
      ? { user: toPublicUser(user), passwordHash: user.passwordHash }
      : null;
  }

  async create(input: {
    email: string;
    username: string;
    passwordHash: string;
  }): Promise<PublicUser> {
    try {
      const user = await this.prisma.user.create({
        data: {
          email: normalizeEmail(input.email),
          username: input.username.trim(),
          passwordHash: input.passwordHash,
        },
      });
      return toPublicUser(user);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const target = Array.isArray(error.meta?.target)
          ? error.meta.target.join(', ')
          : 'account';
        throw new ConflictException(
          target.includes('username')
            ? 'That username is already taken'
            : 'That email address is already registered',
        );
      }
      throw error;
    }
  }

  async updatePasswordHash(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash },
    });
  }

  async lastPlacedAt(userId: string): Promise<Date | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { lastPlacedAt: true },
    });
    return user?.lastPlacedAt ?? null;
  }
}
