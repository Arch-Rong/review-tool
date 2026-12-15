/**
 * 腾讯云 COS 预签名与分片（对齐 Lumina-Muse upload.ts 契约）：
 * - 小文件：PutObject 预签名
 * - 大文件：InitMultipart → UploadPart 预签名 → CompleteMultipart
 * 密钥仅服务端持有。
 */
import { randomUUID } from 'node:crypto'
import COS from 'cos-nodejs-sdk-v5'
import { config, isCosConfigured } from './config.ts'

export interface MultipartPart {
  partNumber: number
  etag: string
}

let cosClient: COS | null = null

function getClient(): COS {
  if (!isCosConfigured()) {
    throw new Error(
      '未配置 COS_SECRET_ID / COS_SECRET_KEY，无法签发预签名。请在 .env 中填写后重启。',
    )
  }
  if (!cosClient) {
    cosClient = new COS({
      SecretId: config.cos.secretId,
      SecretKey: config.cos.secretKey,
    })
  }
  return cosClient
}

function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 180)
}

export function buildObjectKey(caseCode: string, fileName: string): string {
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const safeCase = sanitizeFileName(caseCode || 'unknown')
  const safeName = sanitizeFileName(fileName || 'file.bin')
  return `review/${safeCase}/${day}/${randomUUID()}_${safeName}`
}

export function publicFileUrl(key: string): string {
  return `https://${config.cos.bucket}.cos.${config.cos.region}.myqcloud.com/${key}`
}

/** COS Complete 要求分片编号唯一、升序、带 ETag（与 Lumina normalizeMultipartParts 一致）。 */
export function normalizeMultipartParts(
  parts: readonly MultipartPart[],
): MultipartPart[] {
  if (!parts.length) {
    throw new Error('分片列表为空')
  }
  const normalized = parts
    .map((part) => ({
      partNumber: Number(part.partNumber),
      etag: String(part.etag || '').trim(),
    }))
    .sort((a, b) => a.partNumber - b.partNumber)
  const seen = new Set<number>()
  for (const part of normalized) {
    if (!Number.isInteger(part.partNumber) || part.partNumber <= 0) {
      throw new Error(`无效的分片编号：${part.partNumber}`)
    }
    if (!part.etag) {
      throw new Error(`分片 ${part.partNumber} 缺少 ETag`)
    }
    if (seen.has(part.partNumber)) {
      throw new Error(`分片编号重复：${part.partNumber}`)
    }
    seen.add(part.partNumber)
  }
  return normalized
}

function getObjectUrlAsync(params: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    getClient().getObjectUrl(params as never, (err, data) => {
      if (err) reject(err)
      else resolve(data.Url)
    })
  })
}

const PUBLIC_READ_ACL = 'public-read'

export async function createPutPresign(params: {
  caseCode: string
  fileName: string
  mimeType?: string
}): Promise<{ uploadUrl: string; fileUrl: string; fileKey: string }> {
  const fileName = params.fileName.trim()
  if (!fileName) throw new Error('fileName 不能为空')

  const fileKey = buildObjectKey(params.caseCode, fileName)
  // 签名必须包含 x-cos-acl，浏览器 PUT 也要带同一头，否则对象默认私有无法预览
  const uploadUrl = await getObjectUrlAsync({
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    Key: fileKey,
    Method: 'PUT',
    Sign: true,
    Expires: config.cos.signExpires,
    Headers: {
      'Content-Type': params.mimeType || 'application/octet-stream',
      'x-cos-acl': PUBLIC_READ_ACL,
    },
  })
  return {
    uploadUrl,
    fileUrl: publicFileUrl(fileKey),
    fileKey,
  }
}

function multipartInitAsync(params: {
  key: string
  contentType?: string
}): Promise<string> {
  return new Promise((resolve, reject) => {
    getClient().multipartInit(
      {
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        Key: params.key,
        ContentType: params.contentType || 'application/octet-stream',
        Headers: {
          'x-cos-acl': PUBLIC_READ_ACL,
        },
      },
      (err, data) => {
        if (err) reject(err)
        else resolve(data.UploadId)
      },
    )
  })
}

export async function initMultipart(params: {
  caseCode: string
  fileName: string
  mimeType?: string
}): Promise<{ uploadId: string; fileKey: string; fileUrl: string }> {
  const fileName = params.fileName.trim()
  if (!fileName) throw new Error('fileName 不能为空')

  const fileKey = buildObjectKey(params.caseCode, fileName)
  const uploadId = await multipartInitAsync({
    key: fileKey,
    contentType: params.mimeType,
  })
  return {
    uploadId,
    fileKey,
    fileUrl: publicFileUrl(fileKey),
  }
}

