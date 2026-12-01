'use strict';

// Strict certification policy, separate from the general-purpose inspector.
async function assertCompositeCatalogCoverage(client, reader, definition) {
  for (const table of definition.tables) {
    const groups = definition.foreignKeyGroups.filter(group => group.fromTable === table.name);
    const rows = await reader.readForeignKeys(definition.source.schema, table.name);
    const expected = groups.reduce((total, group) => total + group.columns.length, 0);
    if (rows.length !== expected || rows.some(row =>
      !groups.some(group => group.name === row.constraint_name))) {
      throw new Error('COMPOSITE_CATALOG_FOREIGN_KEY_COVERAGE_MISMATCH');
    }
    const result = await client.query(`
      SELECT con.conname AS constraint_name,
        con.convalidated AND NOT con.condeferrable AND NOT con.condeferred
          AND idx.indisvalid AND idx.indisready AND idx.indislive AND idx.indisunique
          AND current_setting('session_replication_role') = 'origin'
          AND (SELECT count(*) FROM pg_catalog.pg_trigger t
               WHERE t.tgconstraint = con.oid AND t.tgisinternal) = 4
          AND c.relkind = 'r'
          AND NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgconstraint = con.oid
              AND t.tgenabled NOT IN ('O','A')
          ) AS enforced
      FROM pg_catalog.pg_constraint con
      JOIN pg_catalog.pg_class c ON c.oid = con.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_catalog.pg_index idx ON idx.indexrelid = con.conindid
      WHERE n.nspname = $1 AND c.relname = $2 AND con.contype = 'f'
    `, [definition.source.schema, table.name]);
    if (result.rows.length !== groups.length || groups.some(group =>
      !result.rows.some(row => row.constraint_name === group.name && row.enforced === true))) {
      throw new Error('COMPOSITE_CATALOG_ENFORCEMENT_DENIED');
    }
  }
}
module.exports = { assertCompositeCatalogCoverage };
