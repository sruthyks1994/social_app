import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  type PipeTransform,
} from '@nestjs/common';
import type { Response } from 'express';
import { ZodError, type ZodType } from 'zod';

/** `@Body(new Zod(schema))` — validates and returns the parsed (typed, stripped) value. */
export class Zod<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    const res = this.schema.safeParse(value);
    if (!res.success) {
      throw new BadRequestException({
        error: 'validation_failed',
        message: 'Some fields are invalid.',
        issues: res.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      });
    }
    return res.data;
  }
}

/** Consistent error body: { error, message, issues? }. Internal errors never leak details. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw exception;
    const res = host.switchToHttp().getResponse<Response>();
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const b: Record<string, unknown> =
        typeof body === 'string'
          ? { message: body }
          : { ...(body as Record<string, unknown>) };
      // Keep our own snake_case codes (e.g. validation_failed); replace Nest's "Bad Request" style names.
      const error =
        typeof b.error === 'string' && /^[a-z_]+$/.test(b.error)
          ? b.error
          : codeFor(status);
      const payload: Record<string, unknown> = { ...b, error };
      if (typeof payload.message !== 'string')
        payload.message = exception.message;
      delete payload.statusCode;
      res.status(status).json(payload);
      return;
    }
    if (exception instanceof ZodError) {
      res.status(400).json({
        error: 'validation_failed',
        message: 'Some fields are invalid.',
      });
      return;
    }
    this.log.error(
      exception instanceof Error
        ? (exception.stack ?? exception.message)
        : String(exception),
    );
    res
      .status(HttpStatus.INTERNAL_SERVER_ERROR)
      .json({ error: 'internal', message: 'Something went wrong. Try again.' });
  }
}

function codeFor(status: number) {
  return (
    (
      {
        400: 'bad_request',
        401: 'unauthorized',
        403: 'forbidden',
        404: 'not_found',
        409: 'conflict',
        422: 'unprocessable',
        429: 'rate_limited',
      } as Record<number, string>
    )[status] ?? 'error'
  );
}
