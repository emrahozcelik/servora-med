import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

// Only disposable databases freshly created by the caller, never an arbitrary test URL.
export async function bindFixture(pool:Pool,database:string) {
  if (!/^(?:f2restore_|f1rs_|migration_order_|servora_med_test_recovery_)[a-f0-9]{12,32}$/.test(database)) throw new Error('fixture name');
  const invocation=randomUUID();
  const {rows:[target]}=await pool.query(`SELECT (SELECT system_identifier FROM pg_catalog.pg_control_system())::text
    || ':' || oid::text AS identity FROM pg_catalog.pg_database WHERE datname=$1 AND datname=current_database()`,[database]);
  if (!target) throw new Error('fixture identity');
  await pool.query(`COMMENT ON DATABASE ${database} IS '${invocation}'`);
  return {database,identity:target.identity as string,invocation,retainedOnFailure:false};
}

// Match the restricted BR7 loader even when the test harness itself is privileged.
export function restoreLogin(connection:string) {
  const role='outcome_loader_'+randomUUID().replaceAll('-','');
  const url=new URL(connection);
  url.username=role;
  url.password=randomUUID().replaceAll('-','');
  return {
    url:url.toString(),role,
    create:async (admin:Pool)=>{
      await admin.query(`CREATE ROLE ${role} LOGIN CREATEDB NOINHERIT NOSUPERUSER NOBYPASSRLS NOREPLICATION PASSWORD '${url.password}'`);
      await admin.query(`GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${role}`);
    },
    end:async (admin:Pool)=>{
      await admin.query(`REVOKE EXECUTE ON FUNCTION pg_catalog.pg_control_system() FROM ${role}`);
      await admin.query(`DROP ROLE ${role}`);
    },
  };
}
