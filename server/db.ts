import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { config } from './config.ts'
import type {
  ListTasksQuery,
  ReviewRound,
  ReviewStatus,
  TaskPatch,
  TaskRow,
  TaskStats,
} from './types.ts'

let db: DatabaseSync

function nowIso(): string {
  return new Date().toISOString()
}

function tableColumns(): Set<string> {
  const rows = db.prepare('PRAGMA table_info(tasks)').all() as Array<{ name: string }>
  return new Set(rows.map((r) => r.name))
}

/** 旧审核状态 → 新模型 */
function migrateLegacyReviewStatus(raw: string): {
  review_round: ReviewRound
  review_status: ReviewStatus
} {
  switch (raw) {
    case 'pending_review':
    case 're_review':
    case 'pending':
      return { review_round: 1, review_status: 'pending' }
    case 'need_revision':
    case 'rejected':
      return { review_round: 1, review_status: 'need_revision' }
    case 'approved':
      return { review_round: 2, review_status: 'approved' }
    default:
      return { review_round: 1, review_status: 'pending' }
  }
}

function migrateSchema(): void {
  const cols = tableColumns()
  if (!cols.has('review_round')) {
    db.exec(
      `ALTER TABLE tasks ADD COLUMN review_round INTEGER NOT NULL DEFAULT 1`,
    )
  }
  if (cols.has('group_name')) {
    try {
      db.exec('ALTER TABLE tasks DROP COLUMN group_name')
    } catch {
      // 旧 SQLite 若不支持 DROP COLUMN，保留废列但业务代码不再读写
    }
  }
  if (!cols.has('source_file_url')) {
    db.exec('ALTER TABLE tasks ADD COLUMN source_file_url TEXT')
  }
  if (!cols.has('source_file_name')) {
    db.exec('ALTER TABLE tasks ADD COLUMN source_file_name TEXT')
  }

  const rows = db
    .prepare('SELECT id, review_status, review_round FROM tasks')
    .all() as Array<{ id: number; review_status: string; review_round: number }>

  const update = db.prepare(
    `UPDATE tasks SET review_round = @review_round, review_status = @review_status WHERE id = @id`,
  )

  for (const row of rows) {
    if (
      row.review_status === 'pending' ||
      row.review_status === 'need_revision' ||
      row.review_status === 'approved'
    ) {
      // 整单完成必须落在二审；纠正「approved 却仍 round=1」的历史数据
      const round: ReviewRound =
        row.review_status === 'approved' ? 2 : row.review_round === 2 ? 2 : 1
      if (row.review_round !== round) {
        update.run({
          id: row.id,
          review_round: round,
          review_status: row.review_status,
        })
      }
      continue
    }
    const migrated = migrateLegacyReviewStatus(row.review_status)
    update.run({
      id: row.id,
      review_round: migrated.review_round,
      review_status: migrated.review_status,
    })
  }
}

/**
 * 根据审核操作推进轮次：
 * - 一审通过 → 直接记为 round=2 + approved（整单完成；二审字段保留，界面暂不展示二审待审）
 * - 二审通过 → 保持 round=2, approved
 * - 二审需修改 → 回到一审 need_revision
 */
export function applyReviewTransition(
  current: TaskRow,
  nextStatus: ReviewStatus,
  explicitRound?: ReviewRound,
): { review_round: ReviewRound; review_status: ReviewStatus } {
  const round = explicitRound ?? current.review_round

  if (nextStatus === 'approved' && round === 1) {
    return { review_round: 2, review_status: 'approved' }
  }
  if (nextStatus === 'need_revision' && round === 2) {
    return { review_round: 1, review_status: 'need_revision' }
  }
  return {
    review_round: round,
    review_status: nextStatus,
  }
}

