import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { HttpError } from './lib/http-error.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { requireTrustedMutationOrigin } from './middleware/request-integrity.js';
import { apiRouter } from './routes/api.routes.js';

export const app = express();

type RequestWithRawBody = express.Request & { rawBody?: Buffer };

const createHttpLogger = pinoHttp as unknown as (
  options: { logger: typeof logger }
) => express.RequestHandler;

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(helmet());
// API responses can contain personal or financial records, even errors and signed download URLs.
// Website assets and native APK distribution are hosted outside this API.
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Pragma', 'no-cache'); next(); });
app.use(createHttpLogger({ logger }));
app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || env.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }

    callback(new HttpError(403, 'CORS_ORIGIN_DENIED', 'Origin not allowed by CORS policy.'));
  },
}));
app.use(requireTrustedMutationOrigin);
app.use('/api/admin/business-units/:businessUnitId/employees/:employeeId/onboarding',express.json({limit:'6mb'}));
app.use(express.json({
  limit: '1mb',
  verify(req, _res, buffer) {
    (req as RequestWithRawBody).rawBody = Buffer.from(buffer);
  },
}));

app.use('/api', apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);
