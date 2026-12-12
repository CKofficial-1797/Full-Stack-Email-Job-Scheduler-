import { Pool } from 'pg';

import { env } from '../env.js';

export const sessionPool = new Pool({
  connectionString: env.DATABASE_URL,
});
