import type { ImportTaskInput } from './db.ts'

/** 飞书中文列名 / 英文 code → 内部字段 */
const HEADER_ALIASES: Record<string, keyof ImportTaskInput> = {
  剧名场次: 'case_code',
  case_code: 'case_code',
  case: 'case_code',
  制作人: 'producer',
  producer: 'producer',
  审核人: 'reviewer',
  reviewer: 'reviewer',
  制作状态: 'production_status',
  production_status: 'production_status',
  审核状态: 'review_status',
  review_status: 'review_status',
  审核轮次: 'review_round',
  review_round: 'review_round',
  提交状态: 'submit_status',
  submit_status: 'submit_status',
  一审修改意见: 'review_comment_1',
  review_comment_1: 'review_comment_1',
  二审: 'review_comment_2',
  review_comment_2: 'review_comment_2',
  备注: 'source_file_url',
  '备注（原文件下载地址）': 'source_file_url',
  '备注(原文件下载地址)': 'source_file_url',
  原文件下载地址: 'source_file_url',
  原片: 'source_file_url',
  source_file_url: 'source_file_url',
  成片: 'file_url',
  送审成片: 'file_url',
  file_url: 'file_url',
  url: 'source_file_url',
  最终时长: 'duration_sec',
  duration_sec: 'duration_sec',
  duration: 'duration_sec',
  标题: 'title',
  title: 'title',
  任务描述: 'description',
  description: 'description',
  提交说明: 'submit_note',
  submit_note: 'submit_note',
  截止时间: 'deadline',
  deadline: 'deadline',
}

const PRODUCTION_CN: Record<string, string> = {
  未开始: 'not_started',
  进行中: 'in_progress',
  已完成: 'completed',
}

/** 飞书旧文案 → 新 review_status；再次审核/待审核 → pending */
const REVIEW_CN: Record<string, string> = {
  待审核: 'pending',
  已通过: 'approved',
  未通过: 'need_revision',
  需要修改: 'need_revision',
  再次审核: 'pending',
  pending: 'pending',
  need_revision: 'need_revision',
  approved: 'approved',
  pending_review: 'pending',
  rejected: 'need_revision',
  re_review: 'pending',
}

const SUBMIT_CN: Record<string, string> = {
  待提交: 'pending',
  已提交: 'submitted',
}

function normalizeHeader(h: string): string {
  return h.trim().replace(/^\uFEFF/, '')
}

function mapStatus(
  value: string | undefined,
  table: Record<string, string>,
): string | undefined {
  if (!value) return undefined
  const trimmed = value.trim()
  if (!trimmed) return undefined
  return table[trimmed] || trimmed
}

/** 简易 CSV 解析（支持引号字段） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let inQuotes = false

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1]
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(cell)
      cell = ''
    } else if (ch === '\n') {
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else if (ch === '\r') {
      // skip
    } else {
      cell += ch
    }
  }
  if (cell.length || row.length) {
    row.push(cell)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

export function csvToImportTasks(csvText: string): ImportTaskInput[] {
  const rows = parseCsv(csvText)
  if (rows.length < 2) return []

  const headers = rows[0].map(normalizeHeader)
  const fieldKeys = headers.map((h) => HEADER_ALIASES[h])

  const results: ImportTaskInput[] = []
  for (let i = 1; i < rows.length; i++) {
    const cols = rows[i]
    const raw: Partial<ImportTaskInput> = {}
    headers.forEach((_, idx) => {
      const key = fieldKeys[idx]
      if (!key) return
      const value = (cols[idx] || '').trim()
      if (!value) return
      if (key === 'duration_sec') {
        const n = Number(value)
        raw.duration_sec = Number.isFinite(n) ? n : null
      } else if (key === 'review_round') {
        const n = Number(value)
        raw.review_round = n === 2 ? 2 : 1
      } else {
        ;(raw as Record<string, string>)[key] = value
      }
    })

    if (!raw.case_code) continue
    const reviewStatus = mapStatus(raw.review_status, REVIEW_CN)
    results.push({
      ...raw,
      case_code: raw.case_code,
      production_status: mapStatus(raw.production_status, PRODUCTION_CN),
      review_status: reviewStatus,
      submit_status: mapStatus(raw.submit_status, SUBMIT_CN),
      // 飞书「已通过」且未写轮次时，按二审完成导入
      review_round:
        raw.review_round ??
        (reviewStatus === 'approved' ? 2 : undefined),
    })
  }
  return results
}
