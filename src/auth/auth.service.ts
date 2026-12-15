import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { UsersService } from '../users/users.service.js';
import type { PublicUser } from '../users/user.types.js';
import type { LoginDto, RegisterDto } from './auth.schemas.js';

export interface AuthResult {
  accessToken: string;
  expiresIn: number;
  user: PublicUser;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly passwords: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterDto): Promise<AuthResult> {
    // The hash is computed before the insert so a duplicate email does not
    // reveal itself by answering faster, and a unique violation is mapped to
    // a 409 in UsersService rather than checked with a racy read.
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.create({
      email: input.email,
      username: input.username,
      passwordHash,
    });
    return { ...(await this.issue(user.id)), user };
  }

  async login(input: LoginDto): Promise<AuthResult> {
    const found = await this.users.findCredentials(input.email);
    // verify() checks a dummy hash when there is no account, so an unknown
    // email and a wrong password take the same time and get the same answer.
    const valid = await this.passwords.verify(
      input.password,
      found?.passwordHash,
    );
    if (!valid || !found) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (this.passwords.needsRehash(found.passwordHash)) {
      await this.users.updatePasswordHash(
        found.user.id,
        await this.passwords.hash(input.password),
      );
    }

    return { ...(await this.issue(found.user.id)), user: found.user };
  }

  private issue(
    userId: string,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    return this.tokens.issue(userId, { method: 'password' });
  }
}
