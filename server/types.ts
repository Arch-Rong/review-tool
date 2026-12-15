export type ProductionStatus = 'not_started' | 'in_progress' | 'completed'
export type SubmitStatus = 'pending' | 'submitted'
/** 当前这一轮的审核结果 */
export type ReviewStatus = 'pending' | 'need_revision' | 'approved'
/** 当前审核轮次：1=一审，2=二审 */
export type ReviewRound = 1 | 2

export interface TaskRow {
  id: number
  case_code: string
  title: string
  producer: string
  reviewer: string | null
  production_status: ProductionStatus
  /** 当前在第几轮审 */
  review_round: ReviewRound
  /** 当前这一轮的结果 */
  review_status: ReviewStatus
  submit_status: SubmitStatus
  review_comment_1: string | null
  review_comment_2: string | null
  description: string | null
  deadline: string | null
  duration_sec: number | null
  /** 任务原片（创建时指派的参考/原始视频） */
  source_file_url: string | null
  source_file_name: string | null
  /** 送审成片 */
  file_url: string | null
  file_name: string | null
  submit_note: string | null
  created_at: string
  updated_at: string
  created_by: string | null
  updated_by: string | null
}

export type TaskPatch = Partial<
  Pick<
    TaskRow,
    | 'title'
    | 'producer'
    | 'reviewer'
    | 'production_status'
    | 'review_round'
    | 'review_status'
    | 'submit_status'
    | 'review_comment_1'
    | 'review_comment_2'
    | 'description'
    | 'deadline'
    | 'duration_sec'
    | 'source_file_url'
    | 'source_file_name'
    | 'file_url'
    | 'file_name'
    | 'submit_note'
  >
>

export interface TaskStats {
  total: number
  inProduction: number
  pendingReview: number
  completed: number
}

export interface ListTasksQuery {
  tab?: 'all' | 'mine' | 'review'
  keyword?: string
  producer?: string
  productionStatus?: string
  reviewStatus?: string
  reviewRound?: string
  submitStatus?: string
  username?: string
}
