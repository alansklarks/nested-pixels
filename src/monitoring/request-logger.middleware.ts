import { Injectable, Logger, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';

/**
 * Adds a request id to every response and logs one structured line per request.
 */
@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(request: Request, response: Response, next: NextFunction): void {
    const requestId = request.header('x-request-id') ?? randomUUID();
    response.setHeader('x-request-id', requestId);
    const startedAt = performance.now();

    response.on('finish', () => {
      const durationMs = performance.now() - startedAt;
      const { method, originalUrl } = request;
      const status = response.statusCode;
      const line = `${method} ${originalUrl} ${status} ${durationMs.toFixed(1)}ms requestId=${requestId}`;
      if (status >= 500) {
        this.logger.error(line);
      } else if (status >= 400) {
        this.logger.warn(line);
      } else {
        this.logger.log(line);
      }
    });

    next();
  }
}
