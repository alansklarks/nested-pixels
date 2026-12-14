import { HttpException, HttpStatus } from '@nestjs/common';

export class CooldownException extends HttpException {
  constructor(public readonly remainingMs: number) {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'Too Many Requests',
        message: `Wait ${Math.ceil(remainingMs / 1000)}s before placing another pixel`,
        remainingMs,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
