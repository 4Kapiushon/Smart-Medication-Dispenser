import type { NextFunction, Request, Response } from 'express';

interface Sample {
  at: number; // when the response finished (ms since epoch)
  ms: number; // duration
}

/**
 * Rolling window of API response times, kept in memory only (lost on restart, one per process).
 * Bounded both by age (`maxAgeMs`) and by count (`maxSamples`) so memory stays small.
 */
export class ResponseTimeWindow {
  private samples: Sample[] = [];

  constructor(
    readonly maxAgeMs = 24 * 60 * 60 * 1000,
    readonly maxSamples = 10_000,
  ) {}

  record(ms: number, at = Date.now()): void {
    this.samples.push({ at, ms });
    if (this.samples.length > this.maxSamples) this.samples.splice(0, this.samples.length - this.maxSamples);
  }

  /** Durations (ms) of the samples still inside the window. Old ones are dropped. */
  durations(now = Date.now()): number[] {
    const cutoff = now - this.maxAgeMs;
    const firstFresh = this.samples.findIndex((s) => s.at >= cutoff);
    if (firstFresh === -1) this.samples = [];
    else if (firstFresh > 0) this.samples.splice(0, firstFresh);
    return this.samples.map((s) => s.ms);
  }
}

export const apiResponseTimes = new ResponseTimeWindow();

/** Measures every request it sees, from arrival until the response is fully sent. */
export function recordResponseTime(window: ResponseTimeWindow = apiResponseTimes) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      window.record(Number(process.hrtime.bigint() - start) / 1e6);
    });
    next();
  };
}
