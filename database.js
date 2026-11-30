import { AsyncLocalStorage } from 'node:async_hooks';

export function postgresDatabase(pool) {
  const scope = new AsyncLocalStorage();
  return {
    isPostgres: true,
    prepare(sql) {
      let position = 0;
      const query = sql.replace(/\?/g, () => '$' + ++position);
      const execute = (...values) => (scope.getStore() || pool).query(query, values);
      return {
        async all(...values) { return (await execute(...values)).rows; },
        async get(...values) { return (await execute(...values)).rows[0]; },
        async run(...values) {
          const result = await execute(...values);
          return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
        }
      };
    },
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await scope.run(client, work);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    }
  };
}

export function sqliteDatabase(db) {
  db.transaction = async work => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = await work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  return db;
}
