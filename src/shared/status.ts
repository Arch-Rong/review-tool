export type ProductionStatus = 'not_started' | 'in_progress' | 'completed'
export type SubmitStatus = 'pending' | 'submitted'
export type ReviewStatus = 'pending' | 'need_revision' | 'approved'
export type ReviewRound = 1 | 2

export interface Task {
  id: number
  case_code: string
  title: string
  producer: string
  reviewer: string | null
  production_status: ProductionStatus
  review_round: ReviewRound
  review_status: ReviewStatus
  submit_status: SubmitStatus
  review_comment_1: string | null
  review_comment_2: string | null
  description: string | null
  deadline: string | null
  duration_sec: number | null
  file_url: string | null
  file_name: string | null
  submit_note: string | null
  created_at: string
  updated_at: string
  created_by: string | null
  updated_by: string | null
}

export interface TaskStats {
  total: number
  inProduction: number
  pendingReview: number
  completed: number
}

export const PRODUCTION_STATUS_OPTIONS: Array<{
  value: ProductionStatus
  label: string
  color: string
}> = [
  { value: 'not_started', label: '未开始', color: 'default' },
  { value: 'in_progress', label: '进行中', color: 'processing' },
  { value: 'completed', label: '已完成', color: 'success' },
]

export const REVIEW_STATUS_OPTIONS: Array<{
  value: ReviewStatus
  label: string
  color: string
}> = [
  { value: 'pending', label: '待审核', color: 'orange' },
  { value: 'need_revision', label: '需要修改', color: 'error' },
  { value: 'approved', label: '已通过', color: 'success' },
]

export const REVIEW_ROUND_OPTIONS: Array<{
  value: ReviewRound
  label: string
}> = [
  { value: 1, label: '一审' },
  { value: 2, label: '二审' },
]

export const SUBMIT_STATUS_OPTIONS: Array<{
  value: SubmitStatus
  label: string
  color: string
}> = [
  { value: 'pending', label: '待提交', color: 'default' },
  { value: 'submitted', label: '已提交', color: 'blue' },
]

export function labelOf<T extends string | number>(
  options: Array<{ value: T; label: string }>,
  value: T,
): string {
  return options.find((o) => o.value === value)?.label || String(value)
}

export function colorOf<T extends string>(
  options: Array<{ value: T; color: string }>,
  value: T,
): string {
  return options.find((o) => o.value === value)?.color || 'default'
}

export function reviewDisplay(task: Pick<Task, 'review_round' | 'review_status'>): string {
  const roundLabel = task.review_round === 2 ? '二审' : '一审'
  const statusLabel = labelOf(REVIEW_STATUS_OPTIONS, task.review_status)
  if (task.review_round === 2 && task.review_status === 'approved') {
    return '已完成（二审通过）'
  }
  return `${roundLabel}·${statusLabel}`
}
