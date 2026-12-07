import type { NextFunction, Request, RequestHandler, Response } from 'express';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Machine-readable reason for the web app, e.g. EMAIL_NOT_VERIFIED. */
    public code?: string,
  ) {
    super(message);
  }
}

/** Express 4 does not catch rejected promises: wrap async handlers with this. */
export function ah(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}
