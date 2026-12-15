import fs from 'node:fs'
import path from 'node:path'
import cors from 'cors'
import express from 'express'
import { ROOT_DIR, config } from './config.ts'
import {
  abortMultipart,
  cosStatus,
  completeMultipart,
  createGetPresign,
  createPutPresign,
  ensureBucketCors,
  fileKeyFromPublicUrl,
  getPartPresign,
  initMultipart,
  makeObjectPublic,
} from './cos.ts'
import {
  createTask,
  getTaskById,
  getTaskStats,
  initDb,
  listProducers,
  listTasks,
  submitTask,
  updateTask,
  upsertImportedTask,
} from './db.ts'
import { csvToImportTasks } from './importMap.ts'
import type { TaskPatch } from './types.ts'

initDb()

const app = express()
app.use(cors())
app.use(express.json({ limit: '4mb' }))

function usernameOf(req: express.Request): string {
  const header = req.header('x-username')
  if (header?.trim()) {
    try {
      return decodeURIComponent(header.trim())
    } catch {
      return header.trim()
    }
  }
  if (typeof req.body?.username === 'string' && req.body.username.trim()) {
    return req.body.username.trim()
  }
  return ''
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    cos: cosStatus(),
    sqlitePath: config.sqlitePath,
  })
})

app.get('/api/stats', (_req, res) => {
  res.json(getTaskStats())
})

app.get('/api/producers', (_req, res) => {
  res.json({ items: listProducers() })
})

app.get('/api/tasks', (req, res) => {
  const tab = String(req.query.tab || 'all') as 'all' | 'mine' | 'review'
  const items = listTasks({
    tab,
    keyword: req.query.keyword ? String(req.query.keyword) : undefined,
    producer: req.query.producer ? String(req.query.producer) : undefined,
    productionStatus: req.query.productionStatus
      ? String(req.query.productionStatus)
      : undefined,
    reviewStatus: req.query.reviewStatus
      ? String(req.query.reviewStatus)
      : undefined,
    reviewRound: req.query.reviewRound
      ? String(req.query.reviewRound)
      : undefined,
    submitStatus: req.query.submitStatus
      ? String(req.query.submitStatus)
      : undefined,
    username: usernameOf(req) || undefined,
  })
  res.json({ items })
})

app.get('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id)
  const task = getTaskById(id)
  if (!task) {
    res.status(404).json({ error: '任务不存在' })
    return
  }
  res.json(task)
})

app.post('/api/tasks', (req, res) => {
  try {
    const username = usernameOf(req)
    const task = createTask(
      {
        case_code: String(req.body?.case_code || ''),
        title: req.body?.title ? String(req.body.title) : undefined,
        producer: req.body?.producer ? String(req.body.producer) : username,
        reviewer: req.body?.reviewer ? String(req.body.reviewer) : undefined,
        description: req.body?.description
          ? String(req.body.description)
          : undefined,
        deadline: req.body?.deadline ? String(req.body.deadline) : undefined,
        source_file_url: req.body?.source_file_url
          ? String(req.body.source_file_url)
          : undefined,
        source_file_name: req.body?.source_file_name
          ? String(req.body.source_file_name)
          : undefined,
      },
      username,
    )
    res.status(201).json(task)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '创建失败' })
  }
})

app.patch('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id)
  const username = usernameOf(req)
  const allowed: (keyof TaskPatch)[] = [
    'title',
    'producer',
    'reviewer',
    'production_status',
    'review_round',
    'review_status',
    'submit_status',
    'review_comment_1',
    'review_comment_2',
    'description',
    'deadline',
    'duration_sec',
    'source_file_url',
    'source_file_name',
    'file_url',
    'file_name',
    'submit_note',
  ]
  const patch: TaskPatch = {}
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(req.body || {}, key)) {
      ;(patch as Record<string, unknown>)[key] = req.body[key]
    }
  }
  const task = updateTask(id, patch, username)
  if (!task) {
    res.status(404).json({ error: '任务不存在' })
    return
  }
  res.json(task)
})

app.post('/api/tasks/:id/submit', (req, res) => {
  try {
    const id = Number(req.params.id)
    const username = usernameOf(req)
    const body = req.body || {}
    const durationRaw = body.duration_sec
    const durationSec =
      durationRaw === undefined || durationRaw === null || durationRaw === ''
        ? undefined
        : Number(durationRaw)

    // 提交前写入本次成片 / 说明（制作人点「提交审核」）
    updateTask(
      id,
      {
        submit_note:
          body.submit_note !== undefined ? String(body.submit_note) : undefined,
        file_url: body.file_url !== undefined ? String(body.file_url) : undefined,
        file_name:
          body.file_name !== undefined ? String(body.file_name) : undefined,
        source_file_url:
          body.source_file_url !== undefined
            ? String(body.source_file_url)
            : undefined,
        source_file_name:
          body.source_file_name !== undefined
            ? String(body.source_file_name)
            : undefined,
        duration_sec:
          durationSec === undefined
            ? undefined
            : Number.isFinite(durationSec)
              ? durationSec
              : null,
        deadline: body.deadline !== undefined ? String(body.deadline || '') || null : undefined,
        producer: body.producer !== undefined ? String(body.producer) : undefined,
        reviewer: body.reviewer !== undefined ? String(body.reviewer || '') || null : undefined,
        description:
          body.description !== undefined
            ? String(body.description || '') || null
            : undefined,
        production_status: body.production_status,
      },
      username,
      { applyTransition: false },
    )
    const task = submitTask(id, username)
    if (!task) {
      res.status(404).json({ error: '任务不存在' })
      return
    }
    res.json(task)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '提交失败' })
  }
})