export async function getPartPresign(params: {
  fileKey: string
  uploadId: string
  partNumber: number
}): Promise<{ uploadPartUrl: string }> {
  const fileKey = params.fileKey.trim()
  const uploadId = params.uploadId.trim()
  const partNumber = Number(params.partNumber)
  if (!fileKey) throw new Error('fileKey 不能为空')
  if (!uploadId) throw new Error('uploadId 不能为空')
  if (!Number.isInteger(partNumber) || partNumber <= 0) {
    throw new Error(`无效的分片编号：${partNumber}`)
  }

  // UploadPart：Query 带 partNumber + uploadId；浏览器 PUT 不设 Content-Type
  const uploadPartUrl = await getObjectUrlAsync({
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    Key: fileKey,
    Method: 'PUT',
    Sign: true,
    Expires: config.cos.signExpires,
    Query: {
      partNumber: String(partNumber),
      uploadId,
    },
  })
  return { uploadPartUrl }
}

function multipartCompleteAsync(params: {
  fileKey: string
  uploadId: string
  parts: Array<{ PartNumber: number; ETag: string }>
}): Promise<void> {
  return new Promise((resolve, reject) => {
    getClient().multipartComplete(
      {
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        Key: params.fileKey,
        UploadId: params.uploadId,
        Parts: params.parts,
      },
      (err) => {
        if (err) reject(err)
        else resolve()
      },
    )
  })
}

export async function completeMultipart(params: {
  fileKey: string
  uploadId: string
  parts: Array<MultipartPart>
}): Promise<{ fileUrl: string }> {
  const fileKey = params.fileKey.trim()
  const uploadId = params.uploadId.trim()
  if (!fileKey) throw new Error('fileKey 不能为空')
  if (!uploadId) throw new Error('uploadId 不能为空')

  const parts = normalizeMultipartParts(params.parts).map((p) => ({
    PartNumber: p.partNumber,
    // SDK 会在无引号时自动补 `"..."`；去掉首尾引号避免双重包裹异常
    ETag: p.etag.replace(/^"|"$/g, ''),
  }))

  await multipartCompleteAsync({ fileKey, uploadId, parts })
  await makeObjectPublic(fileKey)
  return { fileUrl: publicFileUrl(fileKey) }
}

/** 从本桶公开 URL 解析 object key；非本桶返回 null */
export function fileKeyFromPublicUrl(fileUrl: string): string | null {
  try {
    const u = new URL(fileUrl)
    const expectedHost = `${config.cos.bucket}.cos.${config.cos.region}.myqcloud.com`
    if (u.hostname !== expectedHost) return null
    const key = decodeURIComponent(u.pathname.replace(/^\//, ''))
    return key || null
  } catch {
    return null
  }
}

export function makeObjectPublic(fileKey: string): Promise<void> {
  const key = fileKey.trim()
  if (!key) return Promise.resolve()
  return new Promise((resolve, reject) => {
    getClient().putObjectAcl(
      {
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        Key: key,
        ACL: PUBLIC_READ_ACL,
      },
      (err) => {
        if (err) reject(err)
        else resolve()
      },
    )
  })
}

/** 浏览器预览用：签发短期 GET 预签名（私有对象也能播） */
export async function createGetPresign(fileKey: string): Promise<{
  downloadUrl: string
  expiresIn: number
}> {
  const key = fileKey.trim()
  if (!key) throw new Error('fileKey 不能为空')
  const downloadUrl = await getObjectUrlAsync({
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    Key: key,
    Method: 'GET',
    Sign: true,
    Expires: config.cos.signExpires,
  })
  return { downloadUrl, expiresIn: config.cos.signExpires }
}

function multipartAbortAsync(params: {
  fileKey: string
  uploadId: string
}): Promise<void> {
  return new Promise((resolve, reject) => {
    getClient().multipartAbort(
      {
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        Key: params.fileKey,
        UploadId: params.uploadId,
      },
      (err) => {
        if (err) reject(err)
        else resolve()
      },
    )
  })
}

/** 分片失败时清理未完成上传，避免桶内残留分片。 */
export async function abortMultipart(params: {
  fileKey: string
  uploadId: string
}): Promise<void> {
  const fileKey = params.fileKey.trim()
  const uploadId = params.uploadId.trim()
  if (!fileKey || !uploadId) return
  await multipartAbortAsync({ fileKey, uploadId })
}

export function cosStatus() {
  return {
    configured: isCosConfigured(),
    bucket: config.cos.bucket,
    region: config.cos.region,
  }
}

/**
 * 浏览器直传需要桶 CORS。本地 Vite(5173) 与生产同源都会发 Origin，
 * 未配置时 Network 里 PUT 显示红色失败，而 curl 同 URL 却能 200。
 */
export function ensureBucketCors(): Promise<void> {
  if (!isCosConfigured()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    getClient().putBucketCors(
      {
        Bucket: config.cos.bucket,
        Region: config.cos.region,
        CORSRules: [
          {
            AllowedOrigin: ['*'],
            AllowedMethod: ['GET', 'PUT', 'POST', 'HEAD', 'DELETE'],
            AllowedHeader: ['*'],
            ExposeHeader: [
              'ETag',
              'Content-Length',
              'x-cos-request-id',
              'x-cos-storage-class',
            ],
            MaxAgeSeconds: 600,
          },
        ],
      },
      (err) => {
        if (err) reject(err)
        else resolve()
      },
    )
  })
}
