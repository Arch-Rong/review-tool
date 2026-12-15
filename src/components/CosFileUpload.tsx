import { Progress, Space, Typography, Upload, message } from 'antd'
import { InboxOutlined } from '@ant-design/icons'
import { useState } from 'react'
import { fetchHealth } from '../api/client'
import { uploadFileToCos } from '../api/upload'

interface CosFileUploadProps {
  /** 用于 COS 对象路径；创建前可用场次草稿或 temporary */
  caseCode: string
  label?: string
  accept?: string
  /** 为 true 时仅允许视频；成片附件上传请传 false */
  requireVideo?: boolean
  value?: string
  fileName?: string
  onUploaded: (result: { fileUrl: string; fileName: string }) => void
  onClear?: () => void
}

export function CosFileUpload({
  caseCode,
  label = '上传视频到 COS',
  accept = 'video/*,.mp4,.mov,.webm,.mkv,.m4v',
  requireVideo = true,
  value,
  fileName,
  onUploaded,
  onClear,
}: CosFileUploadProps) {
  const [percent, setPercent] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)

  const handleFile = async (file: File) => {
    const code = caseCode.trim() || 'draft'
    if (
      requireVideo &&
      !file.type.startsWith('video/') &&
      !/\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name)
    ) {
      message.warning('请上传视频文件')
      return false
    }

    setUploading(true)
    setPercent(0)
    try {
      const health = await fetchHealth()
      if (!health.cos?.configured) {
        throw new Error(
          '未配置 COS 密钥，无法上传。请在 .env 填写 COS_SECRET_ID / COS_SECRET_KEY 后重启后端；也可先粘贴已有链接。',
        )
      }
      const result = await uploadFileToCos(file, code, (p) => setPercent(p))
      onUploaded({ fileUrl: result.fileUrl, fileName: result.fileName })
      message.success('本地文件已上传，已生成 COS 链接')
    } catch (err) {
      message.error(err instanceof Error ? err.message : '上传失败')
      setPercent(null)
    } finally {
      setUploading(false)
    }
    return false
  }

  return (
    <div>
      {label ? (
        <Typography.Text type="secondary">{label}</Typography.Text>
      ) : null}
      {value ? (
        <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 4 }}>
          <Typography.Link href={value} target="_blank" rel="noreferrer">
            {fileName || '已上传文件'}
          </Typography.Link>
          {onClear ? (
            <Typography.Link type="secondary" onClick={onClear}>
              清除
            </Typography.Link>
          ) : null}
        </Space>
      ) : null}
      <Upload.Dragger
        multiple={false}
        showUploadList={false}
        disabled={uploading}
        accept={accept}
        beforeUpload={(file) => {
          void handleFile(file)
          return false
        }}
        style={{ marginTop: 8 }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">
          {uploading ? '上传中…' : '点击选择本地文件，或拖拽到此处'}
        </p>
        <p className="ant-upload-hint">
          从本机上传到 COS；大文件（&gt;10MB）自动分片
        </p>
      </Upload.Dragger>
      {percent !== null ? (
        <Progress percent={percent} size="small" style={{ marginTop: 8 }} />
      ) : null}
    </div>
  )
}