export function initDb(): DatabaseSync {
  fs.mkdirSync(path.dirname(config.sqlitePath), { recursive: true })
  db = new DatabaseSync(config.sqlitePath)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      case_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      producer TEXT NOT NULL DEFAULT '',
      reviewer TEXT,
      production_status TEXT NOT NULL DEFAULT 'not_started',
      review_round INTEGER NOT NULL DEFAULT 1,
      review_status TEXT NOT NULL DEFAULT 'pending',
      submit_status TEXT NOT NULL DEFAULT 'pending',
      review_comment_1 TEXT,
      review_comment_2 TEXT,
      description TEXT,
      deadline TEXT,
      duration_sec REAL,
      source_file_url TEXT,
      source_file_name TEXT,
      file_url TEXT,
      file_name TEXT,
      submit_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_by TEXT,
      updated_by TEXT
    );
  `)

  // 旧库可能尚无 review_round，须先迁移再建依赖该列的索引
  migrateSchema()

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_producer ON tasks(producer);
    CREATE INDEX IF NOT EXISTS idx_tasks_review_status ON tasks(review_status);
    CREATE INDEX IF NOT EXISTS idx_tasks_review_round ON tasks(review_round);
    CREATE INDEX IF NOT EXISTS idx_tasks_production_status ON tasks(production_status);
  `)

  const count = db.prepare('SELECT COUNT(*) AS c FROM tasks').get() as { c: number }
  if (count.c === 0) {
    seedSampleTasks()
  }
  return db
}

function seedSampleTasks(): void {
  const insert = db.prepare(`
    INSERT INTO tasks (
      case_code, title, producer, reviewer,
      production_status, review_round, review_status, submit_status,
      review_comment_1, description, deadline, duration_sec, file_url,
      created_at, updated_at, created_by, updated_by
    ) VALUES (
      @case_code, @title, @producer, @reviewer,
      @production_status, @review_round, @review_status, @submit_status,
      @review_comment_1, @description, @deadline, @duration_sec, @file_url,
      @created_at, @updated_at, @created_by, @updated_by
    )
  `)
  const ts = nowIso()
  const samples = [
    {
      case_code: 'Case230001',
      title: 'Case230001',
      producer: '王伯心',
      reviewer: null,
      production_status: 'completed',
      review_round: 1,
      review_status: 'pending',
      submit_status: 'submitted',
      review_comment_1: null,
      description: '示例：一审待审。',
      deadline: null,
      duration_sec: 30,
      file_url: null,
      created_at: ts,
      updated_at: ts,
      created_by: 'system',
      updated_by: 'system',
    },
    {
      case_code: 'Case230002',
      title: 'Case230002',
      producer: '郑凯文',
      reviewer: null,
      production_status: 'completed',
      review_round: 2,
      review_status: 'approved',
      submit_status: 'submitted',
      review_comment_1: null,
      description: '示例：二审已通过，整单完成。',
      deadline: null,
      duration_sec: 46,
      file_url: null,
      created_at: ts,
      updated_at: ts,
      created_by: 'system',
      updated_by: 'system',
    },
    {
      case_code: 'Case230003',
      title: 'Case230003',
      producer: '王伯心',
      reviewer: null,
      production_status: 'in_progress',
      review_round: 1,
      review_status: 'need_revision',
      submit_status: 'submitted',
      review_comment_1: '镜头节奏偏快，请按参考片调整。',
      description: null,
      deadline: null,
      duration_sec: null,
      file_url: null,
      created_at: ts,
      updated_at: ts,
      created_by: 'system',
      updated_by: 'system',
    },
  ]
  for (const row of samples) {
    insert.run(row)
  }
}

export function getDb(): DatabaseSync {
  if (!db) throw new Error('数据库尚未初始化')
  return db
}

function normalizeRow(row: TaskRow): TaskRow {
  return {
    ...row,
    review_round: (row.review_round === 2 ? 2 : 1) as ReviewRound,
  }
}

