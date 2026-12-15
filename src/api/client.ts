import type { Task, TaskStats } from '../shared/status'

const USERNAME_KEY = 'review-tool:username'

export function getUsername(): string {
  return localStorage.getItem(USERNAME_KEY)?.trim() || ''
}

export function setUsername(name: string): void {
  localStorage.setItem(USERNAME_KEY, name.trim())
}

export function clearUsername(): void {
  localStorage.removeItem(USERNAME_KEY)
}

async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json')
  }
  const username = getUsername()
  // Header 只能含 ISO-8859-1；中文用户名需 encodeURIComponent
  if (username) headers.set('X-Username', encodeURIComponent(username))

  const res = await fetch(path, { ...init, headers })
  const data = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`)
  }
  return data
}

export interface ListTasksParams {
  tab?: 'all' | 'mine' | 'review'
  keyword?: string
  producer?: string
  productionStatus?: string
  reviewStatus?: string
  reviewRound?: string
  submitStatus?: string
}

export function fetchTasks(params: ListTasksParams = {}) {
  const qs = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v) qs.set(k, v)
  })
  const query = qs.toString()
  return request<{ items: Task[] }>(`/api/tasks${query ? `?${query}` : ''}`)
}

export function fetchTask(id: number) {
  return request<Task>(`/api/tasks/${id}`)
}

export function fetchStats() {
  return request<TaskStats>('/api/stats')
}

export function fetchProducers() {
  return request<{ items: string[] }>('/api/producers')
}

export function createTask(body: {
  case_code: string
  title?: string
  producer?: string
  reviewer?: string
  description?: string
  deadline?: string
  source_file_url?: string
  source_file_name?: string
}) {
  return request<Task>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function patchTask(id: number, body: Partial<Task>) {
  return request<Task>(`/api/tasks/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function submitTask(
  id: number,
  body: {
    producer?: string
    reviewer?: string | null
    deadline?: string | null
    production_status?: string
    description?: string | null
    submit_note?: string
    file_url?: string | null
    file_name?: string | null
    source_file_url?: string | null
    source_file_name?: string | null
    duration_sec?: number | null
  } = {},
) {
  return request<Task>(`/api/tasks/${id}/submit`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function importCsv(csv: string) {
  return request<{
    inserted: number
    updated: number
    items: Array<{ action: string; case_code: string }>
  }>('/api/import', {
    method: 'POST',
    body: JSON.stringify({ csv }),
  })
}

export function fetchHealth() {
  return request<{
    ok: boolean
    cos: { configured: boolean; bucket: string; region: string }
  }>('/api/health')
}

export function presignUpload(body: {
  caseCode: string
  fileName: string
  mimeType?: string
}) {
  return request<{ uploadUrl: string; fileUrl: string; fileKey: string }>(
    '/api/upload/presign',
    { method: 'POST', body: JSON.stringify(body) },
  )
}

export function initMultipart(body: {
  caseCode: string
  fileName: string
  mimeType?: string
}) {
  return request<{ uploadId: string; fileKey: string; fileUrl: string }>(
    '/api/upload/multipart/init',
    { method: 'POST', body: JSON.stringify(body) },
  )
}

export function getPartUrl(body: {
  fileKey: string
  uploadId: string
  partNumber: number
}) {
  return request<{ uploadPartUrl: string }>(
    '/api/upload/multipart/part-url',
    { method: 'POST', body: JSON.stringify(body) },
  )
}

export function completeMultipart(body: {
  fileKey: string
  uploadId: string
  parts: Array<{ partNumber: number; etag: string }>
}) {
  return request<{ fileUrl: string }>('/api/upload/multipart/complete', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function abortMultipart(body: { fileKey: string; uploadId: string }) {
  return request<{ ok: boolean }>('/api/upload/multipart/abort', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function makeUploadPublic(body: { fileUrl?: string; fileKey?: string }) {
  return request<{ ok: boolean }>('/api/upload/make-public', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export function fetchDownloadUrl(body: { fileUrl?: string; fileKey?: string }) {
  return request<{ downloadUrl: string; expiresIn: number }>(
    '/api/upload/download-url',
    { method: 'POST', body: JSON.stringify(body) },
  )
}
