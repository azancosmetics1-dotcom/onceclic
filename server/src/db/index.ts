import { Pool, PoolClient } from 'pg';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

export interface DBResult<T = any> {
  rows: T[];
  rowCount: number;
}

export interface IDatabase {
  query<T = any>(sql: string, params?: any[]): Promise<DBResult<T>>;
  getOne<T = any>(sql: string, params?: any[]): Promise<T | null>;
  execute(sql: string, params?: any[]): Promise<number>;
  withTransaction<T>(callback: (client: IDatabase) => Promise<T>): Promise<T>;
  runMigrations(): Promise<void>;
  close(): Promise<void>;
}

// PostgreSQL Implementation
class PostgresDatabase implements IDatabase {
  private pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      ssl: connectionString.includes('supabase') || process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    this.pool.on('error', (err) => {
      console.warn('[Postgres Pool Notice]', err?.message || err);
    });
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<DBResult<T>> {
    const start = Date.now();
    const res = await this.pool.query(sql, params);
    const duration = Date.now() - start;
    if (process.env.DEBUG_SQL === 'true') {
      console.log('Executed query', { sql, duration, rows: res.rowCount });
    }
    return {
      rows: res.rows as T[],
      rowCount: res.rowCount || 0,
    };
  }

  async getOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
    const result = await this.query<T>(sql, params);
    return result.rows[0] || null;
  }

  async execute(sql: string, params: any[] = []): Promise<number> {
    const result = await this.query(sql, params);
    return result.rowCount;
  }

  async withTransaction<T>(callback: (tx: IDatabase) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txDb: IDatabase = {
        query: async <R = any>(sql: string, params: any[] = []): Promise<DBResult<R>> => {
          const res = await client.query(sql, params);
          return { rows: res.rows as R[], rowCount: res.rowCount || 0 };
        },
        getOne: async <R = any>(sql: string, params: any[] = []): Promise<R | null> => {
          const res = await client.query(sql, params);
          return (res.rows[0] as R) || null;
        },
        execute: async (sql: string, params: any[] = []): Promise<number> => {
          const res = await client.query(sql, params);
          return res.rowCount || 0;
        },
        withTransaction: () => {
          throw new Error('Nested transactions not supported');
        },
        runMigrations: async () => { },
        close: async () => { },
      };

      const result = await callback(txDb);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async runMigrations(): Promise<void> {
    const possibleDirs = [
      path.join(__dirname, 'migrations'),
      path.join(__dirname, '..', '..', 'src', 'db', 'migrations'),
      path.join(process.cwd(), 'server', 'src', 'db', 'migrations'),
      path.join(process.cwd(), 'src', 'db', 'migrations'),
    ];

    let migrationsDir = '';
    for (const dir of possibleDirs) {
      if (fs.existsSync(dir)) {
        migrationsDir = dir;
        break;
      }
    }

    if (!migrationsDir) {
      console.log('[Postgres] No migrations directory found. Skipping migration run.');
      return;
    }

    // Ensure schema_migrations table exists for idempotency and migration tracking
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const appliedResult = await this.pool.query('SELECT version FROM schema_migrations');
    const appliedVersions = new Set<string>(appliedResult.rows.map((r: any) => r.version));

    const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort();
    for (const file of files) {
      if (appliedVersions.has(file)) {
        console.log(`[Postgres] Migration already applied: ${file}`);
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      console.log(`[Postgres] Running migration: ${file}`);

      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[Postgres] Migration successfully applied: ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`[Postgres] Failed applying migration ${file}:`, err);
        throw err;
      } finally {
        client.release();
      }
    }
    console.log('[Postgres] All migrations verified and applied successfully.');
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// Embedded In-Memory SQL / Storage Implementation for Local Zero-Config & Tests
class EmbeddedDatabase implements IDatabase {
  private tables: Map<string, Map<string, any>> = new Map();
  private advisoryLocks: Map<string, Promise<void>> = new Map();
  private activeTxUndo: Array<() => void> | null = null;
  private initialized = false;

  constructor() {
    this.initTables();
  }

  private initTables() {
    const tableNames = [
      'users',
      'organizations',
      'organization_memberships',
      'subscriptions',
      'ai_employees',
      'business_settings',
      'knowledge_sources',
      'knowledge_chunks',
      'availability_rules',
      'appointments',
      'conversations',
      'conversation_messages',
      'email_connections',
      'calendar_connections',
      'audit_logs',
      'ai_usage_records',
      'sessions',
      'password_resets',
      'email_verifications',
      'processed_webhook_events',
      'oauth_states',
      'instagram_connections',
      'facebook_connections',
      'trial_redemptions',
      'trial_notifications',
      'composio_trigger_instances',
      'voice_phone_numbers',
      'voice_call_records',
      'voice_sessions',
      'voice_phone_number_checkouts',
      'organization_voice_assistants',
      // Migration 023: Salon and voice completion
      'salon_services',
      'salon_staff',
      'salon_staff_services',
      // Migration 036: Native calendar blocks
      'calendar_blocks',
      // Migration 037: Voice lead recovery notifications
      'voice_lead_notifications',
      // Migration 038: AI Website Builder Foundation
      'websites',
      'website_generation_jobs',
      // Migration 039: AI Website Builder Platform
      'website_pages',
      'website_revisions',
      'website_assets',
      'website_domains',
      'website_entitlements',
    ];
    for (const t of tableNames) {
      if (!this.tables.has(t)) {
        this.tables.set(t, new Map());
      }
    }
    this.initialized = true;
  }

  async query<T = any>(sql: string, params: any[] = []): Promise<DBResult<T>> {
    // Normalization and table identification
    const trimmed = sql.trim();
    const cleanSql = trimmed.replace(/\s+/g, ' ');

    // 1. SELECT queries (including information_schema virtual queries)
    if (/^SELECT/i.test(cleanSql)) {
      // Handle information_schema.tables virtual query (for migration/regression checks)
      if (/FROM\s+information_schema\.tables/i.test(cleanSql)) {
        const tableNameMatch = cleanSql.match(/table_name\s*=\s*'([^']+)'/i);
        if (tableNameMatch) {
          const tableName = tableNameMatch[1].toLowerCase();
          if (this.tables.has(tableName)) {
            return { rows: [{ table_name: tableName, table_schema: 'public' }] as any, rowCount: 1 };
          }
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      }

      // Handle PostgreSQL advisory lock virtual query
      if (/pg_advisory_xact_lock/i.test(cleanSql)) {
        return { rows: [{ pg_advisory_xact_lock: null }] as any, rowCount: 1 };
      }

      return this.handleSelect<T>(cleanSql, params);
    }

    // 2. INSERT queries (handle ON CONFLICT DO NOTHING by stripping it before processing)
    if (/^INSERT INTO/i.test(cleanSql)) {
      const hasOnConflict = /ON CONFLICT/i.test(cleanSql);
      const normalizedSql = hasOnConflict
        ? cleanSql.replace(/\s+ON CONFLICT\s+DO\s+NOTHING/i, '')
        : cleanSql;
      try {
        return this.handleInsert<T>(normalizedSql, params);
      } catch (err: any) {
        // If ON CONFLICT DO NOTHING was specified, suppress duplicate-key errors
        if (hasOnConflict && err?.message?.includes('duplicate key')) {
          return { rows: [], rowCount: 0 };
        }
        throw err;
      }
    }

    // 3. UPDATE queries
    if (/^UPDATE/i.test(cleanSql)) {
      return this.handleUpdate<T>(cleanSql, params);
    }

    // 4. DELETE queries
    if (/^DELETE FROM/i.test(cleanSql)) {
      return this.handleDelete<T>(cleanSql, params);
    }

    return { rows: [], rowCount: 0 };
  }

  async getOne<T = any>(sql: string, params: any[] = []): Promise<T | null> {
    const result = await this.query<T>(sql, params);
    return result.rows[0] || null;
  }

  async execute(sql: string, params: any[] = []): Promise<number> {
    const res = await this.query(sql, params);
    return res.rowCount;
  }

  async withTransaction<T>(callback: (client: IDatabase) => Promise<T>): Promise<T> {
    const releasers: Array<() => void> = [];
    const txUndo: Array<() => void> = [];
    const acquireLock = async (lockKey: string): Promise<void> => {
      const prev = this.advisoryLocks.get(lockKey) || Promise.resolve();
      let release!: () => void;
      const next = new Promise<void>((res) => {
        release = res;
      });
      const tail = prev.then(() => next);
      this.advisoryLocks.set(lockKey, tail);
      releasers.push(() => {
        release();
        if (this.advisoryLocks.get(lockKey) === tail) {
          this.advisoryLocks.delete(lockKey);
        }
      });
      await prev;
    };

    const txClient: IDatabase = {
      query: async <R = any>(sql: string, params: any[] = []): Promise<DBResult<R>> => {
        if (/pg_advisory_xact_lock/i.test(sql)) {
          const lockKey = String(params[0] ?? 'default');
          await acquireLock(lockKey);
          return { rows: [{ pg_advisory_xact_lock: null }] as any, rowCount: 1 };
        }
        const prevUndo = this.activeTxUndo;
        this.activeTxUndo = txUndo;
        try {
          return this.query<R>(sql, params);
        } finally {
          this.activeTxUndo = prevUndo;
        }
      },
      getOne: async <R = any>(sql: string, params: any[] = []): Promise<R | null> => {
        const res = await txClient.query<R>(sql, params);
        return res.rows[0] || null;
      },
      execute: async (sql: string, params: any[] = []): Promise<number> => {
        const res = await txClient.query(sql, params);
        return res.rowCount;
      },
      withTransaction: async <R>(cb: (client: IDatabase) => Promise<R>): Promise<R> => cb(txClient),
      runMigrations: async () => this.runMigrations(),
      close: async () => this.close(),
    };

    try {
      return await callback(txClient);
    } catch (err) {
      for (const undo of txUndo.reverse()) {
        try {
          undo();
        } catch {}
      }
      throw err;
    } finally {
      for (const rel of releasers.reverse()) {
        rel();
      }
    }
  }

  async runMigrations(): Promise<void> {
    this.initTables();
    console.log('[Embedded DB] Initialized in-memory multi-tenant schema.');
  }

  async close(): Promise<void> {
    this.tables.clear();
  }

  // Helper implementations for in-memory relational operations
  private handleSelect<T>(sql: string, params: any[]): DBResult<T> {
    const fromMatch = sql.match(/FROM\s+([a-zA-Z0-9_]+)/i);
    if (!fromMatch) return { rows: [], rowCount: 0 };
    const table = fromMatch[1].toLowerCase();
    const tableData = this.tables.get(table);
    if (!tableData) return { rows: [], rowCount: 0 };

    let rows = Array.from(tableData.values());

    // Basic JOIN handling for organization_memberships
    if (table === 'organization_memberships' && /JOIN users/i.test(sql)) {
      const userTable = this.tables.get('users');
      if (userTable) {
        rows = rows.map(r => {
          const user = userTable.get(r.user_id) || Array.from(userTable.values()).find(u => u.id === r.user_id);
          if (user) {
            return {
              ...r,
              email: user.email,
              full_name: user.full_name,
              fullName: user.full_name,
              userId: user.id,
              is_email_verified: user.is_email_verified,
            };
          }
          return r;
        });
      }
    }

    if (table === 'organization_memberships' && /JOIN organizations/i.test(sql)) {
      const orgTable = this.tables.get('organizations');
      if (orgTable) {
        rows = rows.map(r => {
          const org = orgTable.get(r.organization_id) || Array.from(orgTable.values()).find(o => o.id === r.organization_id);
          if (org) {
            return {
              ...r,
              membership_id: r.id,
              org_id: org.id,
              org_name: org.name,
              org_slug: org.slug,
              business_type: org.business_type,
              phone: org.phone,
              org_email: org.email,
              website: org.website,
              address: org.address,
              timezone: org.timezone,
              is_active: org.is_active,
            };
          }
          return r;
        });
      }
    }

    if (table === 'knowledge_chunks' && /JOIN knowledge_sources/i.test(sql)) {
      const ksTable = this.tables.get('knowledge_sources');
      if (ksTable) {
        rows = rows.map(r => {
          const ks = ksTable.get(r.source_id) || Array.from(ksTable.values()).find(s => s.id === r.source_id);
          if (ks) {
            return {
              ...r,
              source_title: ks.title,
              sourceTitle: ks.title,
            };
          }
          return r;
        });
      }
    }

    // JOIN: salon_services INNER JOIN salon_staff_services
    if (table === 'salon_services' && /JOIN salon_staff_services/i.test(sql)) {
      const sssTable = this.tables.get('salon_staff_services');
      if (sssTable) {
        const sssRows = Array.from(sssTable.values());
        // Extract staff_id and org_id from params based on WHERE sss.organization_id=$1 AND sss.staff_id=$2
        const whereMatch = sql.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|\s+GROUP BY|$)/i);
        const whereClause = whereMatch ? whereMatch[1] : '';
        // Find param indices for sss.organization_id and sss.staff_id
        const orgIdMatch = whereClause.match(/sss\.organization_id\s*=\s*\$(\d+)/i);
        const staffIdMatch = whereClause.match(/sss\.staff_id\s*=\s*\$(\d+)/i);
        const filterOrgId = orgIdMatch ? params[parseInt(orgIdMatch[1], 10) - 1] : null;
        const filterStaffId = staffIdMatch ? params[parseInt(staffIdMatch[1], 10) - 1] : null;

        rows = rows.filter(r => {
          return sssRows.some(sss =>
            sss.service_id === r.id &&
            (!filterOrgId || sss.organization_id === filterOrgId) &&
            (!filterStaffId || sss.staff_id === filterStaffId)
          );
        });
      }
      // Skip generic WHERE evaluation for join queries (already filtered above)
      return { rows: rows as T[], rowCount: rows.length };
    }

    // Basic WHERE filter parser
    if (/WHERE/i.test(sql)) {
      rows = rows.filter(row => this.evaluateWhere(sql, row, params));
    }

    // ORDER BY
    const orderMatch = sql.match(/ORDER BY\s+([a-zA-Z0-9_.]+)\s*(ASC|DESC)?/i);
    if (orderMatch) {
      let col = orderMatch[1].toLowerCase();
      if (col.includes('.')) col = col.split('.')[1];
      const isDesc = (orderMatch[2] || '').toUpperCase() === 'DESC';
      rows.sort((a, b) => {
        const valA = a[col];
        const valB = b[col];
        if (valA === valB) return 0;
        if (valA == null) return isDesc ? 1 : -1;
        if (valB == null) return isDesc ? -1 : 1;
        const comp = valA > valB ? 1 : -1;
        return isDesc ? -comp : comp;
      });
    }

    // LIMIT
    const limitMatch = sql.match(/LIMIT\s+(\$?\d+)/i);
    if (limitMatch) {
      let limitVal = 100;
      if (limitMatch[1].startsWith('$')) {
        const pIdx = parseInt(limitMatch[1].substring(1), 10) - 1;
        limitVal = parseInt(params[pIdx], 10);
      } else {
        limitVal = parseInt(limitMatch[1], 10);
      }
      rows = rows.slice(0, limitVal);
    }

    // Check if COUNT query
    if (/SELECT\s+COUNT\s*\(\s*[*0-9a-zA-Z_.]+\s*\)/i.test(sql)) {
      const countMatch = sql.match(/SELECT\s+COUNT\s*\(\s*[*0-9a-zA-Z_.]+\s*\)(?:\s+AS\s+["']?([a-zA-Z0-9_]+)["']?)?/i);
      const alias = countMatch?.[1] || 'count';
      return { rows: [{ [alias]: rows.length.toString(), count: rows.length.toString() }] as any, rowCount: 1 };
    }

    // Parse SELECT columns and aliases (e.g. col as "alias")
    const selectMatch = sql.match(/SELECT\s+(.+?)\s+FROM/i);
    if (selectMatch && selectMatch[1].trim() !== '*') {
      const colDefs = selectMatch[1].split(',').map(c => c.trim());
      const projectedRows = rows.map(r => {
        const projected: any = {};
        colDefs.forEach(def => {
          const aliasMatch = def.match(/(?:(.+?)\s+AS\s+["']?([a-zA-Z0-9_]+)["']?)/i);
          if (aliasMatch) {
            let expr = aliasMatch[1].trim().toLowerCase();
            if (expr.startsWith('coalesce(') && expr.endsWith(')')) {
              expr = expr.substring(9, expr.length - 1).split(',')[0].trim();
            }
            const rawCol = expr.replace(/^[a-zA-Z0-9_.]+\./, '').trim();
            const alias = aliasMatch[2];
            const val = r[alias] !== undefined ? r[alias] : (r[rawCol] !== undefined ? r[rawCol] : null);
            projected[alias] = val;
            projected[rawCol] = val;
          } else {
            let rawCol = def.replace(/^[a-zA-Z0-9_.]+\./, '').trim().toLowerCase();
            if (rawCol.startsWith('coalesce(') && rawCol.endsWith(')')) {
              rawCol = rawCol.substring(9, rawCol.length - 1).split(',')[0].trim();
            }
            projected[rawCol] = r[rawCol] !== undefined ? r[rawCol] : null;
          }
        });
        // Preserve common camelCase variants
        if (r.client_message_id !== undefined) projected.clientMessageId = r.client_message_id;
        if (r.organization_id !== undefined) projected.organizationId = r.organization_id;
        if (r.conversation_id !== undefined) projected.conversationId = r.conversation_id;
        if (r.customer_name !== undefined) projected.customerName = r.customer_name;
        if (r.customer_email !== undefined) projected.customerEmail = r.customer_email;
        if (r.customer_phone !== undefined) projected.customerPhone = r.customer_phone;
        if (r.created_at !== undefined) projected.createdAt = r.created_at;
        if (r.updated_at !== undefined) projected.updatedAt = r.updated_at;
        return projected;
      });
      return { rows: projectedRows as T[], rowCount: projectedRows.length };
    }

    return { rows: rows as T[], rowCount: rows.length };
  }

  private handleInsert<T>(sql: string, params: any[]): DBResult<T> {
    const match = sql.match(/INSERT INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (!match) return { rows: [], rowCount: 0 };

    const table = match[1].toLowerCase();
    const columns = match[2].split(',').map(c => c.trim().toLowerCase());
    const valExpressions = match[3].split(',').map(v => v.trim());
    const tableData = this.tables.get(table);
    if (!tableData) return { rows: [], rowCount: 0 };

    const row: any = {};
    columns.forEach((col, idx) => {
      const valExpr = valExpressions[idx];
      if (!valExpr) {
        row[col] = params[idx] !== undefined ? params[idx] : null;
      } else if (valExpr.startsWith('$')) {
        const pIdx = parseInt(valExpr.substring(1), 10) - 1;
        row[col] = params[pIdx] !== undefined ? params[pIdx] : null;
      } else if (valExpr.toUpperCase() === 'CURRENT_TIMESTAMP' || valExpr.toUpperCase() === 'NOW()') {
        row[col] = new Date().toISOString();
      } else if (valExpr.toUpperCase() === 'TRUE') {
        row[col] = true;
      } else if (valExpr.toUpperCase() === 'FALSE') {
        row[col] = false;
      } else if (valExpr.toUpperCase() === 'NULL') {
        row[col] = null;
      } else if (/^\d+(\.\d+)?$/.test(valExpr)) {
        row[col] = Number(valExpr);
      } else {
        row[col] = valExpr.replace(/^'|'$/g, '');
      }
    });

    if (table === 'organization_voice_assistants' && row.organization_id && !row.id) {
      row.id = row.organization_id;
    }
    if (!row.id) {
      row.id = `id_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    }
    if (!row.created_at) row.created_at = new Date().toISOString();
    if (!row.updated_at) row.updated_at = new Date().toISOString();
    if (table === 'oauth_states' && row.consumed_at === undefined) row.consumed_at = null;
    if (table === 'email_connections' && row.error_message === undefined) row.error_message = null;
    if (table === 'calendar_connections' && row.error_message === undefined) row.error_message = null;

    // Migration 023 & 035: Set defaults for new columns on existing tables
    if (table === 'users') {
      if (row.is_platform_admin === undefined) row.is_platform_admin = false;
    }
    if (table === 'business_settings') {
      if (row.industry_type === undefined) row.industry_type = 'clinic';
      if (row.transfer_phone_number === undefined) row.transfer_phone_number = null;
      if (row.salon_settings === undefined) row.salon_settings = null;
      if (row.reservation_settings === undefined) row.reservation_settings = null;
      if (row.widget_settings === undefined) row.widget_settings = null;
      if (row.business_hours === undefined) row.business_hours = null;
      if (row.services === undefined) row.services = null;
      if (row.cancellation_policy === undefined) row.cancellation_policy = null;
      if (row.notification_email === undefined) row.notification_email = null;
    }
    if (table === 'appointments') {
      if (row.staff_id === undefined) row.staff_id = null;
      if (row.party_size === undefined) row.party_size = null;
      if (row.seating_preference === undefined) row.seating_preference = null;
      if (row.source === undefined) row.source = null;
    }
    if (table === 'voice_call_records') {
      if (row.recording_storage_path === undefined) row.recording_storage_path = null;
      if (row.recording_sync_status === undefined) row.recording_sync_status = null;
      if (row.recording_claim_token === undefined) row.recording_claim_token = null;
      if (row.recording_lease_until === undefined) row.recording_lease_until = null;
      if (row.recording_attempts === undefined) row.recording_attempts = 0;
    }

    // salon_staff: working_days may be a JSON string; parse if needed
    if (table === 'salon_staff') {
      if (row.working_days === undefined) row.working_days = [1, 2, 3, 4, 5, 6];
      if (row.working_hours_start === undefined) row.working_hours_start = '09:00';
      if (row.working_hours_end === undefined) row.working_hours_end = '18:00';
      if (typeof row.working_days === 'string') {
        try { row.working_days = JSON.parse(row.working_days); } catch { /* keep as-is */ }
      }
    }

    // salon_services defaults
    if (table === 'salon_services') {
      if (row.is_active === undefined) row.is_active = true;
      if (row.price === undefined) row.price = 0;
      if (row.duration_minutes === undefined) row.duration_minutes = 30;
    }

    // salon_staff_services: composite primary key (staff_id + service_id)
    if (table === 'salon_staff_services') {
      // Use composite key as map key instead of a generated id
      const compositeKey = `${row.staff_id}::${row.service_id}`;
      // Check for duplicate
      for (const existing of tableData.values()) {
        if (existing.staff_id === row.staff_id && existing.service_id === row.service_id) {
          throw new Error(`duplicate key value violates unique constraint "salon_staff_services_pkey"`);
        }
      }
      const hadKey = tableData.has(compositeKey);
      const prevRow = hadKey ? { ...tableData.get(compositeKey) } : undefined;
      tableData.set(compositeKey, row);
      if (this.activeTxUndo) {
        this.activeTxUndo.push(() => {
          if (hadKey && prevRow) tableData.set(compositeKey, prevRow);
          else tableData.delete(compositeKey);
        });
      }
      return { rows: [row] as T[], rowCount: 1 };
    }

    // Check unique constraints
    if (table === 'users' && row.email) {
      for (const existing of tableData.values()) {
        if (existing.email === row.email) {
          throw new Error(`duplicate key value violates unique constraint "users_email_key"`);
        }
      }
    }
    if (table === 'organizations' && row.slug) {
      for (const existing of tableData.values()) {
        if (existing.slug === row.slug) {
          throw new Error(`duplicate key value violates unique constraint "organizations_slug_key"`);
        }
      }
    }
    if (table === 'organization_memberships' && row.organization_id && row.user_id) {
      for (const existing of tableData.values()) {
        if (existing.organization_id === row.organization_id && existing.user_id === row.user_id) {
          throw new Error(`duplicate key value violates unique constraint "uq_org_user"`);
        }
      }
    }
    if (table === 'conversation_messages' && row.conversation_id && row.client_message_id) {
      for (const existing of tableData.values()) {
        if (existing.conversation_id === row.conversation_id && existing.client_message_id === row.client_message_id) {
          // Idempotency: return existing row without duplicating
          return { rows: [existing] as T[], rowCount: 1 };
        }
      }
    }
    if (table === 'trial_redemptions' && row.normalized_email) {
      for (const existing of tableData.values()) {
        if (existing.normalized_email === row.normalized_email) {
          throw new Error(`duplicate key value violates unique constraint "idx_trial_redemptions_email"`);
        }
      }
    }
    if (table === 'trial_notifications' && row.idempotency_key) {
      for (const existing of tableData.values()) {
        if (existing.idempotency_key === row.idempotency_key) {
          throw new Error(`duplicate key value violates unique constraint "idx_trial_notifications_idemp"`);
        }
      }
    }
    if (table === 'organization_voice_assistants' && row.organization_id) {
      for (const existing of tableData.values()) {
        if (existing.organization_id === row.organization_id) {
          throw new Error('duplicate key value violates unique constraint "organization_voice_assistants_pkey"');
        }
      }
    }
    if (table === 'voice_phone_numbers') {
      if (row.phone_number) {
        for (const existing of tableData.values()) {
          if (existing.phone_number === row.phone_number) {
            throw new Error(`duplicate key value violates unique constraint "uq_voice_phone_number"`);
          }
        }
      }
      if (row.organization_id && row.idempotency_key) {
        for (const existing of tableData.values()) {
          if (existing.organization_id === row.organization_id && existing.idempotency_key === row.idempotency_key) {
            throw new Error(`duplicate key value violates unique constraint "idx_voice_phone_org_idempotency"`);
          }
        }
      }
    }
    if (table === 'voice_call_records' && row.provider_call_id) {
      for (const existing of tableData.values()) {
        if (existing.provider_call_id === row.provider_call_id) {
          throw new Error('duplicate key value violates unique constraint "uq_voice_provider_call_id"');
        }
      }
    }
    if (table === 'voice_sessions' && row.call_id) {
      for (const existing of tableData.values()) {
        if (existing.call_id === row.call_id) {
          throw new Error('duplicate key value violates unique constraint "uq_voice_sessions_call_id"');
        }
      }
    }
    if (table === 'voice_lead_notifications' && row.call_id) {
      for (const existing of tableData.values()) {
        if (existing.call_id === row.call_id) {
          throw new Error('duplicate key value violates unique constraint "uq_voice_lead_notif_call_id"');
        }
      }
    }
    if (table === 'websites') {
      if (row.version === undefined) row.version = 1;
      if (row.receptionist_enabled === undefined) row.receptionist_enabled = true;
      if (row.published_revision_id === undefined) row.published_revision_id = null;
      if (row.published_at === undefined) row.published_at = null;
      if (row.published_url === undefined) row.published_url = null;
      if (row.slug) {
        for (const existing of tableData.values()) {
          if (existing.slug === row.slug) {
            throw new Error('duplicate key value violates unique constraint "websites_slug_key"');
          }
        }
      }
    }
    if (table === 'website_pages' && row.website_id && row.slug) {
      for (const existing of tableData.values()) {
        if (existing.website_id === row.website_id && existing.slug === row.slug) {
          throw new Error('duplicate key value violates unique constraint "uq_website_page_slug"');
        }
      }
    }
    if (table === 'website_domains' && row.domain) {
      for (const existing of tableData.values()) {
        if (existing.domain === row.domain) {
          throw new Error('duplicate key value violates unique constraint "website_domains_domain_key"');
        }
      }
    }
    if (table === 'website_entitlements' && row.organization_id) {
      if (row.billing_status === undefined) row.billing_status = 'FREE';
      if (row.cancel_at_period_end === undefined) row.cancel_at_period_end = false;
      for (const existing of tableData.values()) {
        if (existing.organization_id === row.organization_id) {
          throw new Error('duplicate key value violates unique constraint "website_entitlements_organization_id_key"');
        }
      }
    }
    if (table === 'website_domains' && row.domain) {
      for (const existing of tableData.values()) {
        if (existing.domain === row.domain) {
          throw new Error('duplicate key value violates unique constraint "website_domains_domain_key"');
        }
      }
    }

    const hadKey = tableData.has(row.id);
    const prevRow = hadKey ? { ...tableData.get(row.id) } : undefined;
    tableData.set(row.id, row);
    if (this.activeTxUndo) {
      this.activeTxUndo.push(() => {
        if (hadKey && prevRow) tableData.set(row.id, prevRow);
        else tableData.delete(row.id);
      });
    }
    return { rows: [row] as T[], rowCount: 1 };
  }

  private handleUpdate<T>(sql: string, params: any[]): DBResult<T> {
    const tableMatch = sql.match(/UPDATE\s+([a-zA-Z0-9_]+)/i);
    if (!tableMatch) return { rows: [], rowCount: 0 };
    const table = tableMatch[1].toLowerCase();
    const tableData = this.tables.get(table);
    if (!tableData) return { rows: [], rowCount: 0 };

    const setMatch = sql.match(/SET\s+(.+?)\s+WHERE/i);
    if (!setMatch) return { rows: [], rowCount: 0 };

    const setClauseStr = setMatch[1];
    const setClauses: string[] = [];
    let currentClause = '';
    let parenDepth = 0;
    let inQuotes = false;
    for (let i = 0; i < setClauseStr.length; i++) {
      const char = setClauseStr[i];
      if (char === "'" && (i === 0 || setClauseStr[i - 1] !== '\\')) {
        inQuotes = !inQuotes;
      }
      if (!inQuotes) {
        if (char === '(') parenDepth++;
        else if (char === ')') parenDepth--;
      }
      if (char === ',' && parenDepth === 0 && !inQuotes) {
        setClauses.push(currentClause.trim());
        currentClause = '';
      } else {
        currentClause += char;
      }
    }
    if (currentClause.trim()) setClauses.push(currentClause.trim());

    let updatedCount = 0;
    const updatedRows: any[] = [];

    for (const [id, row] of tableData.entries()) {
      if (this.evaluateWhere(sql, row, params)) {
        const snapshot = { ...row };
        if (this.activeTxUndo) {
          this.activeTxUndo.push(() => tableData.set(id, snapshot));
        }
        setClauses.forEach(clause => {
          const eqIdx = clause.indexOf('=');
          if (eqIdx === -1) return;
          const col = clause.substring(0, eqIdx).trim().toLowerCase();
          const valPlaceholder = clause.substring(eqIdx + 1).trim();

          if (/^COALESCE\(/i.test(valPlaceholder)) {
            // Handle arithmetic suffix like COALESCE(col, 0) + 1
            const arithmeticMatch = valPlaceholder.match(/^(COALESCE\([^)]+\))\s*([+\-]\s*\d+)?$/i);
            const coalesceExpr = arithmeticMatch ? arithmeticMatch[1] : valPlaceholder;
            const arithmeticSuffix = arithmeticMatch && arithmeticMatch[2] ? arithmeticMatch[2].trim() : null;

            const inner = coalesceExpr.replace(/^COALESCE\(/i, '').replace(/\)$/, '');
            const innerParts = inner.split(',').map(s => s.trim());
            let resolvedVal: any = null;
            for (const part of innerParts) {
              if (part.startsWith('$')) {
                const pIdx = parseInt(part.substring(1), 10) - 1;
                if (params[pIdx] !== undefined && params[pIdx] !== null) {
                  resolvedVal = params[pIdx];
                  break;
                }
              } else if (part.toLowerCase() === col) {
                resolvedVal = row[col] !== undefined && row[col] !== null ? row[col] : null;
                if (resolvedVal !== null) break;
              } else if (/^\d+$/.test(part.trim())) {
                resolvedVal = Number(part.trim());
                break;
              } else {
                resolvedVal = part.replace(/'/g, '');
                break;
              }
            }
            // Apply arithmetic suffix (e.g. + 1 or - 1)
            if (arithmeticSuffix && resolvedVal !== null) {
              const num = parseFloat(String(resolvedVal));
              if (!isNaN(num)) {
                const delta = parseFloat(arithmeticSuffix.replace(/\s+/g, ''));
                resolvedVal = num + delta;
              }
            }
            row[col] = resolvedVal;
          } else if (valPlaceholder.startsWith('$')) {
            const pIdx = parseInt(valPlaceholder.substring(1), 10) - 1;
            row[col] = params[pIdx];
          } else if (valPlaceholder.toUpperCase() === 'CURRENT_TIMESTAMP' || valPlaceholder.toUpperCase() === 'NOW()') {
            row[col] = new Date().toISOString();
          } else if (valPlaceholder.toUpperCase() === 'TRUE') {
            row[col] = true;
          } else if (valPlaceholder.toUpperCase() === 'FALSE') {
            row[col] = false;
          } else if (valPlaceholder.toUpperCase() === 'NULL') {
            row[col] = null;
          } else if (row[valPlaceholder.toLowerCase()] !== undefined) {
            row[col] = row[valPlaceholder.toLowerCase()];
          } else {
            row[col] = valPlaceholder.replace(/'/g, '');
          }
        });
        row.updated_at = new Date().toISOString();
        updatedRows.push(row);
        updatedCount++;
      }
    }

    return { rows: updatedRows as T[], rowCount: updatedCount };
  }

  private handleDelete<T>(sql: string, params: any[]): DBResult<T> {
    const tableMatch = sql.match(/DELETE FROM\s+([a-zA-Z0-9_]+)/i);
    if (!tableMatch) return { rows: [], rowCount: 0 };
    const table = tableMatch[1].toLowerCase();
    const tableData = this.tables.get(table);
    if (!tableData) return { rows: [], rowCount: 0 };

    let deletedCount = 0;
    for (const [id, row] of Array.from(tableData.entries())) {
      if (this.evaluateWhere(sql, row, params)) {
        const snapshot = { ...row };
        if (this.activeTxUndo) {
          this.activeTxUndo.push(() => tableData.set(id, snapshot));
        }
        tableData.delete(id);
        deletedCount++;
      }
    }
    return { rows: [], rowCount: deletedCount };
  }

  private splitTopLevelClause(clause: string, delimiter: 'OR' | 'AND'): string[] {
    const result: string[] = [];
    let current = '';
    let depth = 0;
    let inQuotes = false;
    const regex = new RegExp(`^\\s+${delimiter}\\s+`, 'i');

    for (let i = 0; i < clause.length; i++) {
      const ch = clause[i];
      if (ch === "'" && (i === 0 || clause[i - 1] !== '\\')) {
        inQuotes = !inQuotes;
      }
      if (!inQuotes) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;

        if (depth === 0) {
          const rest = clause.slice(i);
          const match = rest.match(regex);
          if (match) {
            result.push(current.trim());
            current = '';
            i += match[0].length - 1;
            continue;
          }
        }
      }
      current += ch;
    }
    if (current.trim()) result.push(current.trim());
    return result;
  }

  private stripOuterParens(str: string): string {
    let s = str.trim();
    while (s.startsWith('(') && s.endsWith(')')) {
      let depth = 0;
      let balanced = true;
      for (let i = 0; i < s.length - 1; i++) {
        if (s[i] === '(') depth++;
        else if (s[i] === ')') depth--;
        if (depth === 0) {
          balanced = false;
          break;
        }
      }
      if (balanced) {
        s = s.slice(1, -1).trim();
      } else {
        break;
      }
    }
    return s;
  }

  private evaluateCondition(clause: string, row: any, params: any[]): boolean {
    const cleanClause = this.stripOuterParens(clause);

    // 1. Check top-level OR clauses
    const orBranches = this.splitTopLevelClause(cleanClause, 'OR');
    if (orBranches.length > 1) {
      return orBranches.some(branch => this.evaluateCondition(branch, row, params));
    }

    // 2. Check top-level AND clauses
    const andBranches = this.splitTopLevelClause(cleanClause, 'AND');
    if (andBranches.length > 1) {
      return andBranches.every(branch => this.evaluateCondition(branch, row, params));
    }

    // 3. Leaf condition
    return this.evaluateSingleCondition(cleanClause, row, params);
  }

  private evaluateWhere(sql: string, row: any, params: any[]): boolean {
    const whereMatch = sql.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|\s+GROUP BY|$)/i);
    if (!whereMatch) return true;

    const whereClause = whereMatch[1].trim();
    return this.evaluateCondition(whereClause, row, params);
  }

  private evaluateAndConditions(clause: string, row: any, params: any[]): boolean {
    return this.evaluateCondition(clause, row, params);
  }

  private evaluateSingleCondition(cond: string, row: any, params: any[]): boolean {
    // Check NOT IN condition e.g. release_status NOT IN ('RELEASE_PENDING', 'RELEASED')
    const notInMatch = cond.match(/([a-zA-Z0-9_.()]+)\s+NOT\s+IN\s*\(([^)]+)\)/i);
    if (notInMatch) {
      let col = notInMatch[1].trim().toLowerCase();
      if (col.startsWith('lower(') && col.endsWith(')')) {
        col = col.substring(6, col.length - 1).trim();
      }
      if (col.includes('.')) col = col.split('.')[1];
      const disallowedValues = notInMatch[2].split(',').map(v => v.trim().replace(/'/g, ''));
      const rowVal = String(row[col] ?? '');
      return !disallowedValues.includes(rowVal);
    }

    // Check IN condition e.g. status IN ('CONFIRMED', 'REQUESTED')
    const inMatch = cond.match(/([a-zA-Z0-9_.()]+)\s+IN\s*\(([^)]+)\)/i);
    if (inMatch) {
      let col = inMatch[1].trim().toLowerCase();
      if (col.startsWith('lower(') && col.endsWith(')')) {
        col = col.substring(6, col.length - 1).trim();
      }
      if (col.includes('.')) col = col.split('.')[1];
      const allowedValues = inMatch[2].split(',').map(v => v.trim().replace(/'/g, ''));
      const rowVal = String(row[col] || '');
      return allowedValues.includes(rowVal);
    }

    const eqMatch = cond.match(/^\s*(.+?)\s*(=|!=|<>|\bLIKE\b|\bILIKE\b|>=|<=|>|<|\bIS NOT\b|\bIS\b)\s*(.+)$/i);
    if (!eqMatch) return true;

    let col = eqMatch[1].trim().toLowerCase();
    let isLowerCol = false;
    let coalesceDefault: any = undefined;
    if (col.startsWith('coalesce(') && col.endsWith(')')) {
      const parts = col.substring(9, col.length - 1).split(',');
      col = parts[0].trim();
      if (parts.length > 1) {
        const rawDef = parts[1].trim().replace(/'/g, '');
        if (/^\d+(\.\d+)?$/.test(rawDef)) {
          coalesceDefault = Number(rawDef);
        } else if (rawDef.toUpperCase() === 'NULL') {
          coalesceDefault = null;
        } else {
          coalesceDefault = rawDef;
        }
      }
    }
    if (col.startsWith('lower(') && col.endsWith(')')) {
      isLowerCol = true;
      col = col.substring(6, col.length - 1).trim();
      if (col.startsWith('trim(') && col.endsWith(')')) {
        col = col.substring(5, col.length - 1).trim();
      }
    }
    if (col.includes('.')) col = col.split('.')[1];
    const op = eqMatch[2].trim().toUpperCase();
    let targetValStr = eqMatch[3].trim();

    let targetVal: any;
    if (targetValStr.startsWith('$')) {
      const pIdx = parseInt(targetValStr.substring(1), 10) - 1;
      targetVal = params[pIdx];
    } else if (targetValStr === 'NULL') {
      targetVal = null;
    } else if (targetValStr.toUpperCase() === 'CURRENT_TIMESTAMP' || targetValStr.toUpperCase() === 'NOW()') {
      targetVal = new Date().toISOString();
    } else if (targetValStr === 'TRUE') {
      targetVal = true;
    } else if (targetValStr === 'FALSE') {
      targetVal = false;
    } else if (/^\d+(\.\d+)?$/.test(targetValStr)) {
      targetVal = Number(targetValStr);
    } else {
      targetVal = targetValStr.replace(/'/g, '');
    }

    let rowVal = row[col];
    if ((rowVal === null || rowVal === undefined) && coalesceDefault !== undefined) {
      rowVal = coalesceDefault;
    }
    if (isLowerCol && typeof rowVal === 'string') {
      rowVal = rowVal.toLowerCase();
    }
    if (isLowerCol && typeof targetVal === 'string') {
      targetVal = targetVal.toLowerCase();
    }

    if (op === '=') {
      if (rowVal === null || rowVal === undefined || targetVal === null || targetVal === undefined) {
        return false;
      }
      return rowVal == targetVal;
    } else if (op === '!=' || op === '<>') {
      if (rowVal === null || rowVal === undefined || targetVal === null || targetVal === undefined) {
        return false;
      }
      return rowVal != targetVal;
    } else if (op === 'IS') {
      if (targetValStr.toUpperCase() === 'NOT NULL') return rowVal !== null && rowVal !== undefined;
      if (targetVal === null) return rowVal === null || rowVal === undefined;
      return rowVal === targetVal;
    } else if (op === 'IS NOT') {
      if (targetVal === null || targetValStr.toUpperCase() === 'NULL') return rowVal !== null && rowVal !== undefined;
      return rowVal !== targetVal;
    } else if (op === 'LIKE' || op === 'ILIKE') {
      const pattern = String(targetVal).replace(/%/g, '.*');
      const regex = new RegExp(pattern, op === 'ILIKE' ? 'i' : '');
      return regex.test(String(rowVal || ''));
    } else if (op === '>=') {
      return rowVal >= targetVal;
    } else if (op === '<=') {
      return rowVal <= targetVal;
    } else if (op === '>') {
      return rowVal > targetVal;
    } else if (op === '<') {
      return rowVal < targetVal;
    }

    return true;
  }
}

// Database Singleton Factory
let dbInstance: IDatabase | null = null;

export function getDatabase(): IDatabase {
  const forceEmbedded =
    process.env.USE_EMBEDDED_DB?.trim() === 'true' ||
    process.env.NODE_ENV === 'test';

  if (forceEmbedded) {
    if (!dbInstance || !(dbInstance instanceof EmbeddedDatabase)) {
      dbInstance = new EmbeddedDatabase();
    }
    return dbInstance;
  }

  if (!dbInstance) {
    const dbUrl = process.env.DATABASE_URL;
    const isProduction = process.env.NODE_ENV === 'production';

    const hasRealPassword =
      dbUrl &&
      !dbUrl.includes('placeholder') &&
      !dbUrl.includes('[YOUR-PASSWORD]') &&
      !dbUrl.includes('[password]') &&
      !dbUrl.includes('yourdbpassword') &&
      !dbUrl.includes(':yourpassword@');

    if (hasRealPassword && dbUrl) {
      const sanitizedUrl = dbUrl.replace(/\/\/[^@]+@/, '//***:***@');
      console.log(`[DB] Database: PostgreSQL/Supabase (${sanitizedUrl})`);
      dbInstance = new PostgresDatabase(dbUrl);
    } else {
      if (isProduction) {
        throw new Error(
          '[DB] FATAL ERROR: DATABASE_URL is required in production mode. Embedded in-memory database cannot be used in production.'
        );
      }
      console.log('[DB] Database: Embedded In-Memory (Development/Test Mode only)');
      dbInstance = new EmbeddedDatabase();
    }
  }
  return dbInstance;
}

export const db: IDatabase = new Proxy({} as IDatabase, {
  get(_target, prop) {
    const currentDb = getDatabase();
    const val = (currentDb as any)[prop];
    if (typeof val === 'function') {
      return val.bind(currentDb);
    }
    return val;
  }
});