export function listTasks(query: ListTasksQuery): TaskRow[] {
  const where: string[] = []
  const params: Record<string, string | number> = {}

  if (query.tab === 'mine' && query.username) {
    where.push('producer = @username')
    params.username = query.username
  } else if (query.tab === 'review') {
    where.push(`submit_status = 'submitted' AND review_status = 'pending'`)
    if (query.username) {
      where.push(`(reviewer IS NULL OR reviewer = '' OR reviewer = @reviewer)`)
      params.reviewer = query.username
    }
  }

  if (query.keyword) {
    where.push('(case_code LIKE @keyword OR title LIKE @keyword)')
    params.keyword = `%${query.keyword}%`
  }
  if (query.producer) {
    where.push('producer = @producerFilter')
    params.producerFilter = query.producer
  }
  if (query.productionStatus) {
    where.push('production_status = @productionStatus')
    params.productionStatus = query.productionStatus
  }
  if (query.reviewStatus) {
    where.push('review_status = @reviewStatus')
    params.reviewStatus = query.reviewStatus
  }
  if (query.reviewRound) {
    where.push('review_round = @reviewRound')
    params.reviewRound = Number(query.reviewRound)
  }
  if (query.submitStatus) {
    where.push('submit_status = @submitStatus')
    params.submitStatus = query.submitStatus
  }

  const sql = `
    SELECT * FROM tasks
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY updated_at DESC, id DESC
  `
  const stmt = getDb().prepare(sql)
  const rows = (
    Object.keys(params).length ? stmt.all(params) : stmt.all()
  ) as TaskRow[]
  return rows.map(normalizeRow)
}

