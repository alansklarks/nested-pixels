import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { RequestLoggerMiddleware } from './request-logger.middleware.js';

describe('RequestLoggerMiddleware', () => {
  it('adds a request id header and continues the request', () => {
    const finishHandlers: Array<() => void> = [];
    const request = {
      header: vi.fn().mockReturnValue(undefined),
      method: 'GET',
      originalUrl: '/canvas',
    } as unknown as Request;
    const setHeader = vi.fn();
    const response = {
      statusCode: 200,
      setHeader,
      on: vi.fn((event: string, handler: () => void) => {
        if (event === 'finish') finishHandlers.push(handler);
      }),
    } as unknown as Response;
    const next = vi.fn() as NextFunction;

    new RequestLoggerMiddleware().use(request, response, next);

    expect(setHeader).toHaveBeenCalledWith('x-request-id', expect.any(String));
    expect(next).toHaveBeenCalledOnce();
    expect(() => finishHandlers.forEach((handler) => handler())).not.toThrow();
  });

  it('reuses an incoming request id', () => {
    const request = {
      header: vi.fn().mockReturnValue('client-request-id'),
      method: 'GET',
      originalUrl: '/health',
    } as unknown as Request;
    const setHeader = vi.fn();
    const response = {
      statusCode: 200,
      setHeader,
      on: vi.fn(),
    } as unknown as Response;

    new RequestLoggerMiddleware().use(request, response, vi.fn());

    expect(setHeader).toHaveBeenCalledWith('x-request-id', 'client-request-id');
  });
});
