import { randomUUID } from 'node:crypto'
import COS from 'cos-nodejs-sdk-v5'
import { config, isCosConfigured } from './config.ts'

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

function getObjectUrlAsync(params: Record<string, unknown>): Promise<string> {
  return new Promise((resolve, reject) => {
    getClient().getObjectUrl(params as never, (err, data) => {
      if (err) reject(err)
      else resolve(data.Url)
    })
  })
}

export async function createPutPresign(params: {
  caseCode: string
  fileName: string
  mimeType?: string
}): Promise<{ uploadUrl: string; fileUrl: string; fileKey: string }> {
  const fileKey = buildObjectKey(params.caseCode, params.fileName)
  const uploadUrl = await getObjectUrlAsync({
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    Key: fileKey,
    Method: 'PUT',
    Sign: true,
    Expires: config.cos.signExpires,
    Headers: {
      'Content-Type': params.mimeType || 'application/octet-stream',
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
  const fileKey = buildObjectKey(params.caseCode, params.fileName)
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
  const uploadPartUrl = await getObjectUrlAsync({
    Bucket: config.cos.bucket,
    Region: config.cos.region,
    Key: params.fileKey,
    Method: 'PUT',
    Sign: true,
    Expires: config.cos.signExpires,
    Query: {
      partNumber: String(params.partNumber),
      uploadId: params.uploadId,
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
  parts: Array<{ partNumber: number; etag: string }>
}): Promise<{ fileUrl: string }> {
  const parts = [...params.parts]
    .map((p) => ({
      PartNumber: p.partNumber,
      ETag: p.etag.replace(/^"|"$/g, ''),
    }))
    .sort((a, b) => a.PartNumber - b.PartNumber)

  await multipartCompleteAsync({
    fileKey: params.fileKey,
    uploadId: params.uploadId,
    parts,
  })
  return { fileUrl: publicFileUrl(params.fileKey) }
}

export function cosStatus() {
  return {
    configured: isCosConfigured(),
    bucket: config.cos.bucket,
    region: config.cos.region,
  }
}