export function getTaskStats(): TaskStats {
  const row = getDb()
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN production_status = 'in_progress' THEN 1 ELSE 0 END) AS inProduction,
        SUM(CASE WHEN submit_status = 'submitted' AND review_status = 'pending' THEN 1 ELSE 0 END) AS pendingReview,
        SUM(CASE WHEN review_round = 2 AND review_status = 'approved' THEN 1 ELSE 0 END) AS completed
      FROM tasks
    `,
    )
    .get() as {
    total: number
    inProduction: number
    pendingReview: number
    completed: number
  }
  return {
    total: row.total || 0,
    inProduction: row.inProduction || 0,
    pendingReview: row.pendingReview || 0,
    completed: row.completed || 0,
  }
}

export function getTaskById(id: number): TaskRow | undefined {
  const row = getDb().prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
    | TaskRow
    | undefined
  return row ? normalizeRow(row) : undefined
}

export function getTaskByCaseCode(caseCode: string): TaskRow | undefined {
  const row = getDb()
    .prepare('SELECT * FROM tasks WHERE case_code = ?')
    .get(caseCode) as TaskRow | undefined
  return row ? normalizeRow(row) : undefined
}

export function updateTask(
  id: number,
  patch: TaskPatch,
  username: string,
  options: { applyTransition?: boolean } = {},
): TaskRow | undefined {
  const applyTransition = options.applyTransition !== false
  const current = getTaskById(id)
  if (!current) return undefined

  // 去掉 undefined，避免展开后把已有字段冲成 undefined 导致写库失败
  const cleanPatch = Object.fromEntries(
    Object.entries(patch).filter(([, v]) => v !== undefined),
  ) as TaskPatch

  let next: TaskRow = {
    ...current,
    ...cleanPatch,
    updated_at: nowIso(),
    updated_by: username || current.updated_by,
  }

  if (cleanPatch.review_status !== undefined && applyTransition) {
    const transition = applyReviewTransition(
      current,
      cleanPatch.review_status,
      cleanPatch.review_round,
    )
    next = {
      ...next,
      review_round: transition.review_round,
      review_status: transition.review_status,
      // 实际操作审核时，用当前用户记作审核人（请求体可显式覆盖）
      reviewer:
        cleanPatch.reviewer !== undefined
          ? cleanPatch.reviewer
          : username.trim() || next.reviewer,
    }
    if (
      transition.review_round === 2 &&
      transition.review_status === 'approved'
    ) {
      next.production_status = 'completed'
    }
  } else if (cleanPatch.review_round !== undefined) {
    next.review_round = cleanPatch.review_round === 2 ? 2 : 1
  }

  getDb()
    .prepare(
      `
      UPDATE tasks SET
        title = @title,
        producer = @producer,
        reviewer = @reviewer,
        production_status = @production_status,
        review_round = @review_round,
        review_status = @review_status,
        submit_status = @submit_status,
        review_comment_1 = @review_comment_1,
        review_comment_2 = @review_comment_2,
        description = @description,
        deadline = @deadline,
        duration_sec = @duration_sec,
        source_file_url = @source_file_url,
        source_file_name = @source_file_name,
        file_url = @file_url,
        file_name = @file_name,
        submit_note = @submit_note,
        updated_at = @updated_at,
        updated_by = @updated_by
      WHERE id = @id
    `,
    )
    .run({
      id: next.id,
      title: next.title,
      producer: next.producer,
      reviewer: next.reviewer,
      production_status: next.production_status,
      review_round: next.review_round,
      review_status: next.review_status,
      submit_status: next.submit_status,
      review_comment_1: next.review_comment_1,
      review_comment_2: next.review_comment_2,
      description: next.description,
      deadline: next.deadline,
      duration_sec: next.duration_sec,
      source_file_url: next.source_file_url,
      source_file_name: next.source_file_name,
      file_url: next.file_url,
      file_name: next.file_name,
      submit_note: next.submit_note,
      updated_at: next.updated_at,
      updated_by: next.updated_by,
    })

  return getTaskById(id)
}

export function submitTask(id: number, username: string): TaskRow | undefined {
  const current = getTaskById(id)
  if (!current) return undefined

  // 送审成片优先；若尚未填成片但已有原片，则用原片作为本次送审文件
  let fileUrl = current.file_url
  let fileName = current.file_name
  if (!fileUrl && current.source_file_url) {
    fileUrl = current.source_file_url
    fileName = current.source_file_name || fileName
  }
  if (!fileUrl) {
    throw new Error('请先上传成片（或原片）再提交审核')
  }

  // 提交后：进入待审，由审核人处理；制作中未开始则改为进行中
  return updateTask(
    id,
    {
      file_url: fileUrl,
      file_name: fileName,
      submit_status: 'submitted',
      review_status: 'pending',
      review_round: current.review_round === 2 ? 2 : 1,
      production_status:
        current.production_status === 'not_started'
          ? 'in_progress'
          : current.production_status,
    },
    username,
    { applyTransition: false },
  )
}

export interface ImportTaskInput {
  case_code: string
  title?: string
  producer?: string
  reviewer?: string
  production_status?: string
  review_round?: number
  review_status?: string
  submit_status?: string
  review_comment_1?: string
  review_comment_2?: string
  description?: string
  deadline?: string
  duration_sec?: number | null
  source_file_url?: string
  source_file_name?: string
  file_url?: string
  submit_note?: string
}

const PRODUCTION_STATUSES = new Set([
  'not_started',
  'in_progress',
  'completed',
])
const REVIEW_STATUSES = new Set(['pending', 'need_revision', 'approved'])
const SUBMIT_STATUSES = new Set(['pending', 'submitted'])

function resolveImportReview(
  input: ImportTaskInput,
  existing?: TaskRow,
): { review_round: ReviewRound; review_status: ReviewStatus } {
  const rawStatus = input.review_status || ''
  if (REVIEW_STATUSES.has(rawStatus)) {
    const round =
      input.review_round === 2
        ? 2
        : input.review_round === 1
          ? 1
          : rawStatus === 'approved'
            ? 2
            : existing?.review_round || 1
    return {
      review_round: round as ReviewRound,
      review_status: rawStatus as ReviewStatus,
    }
  }
  if (rawStatus) {
    return migrateLegacyReviewStatus(rawStatus)
  }
  return {
    review_round: existing?.review_round || 1,
    review_status: existing?.review_status || 'pending',
  }
}

export function upsertImportedTask(
  input: ImportTaskInput,
  username: string,
): { action: 'inserted' | 'updated'; task: TaskRow } {
  const caseCode = input.case_code.trim()
  if (!caseCode) throw new Error('缺少剧名场次 case_code')

  const existing = getTaskByCaseCode(caseCode)
  const productionStatus = PRODUCTION_STATUSES.has(input.production_status || '')
    ? input.production_status!
    : existing?.production_status || 'not_started'
  const submitStatus = SUBMIT_STATUSES.has(input.submit_status || '')
    ? input.submit_status!
    : existing?.submit_status || 'pending'
  const review = resolveImportReview(input, existing)

  if (existing) {
    const task = updateTask(
      existing.id,
      {
        title: input.title?.trim() || existing.title,
        producer: input.producer ?? existing.producer,
        reviewer: input.reviewer ?? existing.reviewer,
        production_status: productionStatus as TaskRow['production_status'],
        review_round: review.review_round,
        review_status: review.review_status,
        submit_status: submitStatus as TaskRow['submit_status'],
        review_comment_1: input.review_comment_1 ?? existing.review_comment_1,
        review_comment_2: input.review_comment_2 ?? existing.review_comment_2,
        description: input.description ?? existing.description,
        deadline: input.deadline ?? existing.deadline,
        duration_sec:
          input.duration_sec === undefined
            ? existing.duration_sec
            : input.duration_sec,
        source_file_url: input.source_file_url ?? existing.source_file_url,
        source_file_name: input.source_file_name ?? existing.source_file_name,
        file_url: input.file_url ?? existing.file_url,
        submit_note: input.submit_note ?? existing.submit_note,
      },
      username,
      { applyTransition: false },
    )!
    return { action: 'updated', task }
  }

  const ts = nowIso()
  const result = getDb()
    .prepare(
      `
      INSERT INTO tasks (
        case_code, title, producer, reviewer,
        production_status, review_round, review_status, submit_status,
        review_comment_1, review_comment_2, description, deadline,
        duration_sec, source_file_url, source_file_name, file_url, submit_note,
        created_at, updated_at, created_by, updated_by
      ) VALUES (
        @case_code, @title, @producer, @reviewer,
        @production_status, @review_round, @review_status, @submit_status,
        @review_comment_1, @review_comment_2, @description, @deadline,
        @duration_sec, @source_file_url, @source_file_name, @file_url, @submit_note,
        @created_at, @updated_at, @created_by, @updated_by
      )
    `,
    )
    .run({
      case_code: caseCode,
      title: input.title?.trim() || caseCode,
      producer: input.producer || '',
      reviewer: input.reviewer || null,
      production_status: productionStatus,
      review_round: review.review_round,
      review_status: review.review_status,
      submit_status: submitStatus,
      review_comment_1: input.review_comment_1 || null,
      review_comment_2: input.review_comment_2 || null,
      description: input.description || null,
      deadline: input.deadline || null,
      duration_sec: input.duration_sec ?? null,
      source_file_url: input.source_file_url || null,
      source_file_name: input.source_file_name || null,
      file_url: input.file_url || null,
      submit_note: input.submit_note || null,
      created_at: ts,
      updated_at: ts,
      created_by: username || 'import',
      updated_by: username || 'import',
    })

  const task = getTaskById(Number(result.lastInsertRowid))!
  return { action: 'inserted', task }
}

export function createTask(
  input: {
    case_code: string
    title?: string
    producer?: string
    reviewer?: string
    description?: string
    deadline?: string
    source_file_url?: string
    source_file_name?: string
  },
  username: string,
): TaskRow {
  const caseCode = input.case_code.trim()
  if (!caseCode) throw new Error('剧名场次不能为空')
  if (getTaskByCaseCode(caseCode)) {
    throw new Error(`场次 ${caseCode} 已存在`)
  }
  const producer = (input.producer || username || '').trim()
  if (!producer) throw new Error('请指定制作人（指派谁完成）')

  const ts = nowIso()
  const result = getDb()
    .prepare(
      `
      INSERT INTO tasks (
        case_code, title, producer, reviewer, description, deadline,
        source_file_url, source_file_name,
        production_status, review_round, review_status, submit_status,
        created_at, updated_at, created_by, updated_by
      ) VALUES (
        @case_code, @title, @producer, @reviewer, @description, @deadline,
        @source_file_url, @source_file_name,
        'not_started', 1, 'pending', 'pending',
        @created_at, @updated_at, @created_by, @updated_by
      )
    `,
    )
    .run({
      case_code: caseCode,
      title: input.title?.trim() || caseCode,
      producer,
      reviewer: input.reviewer?.trim() || null,
      description: input.description?.trim() || null,
      deadline: input.deadline?.trim() || null,
      source_file_url: input.source_file_url?.trim() || null,
      source_file_name: input.source_file_name?.trim() || null,
      created_at: ts,
      updated_at: ts,
      created_by: username || null,
      updated_by: username || null,
    })
  return getTaskById(Number(result.lastInsertRowid))!
}

export function listProducers(): string[] {
  const rows = getDb()
    .prepare(
      `
      SELECT DISTINCT producer FROM tasks
      WHERE producer IS NOT NULL AND producer != ''
      ORDER BY producer
    `,
    )
    .all() as Array<{ producer: string }>
  return rows.map((r) => r.producer)
}