/** 小文件：GetUploadUrl 等价 — 预签名 PUT，返回 uploadUrl + fileUrl */
app.post('/api/upload/presign', async (req, res) => {
  try {
    const result = await createPutPresign({
      caseCode: String(req.body?.caseCode || 'unknown'),
      fileName: String(req.body?.fileName || ''),
      mimeType: req.body?.mimeType ? String(req.body.mimeType) : undefined,
    })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '预签名失败' })
  }
})

/** 大文件：InitMultipartUpload */
app.post('/api/upload/multipart/init', async (req, res) => {
  try {
    const result = await initMultipart({
      caseCode: String(req.body?.caseCode || 'unknown'),
      fileName: String(req.body?.fileName || ''),
      mimeType: req.body?.mimeType ? String(req.body.mimeType) : undefined,
    })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '初始化分片失败' })
  }
})

/** 大文件：GetUploadPartUrl */
app.post('/api/upload/multipart/part-url', async (req, res) => {
  try {
    const result = await getPartPresign({
      fileKey: String(req.body?.fileKey || ''),
      uploadId: String(req.body?.uploadId || ''),
      partNumber: Number(req.body?.partNumber),
    })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '分片预签名失败' })
  }
})

/** 大文件：CompleteMultipartUpload */
app.post('/api/upload/multipart/complete', async (req, res) => {
  try {
    const parts = Array.isArray(req.body?.parts) ? req.body.parts : []
    const result = await completeMultipart({
      fileKey: String(req.body?.fileKey || ''),
      uploadId: String(req.body?.uploadId || ''),
      parts: parts.map((p: { partNumber: number; etag: string }) => ({
        partNumber: Number(p.partNumber),
        etag: String(p.etag || ''),
      })),
    })
    res.json(result)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '合并分片失败' })
  }
})

/** 大文件失败时 AbortMultipartUpload，避免残留分片 */
app.post('/api/upload/multipart/abort', async (req, res) => {
  try {
    await abortMultipart({
      fileKey: String(req.body?.fileKey || ''),
      uploadId: String(req.body?.uploadId || ''),
    })
    res.json({ ok: true })
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '取消分片失败' })
  }
})

/** 将已上传对象设为公有读（修复历史私有文件无法预览） */
app.post('/api/upload/make-public', async (req, res) => {
  try {
    const fileUrl = String(req.body?.fileUrl || '')
    const fileKey =
      String(req.body?.fileKey || '') || fileKeyFromPublicUrl(fileUrl) || ''
    if (!fileKey) {
      res.status(400).json({ error: '无法识别本桶文件地址' })
      return
    }
    await makeObjectPublic(fileKey)
    res.json({ ok: true, fileKey, fileUrl: fileUrl || undefined })
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '设置公有读失败',
    })
  }
})

/** 浏览器预览：短期 GET 预签名（私有对象也可播） */
app.post('/api/upload/download-url', async (req, res) => {
  try {
    const fileUrl = String(req.body?.fileUrl || '')
    const fileKey =
      String(req.body?.fileKey || '') || fileKeyFromPublicUrl(fileUrl) || ''
    if (!fileKey) {
      res.status(400).json({ error: '无法识别本桶文件地址' })
      return
    }
    // 顺带尝试公有读，方便外链直接打开
    try {
      await makeObjectPublic(fileKey)
    } catch {
      // 忽略；仍返回预签名播放地址
    }
    const result = await createGetPresign(fileKey)
    res.json(result)
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '签发下载地址失败',
    })
  }
})

app.post('/api/import', (req, res) => {
  try {
    const username = usernameOf(req)
    const csvText = String(req.body?.csv || '')
    if (!csvText.trim()) {
      res.status(400).json({ error: '请提供 csv 文本' })
      return
    }
    const rows = csvToImportTasks(csvText)
    const summary = { inserted: 0, updated: 0, items: [] as Array<{ action: string; case_code: string }> }
    for (const row of rows) {
      const result = upsertImportedTask(row, username)
      if (result.action === 'inserted') summary.inserted++
      else summary.updated++
      summary.items.push({ action: result.action, case_code: result.task.case_code })
    }
    res.json(summary)
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : '导入失败' })
  }
})

const staticDir = path.join(ROOT_DIR, 'dist')

if (fs.existsSync(staticDir)) {
  app.use(express.static(staticDir))
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(staticDir, 'index.html'))
  })
}

app.listen(config.port, () => {
  console.log(`[review-tool] API http://localhost:${config.port}`)
  console.log(`[review-tool] SQLite ${config.sqlitePath}`)
  console.log(
    `[review-tool] COS ${cosStatus().configured ? '已配置' : '未配置密钥（上传不可用）'} ${cosStatus().bucket}`,
  )
  if (cosStatus().configured) {
    void ensureBucketCors()
      .then(() => {
        console.log('[review-tool] COS 桶 CORS 已就绪（支持浏览器直传）')
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        console.warn(`[review-tool] COS 桶 CORS 配置失败（浏览器上传可能跨域失败）: ${msg}`)
      })
  }
})
