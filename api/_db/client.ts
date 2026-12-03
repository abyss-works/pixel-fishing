// 서버 함수의 Postgres 연결. 인증 모듈(Better Auth)도 같은 풀을 쓴다.
// transaction 모드 연결 풀러를 거쳐도 동작하도록 이름 붙은 prepared statement와 연결 단위 세션 상태를 쓰지 않는다(트랜잭션 밖 SET 포함).
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import type { PoolConfig } from 'pg';
import { describeDbError } from './errors.js';

/** 저장 모듈 함수가 받는 실행 객체. 풀 기반 db와 트랜잭션 연결 모두 이 타입이다. */
export type Executor = NodePgDatabase;

const ACTIVE_TRANSACTIONS = new WeakSet<Executor>();

/** 이미 withTransaction 안에 있으면 그 실행 객체를 그대로 쓰고, 풀 기반 실행 객체면 새 트랜잭션으로 감싼다. */
export function inTransaction<T>(db: Executor, work: (tx: Executor) => Promise<T>): Promise<T> {
  if (ACTIVE_TRANSACTIONS.has(db) || typeof db.transaction !== 'function') {
    return work(db);
  }
  return db.transaction(tx => work(tx));
}

export interface Database {
  db: Executor;
  pool: pg.Pool;
  /** 연결 하나에서 BEGIN·COMMIT·ROLLBACK을 수행하고 어떤 실패에서도 연결을 풀에 반환한다. */
  withTransaction<T>(work: (tx: Executor) => Promise<T>): Promise<T>;
}

export function createDatabase(config: PoolConfig): Database {
  const pool = new pg.Pool(config);
  // 유휴 연결의 오류는 풀이 연결을 폐기한다. 프로세스 종료를 막고 정제된 요약만 남긴다.
  pool.on('error', error => {
    console.warn('Database pool client error', describeDbError(error));
  });

  async function withTransaction<T>(work: (tx: Executor) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('begin');
    } catch (error) {
      // 상태를 알 수 없는 연결은 재사용하지 않고 폐기한다.
      client.release(error instanceof Error ? error : true);
      throw error;
    }
    try {
      const tx = drizzle({ client });
      ACTIVE_TRANSACTIONS.add(tx);
      const result = await work(tx);
      // 작업이 오류를 삼켜 트랜잭션이 중단된 상태면 COMMIT은 ROLLBACK으로 끝난다. 이를 성공으로 반환하지 않는다.
      const committed = await client.query('commit');
      if (committed.command === 'ROLLBACK') throw new Error('Transaction was rolled back instead of committed');
      client.release();
      return result;
    } catch (error) {
      try {
        await client.query('rollback');
        client.release();
      } catch (rollbackError) {
        client.release(rollbackError instanceof Error ? rollbackError : true);
      }
      throw error;
    }
  }

  return { db: drizzle({ client: pool }), pool, withTransaction };
}

let appDatabase: Database | null = null;

function resolvePoolMax(raw: string | undefined): number {
  if (!raw) return 10;
  const parsed = Number(raw.trim());
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 10;
}

/** 배포 함수가 쓰는 데이터베이스. 인스턴스마다 한 번 만들고, DATABASE_URL이 없으면 실패한다. */
export function database(): Database {
  if (appDatabase) return appDatabase;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  appDatabase = createDatabase({
    connectionString,
    // 게임 서버 파드 하나가 모든 요청(액션·세션 확인·조회)을 처리한다. 3개로는 동시 요청이 몰리면
    // 연결을 기다리다 연결 대기 시간(5초)을 넘겼다. DB 최대 연결(100)에 비해 넉넉히 작다.
    max: resolvePoolMax(process.env.DB_POOL_MAX),
    // 놀던 연결을 너무 빨리 닫으면 다음 요청마다 새로 연결해야 한다
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    connectionTimeoutMillis: 5000,
  });
  return appDatabase;
}
