/**
 * 基于预签名 URL 的 COS 上传（对齐 Lumina-Muse packages/core/src/api/modules/upload.ts）：
 * - ≤10MB：单次 PUT（/api/upload/presign）
 * - >10MB：Init → 分片并发 PUT（5MB×3）→ Complete
 * - 分片失败时 Abort，避免桶内残留
 */
import {
  abortMultipart,
  completeMultipart,
  getPartUrl,
  initMultipart,
  presignUpload,
} from './client'

const MULTIPART_THRESHOLD = 10 * 1024 * 1024 // 10MB
const PART_SIZE = 5 * 1024 * 1024 // 5MB
const UPLOAD_CONCURRENCY = 3

export interface UploadResult {
  fileUrl: string
  fileName: string
  fileSize: number
}

export interface PartInfo {
  partNumber: number
  etag: string
}

/** COS 合并接口要求分片编号唯一、连续请求顺序稳定。 */
export function normalizeMultipartParts(parts: readonly PartInfo[]): PartInfo[] {
  const normalized = parts
    .map((part) => ({
      partNumber: part.partNumber,
      etag: part.etag.trim(),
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

async function putBlob(
  url: string,
  body: Blob,
  options: {
    contentType?: string
    /** 与预签名 Headers 一致；小文件公开读以便预览 */
    publicRead?: boolean
    onProgress?: (loaded: number, total: number) => void
    requireEtag?: boolean
    partLabel?: string
  } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url, true)
    // 单次 PUT 需要 Content-Type（与预签名 Headers 一致）；UploadPart 不设
    if (options.contentType) {
      xhr.setRequestHeader('Content-Type', options.contentType)
    }
    if (options.publicRead) {
      xhr.setRequestHeader('x-cos-acl', 'public-read')
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) options.onProgress?.(e.loaded, e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        const etag = xhr.getResponseHeader('ETag') || ''
        if (options.requireEtag && !etag.trim()) {
          reject(
            new Error(
              options.partLabel
                ? `${options.partLabel}上传成功但响应缺少 ETag`
                : '上传成功但响应缺少 ETag',
            ),
          )
          return
        }
        resolve(etag)
      } else {
        reject(
          new Error(
            options.partLabel
              ? `${options.partLabel}上传失败，HTTP ${xhr.status}`
              : `上传失败，HTTP ${xhr.status}`,
          ),
        )
      }
    }
    xhr.onerror = () =>
      reject(
        new Error(
          options.partLabel
            ? `${options.partLabel}上传失败：网络错误`
            : '上传失败：网络错误',
        ),
      )
    xhr.send(body)
  })
}

async function concurrentMap<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => worker()),
  )
  return results
}

async function simpleUpload(
  file: File,
  caseCode: string,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  const { uploadUrl, fileUrl } = await presignUpload({
    caseCode,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
  })
  await putBlob(uploadUrl, file, {
    contentType: file.type || 'application/octet-stream',
    publicRead: true,
    onProgress: (loaded, total) =>
      onProgress?.(Math.round((loaded / total) * 100)),
  })
  onProgress?.(100)
  return { fileUrl, fileName: file.name, fileSize: file.size }
}

async function multipartUpload(
  file: File,
  caseCode: string,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  const { uploadId, fileKey, fileUrl } = await initMultipart({
    caseCode,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
  })

  try {
    const partCount = Math.ceil(file.size / PART_SIZE)
    const partNumbers = Array.from({ length: partCount }, (_, i) => i + 1)
    const uploadedBytes = new Array(partCount).fill(0)

    const report = () => {
      const loaded = uploadedBytes.reduce((a: number, b: number) => a + b, 0)
      onProgress?.(Math.min(99, Math.round((loaded / file.size) * 100)))
    }

    // concurrentMap 按原始索引返回，Complete 时 parts 按 partNumber 升序
    const parts = await concurrentMap(
      partNumbers,
      UPLOAD_CONCURRENCY,
      async (partNumber, index) => {
        const start = (partNumber - 1) * PART_SIZE
        const end = Math.min(file.size, start + PART_SIZE)
        const blob = file.slice(start, end)
        const { uploadPartUrl } = await getPartUrl({
          fileKey,
          uploadId,
          partNumber,
        })
        const etag = await putBlob(uploadPartUrl, blob, {
          requireEtag: true,
          partLabel: `分片 ${partNumber}`,
          onProgress: (loaded) => {
            uploadedBytes[index] = loaded
            report()
          },
        })
        uploadedBytes[index] = end - start
        report()
        return { partNumber, etag }
      },
    )

    const completed = await completeMultipart({
      fileKey,
      uploadId,
      parts: normalizeMultipartParts(parts),
    })
    onProgress?.(100)
    return {
      fileUrl: completed.fileUrl || fileUrl,
      fileName: file.name,
      fileSize: file.size,
    }
  } catch (err) {
    try {
      await abortMultipart({ fileKey, uploadId })
    } catch {
      // 清理失败不掩盖原始上传错误
    }
    throw err
  }
}

/**
 * 上传到腾讯云 COS，返回可写入任务的 fileUrl：
 * - ≤10MB：预签名单次 PUT
 * - >10MB：Init → 分片并发 PUT（5MB×3）→ Complete
 */
export async function uploadFileToCos(
  file: File,
  caseCode: string,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  if (file.size > MULTIPART_THRESHOLD) {
    return multipartUpload(file, caseCode, onProgress)
  }
  return simpleUpload(file, caseCode, onProgress)
}
