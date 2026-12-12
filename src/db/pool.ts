import { Pool } from 'pg';
import { env } from '../config/env.js';
import { secureDatabaseConnection } from './connection-security.js';

export const pool = new Pool({
  ...secureDatabaseConnection(env.DATABASE_URL, env.NODE_ENV === 'production',
    env.DATABASE_SSL, process.env.DATABASE_PRIVATE_RENDER_HOST, process.env.DATABASE_REQUIRE_VERIFIED_CERTIFICATE === 'true'),
  application_name: 'pioneer-backend',
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});
