import type { PublicUser } from '../users/user.types.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: PublicUser;
    /** This API hands a short-lived bearer token to the web app and no refresh token. */
    refreshTokens: false;
  }
}

export {};
