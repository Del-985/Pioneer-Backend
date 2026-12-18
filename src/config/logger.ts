import pino, { type LoggerOptions } from 'pino';
import { env } from './env.js';

// pino-http serializes both request and response headers. Omit both header
// collections, including Set-Cookie, rather than maintaining a fragile list of
// credential-bearing headers. Method, URL, status and timing remain available.
export const loggerOptions: LoggerOptions = {
  level: env.LOG_LEVEL,
  redact: {
    paths: ['req.headers', 'res.headers', 'req.body', 'req.rawBody', 'err.body'],
    remove: true,
  },
  base: {
    service: 'pioneer-backend',
    environment: env.NODE_ENV,
  },
};

export const logger = pino(loggerOptions);
