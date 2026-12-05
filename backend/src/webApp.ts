import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';

/**
 * Content Security Policy for the built web app (frontend/dist). The app has no inline scripts and
 * talks only to its own origin, so everything is 'self'. Checked with a browser walkthrough
 * against the production container (no CSP violations in the console).
 */
export const cspDirectives = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  scriptSrcAttr: ["'none'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:'],
  fontSrc: ["'self'", 'data:'],
  connectSrc: ["'self'"],
  workerSrc: ["'self'"], // the service worker (sw.js)
  manifestSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  frameAncestors: ["'none'"],
};

const API_PATH = /^\/(api|device)(\/|$)|^\/health$/;
const HAS_EXTENSION = /\/[^/]+\.[a-z0-9]+$/i;

/** Should a GET for `urlPath` get index.html (client-side route)? Files and API paths never do. */
export function isSpaRoute(urlPath: string): boolean {
  return !API_PATH.test(urlPath) && !HAS_EXTENSION.test(urlPath);
}

/**
 * Serves the built web app from `dir` on the same origin as the API: hashed files under /assets are
 * cached for a year, everything else (index.html, sw.js, manifest, icons) is revalidated every time
 * so a new version is picked up at once. Other GET requests for pages get index.html (SPA fallback).
 */
export function serveWebApp(app: Express, dir: string): void {
  const index = path.join(dir, 'index.html');
  if (!fs.existsSync(index)) {
    throw new Error(`STATIC_DIR is set to ${dir}, but there is no index.html. Build the web app first.`);
  }
  app.use(
    express.static(dir, {
      index: false,
      setHeaders(res, file) {
        const rel = path.relative(dir, file).split(path.sep).join('/');
        res.setHeader('Cache-Control', rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );
  app.get('*', (req, res, next) => {
    if (!isSpaRoute(req.path) || !req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });
}
