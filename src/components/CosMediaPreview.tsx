import { useEffect, useState } from 'react'
import { Typography } from 'antd'
import { fetchDownloadUrl } from '../api/client'

interface CosMediaPreviewProps {
  fileUrl: string
  fileName?: string | null
}

function isVideoUrl(url: string, name?: string | null): boolean {
  const target = `${name || ''} ${url}`
  return /\.(mp4|webm|mov|m4v)(\?|$)/i.test(target)
}

/**
 * 本桶对象可能是私有的：用短期 GET 预签名喂给 video，
 * 同时尽量把对象改为公有读，方便列表「原片」外链打开。
 */
export function CosMediaPreview({ fileUrl, fileName }: CosMediaPreviewProps) {
  const [playUrl, setPlayUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setPlayUrl(null)
    setError(null)
    if (!fileUrl.trim()) return

    void (async () => {
      try {
        const { downloadUrl } = await fetchDownloadUrl({ fileUrl })
        if (!cancelled) setPlayUrl(downloadUrl)
      } catch (err) {
        // 非本桶或签发失败时回退原始 URL
        if (!cancelled) {
          setPlayUrl(fileUrl)
          setError(err instanceof Error ? err.message : '预览地址签发失败')
        }
      }
    })()

    return () => {
      cancelled = true
    }
  }, [fileUrl])

  if (!isVideoUrl(fileUrl, fileName)) {
    return null
  }

  return (
    <div className="file-preview" style={{ marginTop: 8 }}>
      {playUrl ? (
        <video
          key={playUrl}
          src={playUrl}
          controls
          preload="metadata"
          className="file-video"
        />
      ) : (
        <Typography.Text type="secondary">加载预览中…</Typography.Text>
      )}
      {error ? (
        <Typography.Text type="secondary" style={{ display: 'block', marginTop: 4 }}>
          {error}（已尝试直接播放原链接）
        </Typography.Text>
      ) : null}
    </div>
  )
}
