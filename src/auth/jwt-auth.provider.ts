import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import { UsersService } from '../users/users.service.js';
import type { PublicUser } from '../users/user.types.js';

/**
 * Verifies the bearer tokens TokenService issues, over HTTP and over the
 * socket.io handshake (`handshake.auth.token`). The user is loaded on every
 * call, so a deleted account loses access immediately.
 */
@Injectable()
export class JwtAuthProvider extends JwtBearerProvider<PublicUser> {
  constructor(
    private readonly users: UsersService,
    registry: AuthenticationRegistry,
  ) {
    super({ realm: 'pixel-canvas' });
    registry.registerProvider(this);
  }

  protected async validate(
    claims: JwtClaims,
  ): Promise<PublicUser | null> {
    return claims.sub ? this.users.findById(claims.sub) : null;
  }
}
