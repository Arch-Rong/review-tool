import { useEffect, useState } from 'react'
import {
  Button,
  DatePicker,
  Divider,
  Form,
  Input,
  Select,
  Space,
  Typography,
  message,
} from 'antd'
import dayjs from 'dayjs'
import { patchTask, submitTask } from '../api/client'
import type { Task } from '../shared/status'
import { PRODUCTION_STATUS_OPTIONS } from '../shared/status'
import { CosFileUpload } from './CosFileUpload'
import { CosMediaPreview } from './CosMediaPreview'

interface TaskDetailPanelProps {
  task: Task | null
  onClose: () => void
  onSaved: (task: Task) => void
}

function fileNameFromUrl(url: string, fallback: string): string {
  return decodeURIComponent(url.split('/').pop()?.split('?')[0] || fallback)
}

function formatDeadline(value: unknown): string | null {
  if (value == null || value === '') return null
  if (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { format?: unknown }).format === 'function'
  ) {
    return (value as { format: (f: string) => string }).format('YYYY-MM-DD HH:mm')
  }
  if (dayjs.isDayjs(value)) return value.format('YYYY-MM-DD HH:mm')
  const text = String(value).trim()
  return text && text !== '[object Object]' ? text : null
}

function formatDurationSec(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function TaskDetailPanel({
  task,
  onClose,
  onSaved,
}: TaskDetailPanelProps) {
  const [form] = Form.useForm()
  const [submitting, setSubmitting] = useState(false)
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [sourceFileUrl, setSourceFileUrl] = useState<string | null>(null)
  const [sourceFileName, setSourceFileName] = useState<string | null>(null)

  useEffect(() => {
    if (!task) return
    form.setFieldsValue({
      producer: task.producer,
      reviewer: task.reviewer || '',
      deadline: task.deadline ? dayjs(task.deadline) : null,
      production_status: task.production_status,
      description: task.description || '',
      submit_note: task.submit_note || '',
      duration_sec: task.duration_sec ?? undefined,
    })
    setFileUrl(task.file_url)
    setFileName(task.file_name)
    setSourceFileUrl(task.source_file_url)
    setSourceFileName(task.source_file_name)
  }, [task, form])

  if (!task) {
    return (
      <div className="detail-panel detail-panel--empty">
        <div className="detail-empty">
          <Typography.Text type="secondary">
            选择一条任务查看详情
          </Typography.Text>
        </div>
      </div>
    )
  }

  const handleSubmit = async () => {
    // 成片优先；若只传到原片，提交时自动作为送审文件
    const deliverableUrl = fileUrl || sourceFileUrl
    const deliverableName =
      (fileUrl ? fileName : null) ||
      sourceFileName ||
      (deliverableUrl ? fileNameFromUrl(deliverableUrl, '成片') : null)
    if (!deliverableUrl) {
      message.warning('请先在「送审成片」上传视频，或先关联原片后再提交')
      return
    }
    setSubmitting(true)
    try {
      const values = form.getFieldsValue()
      const updated = await submitTask(task.id, {
        producer: String(values.producer || ''),
        reviewer: values.reviewer ? String(values.reviewer) : null,
        deadline: formatDeadline(values.deadline),
        production_status: values.production_status,
        description: values.description ? String(values.description) : null,
        submit_note: values.submit_note ? String(values.submit_note) : '',
        duration_sec: formatDurationSec(values.duration_sec),
        source_file_url: sourceFileUrl,
        source_file_name: sourceFileName,
        file_url: deliverableUrl,
        file_name: deliverableName,
      })
      if (!fileUrl && sourceFileUrl) {
        setFileUrl(deliverableUrl)
        setFileName(deliverableName)
      }
      message.success('已提交审核，请等待审核人处理')
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  const saveSourceLink = async (url: string | null, name: string | null) => {
    setSourceFileUrl(url)
    setSourceFileName(name)
    try {
      const updated = await patchTask(task.id, {
        source_file_url: url,
        source_file_name: name,
      })
      message.success(url ? '已保存原片' : '已清除原片')
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    }
  }

  const saveFinalLink = async (url: string | null, name: string | null) => {
    setFileUrl(url)
    setFileName(name)
    try {
      const updated = await patchTask(task.id, {
        file_url: url,
        file_name: name,
      })
      message.success(url ? '已保存成片' : '已清除成片')
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    }
  }

  return (
    <div className="detail-panel">
      <div className="detail-header">
        <div className="detail-header-text">
          <Typography.Title level={4} style={{ margin: 0 }}>
            {task.title}
          </Typography.Title>
          <Typography.Text type="secondary">{task.case_code}</Typography.Text>
        </div>
        <Button type="text" onClick={onClose}>
          关闭
        </Button>
      </div>

      <div className="detail-scroll">
        <Form form={form} layout="vertical" className="detail-form">
          <div className="detail-meta-grid">
            <Form.Item name="producer" label="制作人">
              <Input />
            </Form.Item>
            <Form.Item name="reviewer" label="审核人">
              <Input placeholder="可选" />
            </Form.Item>
            <Form.Item name="deadline" label="截止时间">
              <DatePicker
                showTime={{ format: 'HH:mm' }}
                format="YYYY-MM-DD HH:mm"
                placeholder="选择截止日期与时间"
                style={{ width: '100%' }}
              />
            </Form.Item>
            <Form.Item name="production_status" label="制作状态">
              <Select
                options={PRODUCTION_STATUS_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
              />
            </Form.Item>
          </div>

          <Form.Item name="description" label="任务描述">
            <Input.TextArea rows={3} placeholder="任务说明" />
          </Form.Item>

          <Divider plain>任务原片</Divider>
          {sourceFileUrl ? (
            <div style={{ marginBottom: 8 }}>
              <Typography.Link
                href={sourceFileUrl}
                target="_blank"
                rel="noreferrer"
              >
                {sourceFileName || '查看原片'}
              </Typography.Link>
              <CosMediaPreview
                fileUrl={sourceFileUrl}
                fileName={sourceFileName}
              />
            </div>
          ) : (
            <Typography.Text type="secondary">尚未关联原片</Typography.Text>
          )}
          <CosFileUpload
            caseCode={task.case_code}
            label=""
            requireVideo
            onUploaded={({ fileUrl: url, fileName: name }) => {
              void (async () => {
                setSourceFileUrl(url)
                setSourceFileName(name)
                try {
                  const updated = await patchTask(task.id, {
                    source_file_url: url,
                    source_file_name: name,
                  })
                  onSaved(updated)
                } catch (err) {
                  message.error(err instanceof Error ? err.message : '保存失败')
                }
              })()
            }}
          />
          <Space.Compact style={{ width: '100%', marginTop: 8 }}>
            <Input
              placeholder="或粘贴已有原片链接"
              value={sourceFileUrl || ''}
              onChange={(e) => setSourceFileUrl(e.target.value.trim() || null)}
            />
            <Button
              onClick={() => {
                void saveSourceLink(
                  sourceFileUrl,
                  sourceFileUrl
                    ? fileNameFromUrl(sourceFileUrl, '原片')
                    : null,
                )
              }}
            >
              保存原片
            </Button>
          </Space.Compact>

          <Divider plain>送审成片</Divider>

          {fileUrl ? (
            <div>
              <Typography.Link href={fileUrl} target="_blank" rel="noreferrer">
                {fileName || '查看成片'}
              </Typography.Link>
              <CosMediaPreview fileUrl={fileUrl} fileName={fileName} />
            </div>
          ) : (
            <Typography.Text type="secondary">尚未关联送审成片</Typography.Text>
          )}

          <CosFileUpload
            caseCode={task.case_code}
            label=""
            requireVideo={false}
            accept="video/*,image/*,.zip,.rar,.7z,.pdf,.doc,.docx,.mp4,.mov,.webm"
            onUploaded={({ fileUrl: url, fileName: name }) => {
              void (async () => {
                setFileUrl(url)
                setFileName(name)
                try {
                  const updated = await patchTask(task.id, {
                    file_url: url,
                    file_name: name,
                  })
                  onSaved(updated)
                } catch (err) {
                  message.error(err instanceof Error ? err.message : '保存失败')
                }
              })()
            }}
          />
          <Space.Compact style={{ width: '100%', marginTop: 8 }}>
            <Input
              placeholder="或粘贴已有成片链接"
              value={fileUrl || ''}
              onChange={(e) => setFileUrl(e.target.value.trim() || null)}
            />
            <Button
              onClick={() => {
                if (!fileUrl) {
                  message.warning('请先粘贴链接或上传本地文件')
                  return
                }
                void saveFinalLink(fileUrl, fileNameFromUrl(fileUrl, '成片'))
              }}
            >
              保存成片
            </Button>
          </Space.Compact>

          <Form.Item
            name="duration_sec"
            label="最终时长（秒）"
            style={{ marginTop: 16 }}
          >
            <Input type="number" placeholder="可选，上传后可手填" />
          </Form.Item>

          <Form.Item name="submit_note" label="提交说明">
            <Input.TextArea rows={2} placeholder="本次提交说明" />
          </Form.Item>
        </Form>
      </div>

      <div className="detail-actions">
        <Button type="primary" onClick={handleSubmit} loading={submitting}>
          提交审核
        </Button>
      </div>
    </div>
  )
}
