import {
  completeMultipart,
  getPartUrl,
  initMultipart,
  presignUpload,
} from './client'

const MULTIPART_THRESHOLD = 10 * 1024 * 1024
const PART_SIZE = 5 * 1024 * 1024
const UPLOAD_CONCURRENCY = 3

export interface UploadResult {
  fileUrl: string
  fileName: string
  fileSize: number
}

async function putWithProgress(
  url: string,
  body: Blob,
  contentType: string,
  onProgress?: (loaded: number, total: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url, true)
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.getResponseHeader('ETag') || '')
      } else {
        reject(new Error(`上传失败 HTTP ${xhr.status}`))
      }
    }
    xhr.onerror = () => reject(new Error('网络错误，上传失败'))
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
  await putWithProgress(
    uploadUrl,
    file,
    file.type || 'application/octet-stream',
    (loaded, total) => onProgress?.(Math.round((loaded / total) * 100)),
  )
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

  const partCount = Math.ceil(file.size / PART_SIZE)
  const partIndexes = Array.from({ length: partCount }, (_, i) => i)
  const uploadedBytes = new Array(partCount).fill(0)

  const report = () => {
    const loaded = uploadedBytes.reduce((a, b) => a + b, 0)
    onProgress?.(Math.min(99, Math.round((loaded / file.size) * 100)))
  }

  const parts = await concurrentMap(partIndexes, UPLOAD_CONCURRENCY, async (i) => {
    const partNumber = i + 1
    const start = i * PART_SIZE
    const end = Math.min(file.size, start + PART_SIZE)
    const blob = file.slice(start, end)
    const { uploadPartUrl } = await getPartUrl({
      fileKey,
      uploadId,
      partNumber,
    })
    const etag = await putWithProgress(
      uploadPartUrl,
      blob,
      file.type || 'application/octet-stream',
      (loaded) => {
        uploadedBytes[i] = loaded
        report()
      },
    )
    uploadedBytes[i] = end - start
    report()
    return { partNumber, etag }
  })

  const completed = await completeMultipart({ fileKey, uploadId, parts })
  onProgress?.(100)
  return {
    fileUrl: completed.fileUrl || fileUrl,
    fileName: file.name,
    fileSize: file.size,
  }
}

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
