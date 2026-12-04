import { randomUUID } from 'node:crypto';
import { Pool, types, type QueryResultRow } from 'pg';
import type { DependencyStatus } from '@ops/contracts';
import type { AppConfig } from '../config/env.js';

// P9-07: Return PostgreSQL DATE (OID 1082) as YYYY-MM-DD string without local-midnight Date shifting.
types.setTypeParser(types.builtins.DATE, (val: string) => val);

export interface QueryResult<TRow extends QueryResultRow = QueryResultRow> {
  rows: TRow[];
  rowCount: number | null;
}

export interface SqlQueryable {
  query<TRow extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<TRow>>;
}

export interface TransactionContext extends SqlQueryable {
  readonly transactionId: string;
}

export interface DbPool extends SqlQueryable {
  connect(): Promise<{
    query: SqlQueryable['query'];
    release(): void;
  }>;
  end(): Promise<void>;
}

export function createPool(config: AppConfig): DbPool | null {
  if (!config.DATABASE_URL) {
    return null;
  }
  return new Pool({
    connectionString: config.DATABASE_URL,
  });
}

export async function getDatabaseStatus(
  config: AppConfig,
  pool: DbPool | null,
): Promise<DependencyStatus> {
  if (!config.DATABASE_URL && !pool) {
    return 'not_configured';
  }
  if (!pool) {
    return 'down';
  }
  try {
    await pool.query('SELECT 1');
    return 'up';
  } catch {
    return 'down';
  }
}

export async function withTransaction<TResult>(
  pool: DbPool,
  work: (tx: TransactionContext) => Promise<TResult>,
): Promise<TResult> {
  const client = await pool.connect();
  const tx: TransactionContext = {
    transactionId: randomUUID(),
    query: (text, params) => client.query(text, params),
  };

  try {
    await client.query('BEGIN');
    const result = await work(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
