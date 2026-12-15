import { useEffect, useState } from 'react'
import {
  Button,
  Divider,
  Form,
  Input,
  Progress,
  Select,
  Space,
  Typography,
  Upload,
  message,
} from 'antd'
import { InboxOutlined } from '@ant-design/icons'
import { patchTask, submitTask } from '../api/client'
import { uploadFileToCos } from '../api/upload'
import type { Task } from '../shared/status'
import {
  PRODUCTION_STATUS_OPTIONS,
  REVIEW_STATUS_OPTIONS,
  reviewDisplay,
} from '../shared/status'

interface TaskDetailPanelProps {
  task: Task | null
  onClose: () => void
  onSaved: (task: Task) => void
}

export function TaskDetailPanel({
  task,
  onClose,
  onSaved,
}: TaskDetailPanelProps) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const [fileUrl, setFileUrl] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)

  useEffect(() => {
    if (!task) return
    form.setFieldsValue({
      producer: task.producer,
      reviewer: task.reviewer || '',
      deadline: task.deadline || '',
      production_status: task.production_status,
      description: task.description || '',
      submit_note: task.submit_note || '',
      review_status: task.review_status,
      review_comment_1: task.review_comment_1 || '',
      review_comment_2: task.review_comment_2 || '',
      duration_sec: task.duration_sec ?? undefined,
    })
    setFileUrl(task.file_url)
    setFileName(task.file_name)
    setUploadPercent(null)
  }, [task, form])

  if (!task) {
    return (
      <div className="detail-empty">
        <Typography.Text type="secondary">选择一条任务查看详情</Typography.Text>
      </div>
    )
  }

  const collectPatch = () => {
    const values = form.getFieldsValue()
    return {
      producer: String(values.producer || ''),
      reviewer: values.reviewer ? String(values.reviewer) : null,
      deadline: values.deadline ? String(values.deadline) : null,
      production_status: values.production_status,
      description: values.description ? String(values.description) : null,
      submit_note: values.submit_note ? String(values.submit_note) : null,
      review_status: values.review_status,
      review_comment_1: values.review_comment_1
        ? String(values.review_comment_1)
        : null,
      review_comment_2: values.review_comment_2
        ? String(values.review_comment_2)
        : null,
      duration_sec:
        values.duration_sec === undefined || values.duration_sec === ''
          ? null
          : Number(values.duration_sec),
      file_url: fileUrl,
      file_name: fileName,
    }
  }

  const handleSaveDraft = async () => {
    setSaving(true)
    try {
      const updated = await patchTask(task.id, collectPatch())
      message.success('草稿已保存')
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = async () => {
    if (!fileUrl) {
      message.warning('请先上传成片再提交审核')
      return
    }
    setSubmitting(true)
    try {
      await patchTask(task.id, collectPatch())
      const updated = await submitTask(task.id, {
        submit_note: form.getFieldValue('submit_note') || undefined,
        file_url: fileUrl,
        file_name: fileName || undefined,
        duration_sec: form.getFieldValue('duration_sec') ?? null,
      })
      message.success('已提交审核')
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '提交失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleUpload = async (file: File) => {
    setUploadPercent(0)
    try {
      const result = await uploadFileToCos(file, task.case_code, (p) =>
        setUploadPercent(p),
      )
      setFileUrl(result.fileUrl)
      setFileName(result.fileName)
      message.success('上传成功')
      const updated = await patchTask(task.id, {
        file_url: result.fileUrl,
        file_name: result.fileName,
      })
      onSaved(updated)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '上传失败')
      setUploadPercent(null)
    }
    return false
  }

  return (
    <div className="detail-panel">
      <div className="detail-header">
        <div>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {task.title}
          </Typography.Title>
          <Typography.Text type="secondary">{task.case_code}</Typography.Text>
        </div>
        <Button type="text" onClick={onClose}>
          关闭
        </Button>
      </div>

      <Form form={form} layout="vertical" className="detail-form">
        <div className="detail-meta-grid">
          <Form.Item name="producer" label="制作人">
            <Input />
          </Form.Item>
          <Form.Item name="reviewer" label="审核人">
            <Input placeholder="可选" />
          </Form.Item>
          <Form.Item name="deadline" label="截止时间">
            <Input placeholder="如 2026-12-20 18:00" />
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

        <Divider plain>完成内容</Divider>

        {fileUrl ? (
          <div className="file-preview">
            <Typography.Link href={fileUrl} target="_blank" rel="noreferrer">
              {fileName || '查看成片'}
            </Typography.Link>
            {fileUrl.match(/\.(mp4|webm|mov)(\?|$)/i) ? (
              <video src={fileUrl} controls className="file-video" />
            ) : null}
          </div>
        ) : (
          <Typography.Text type="secondary">尚未上传成片</Typography.Text>
        )}

        <Upload.Dragger
          multiple={false}
          showUploadList={false}
          accept="video/*,image/*,.zip,.rar,.7z,.pdf,.doc,.docx"
          beforeUpload={(file) => {
            void handleUpload(file)
            return false
          }}
          style={{ marginTop: 12 }}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">拖拽文件到此处，或点击上传</p>
          <p className="ant-upload-hint">
            支持视频、图片、文档与压缩包；大文件自动分片上传到 COS
          </p>
        </Upload.Dragger>
        {uploadPercent !== null ? (
          <Progress percent={uploadPercent} style={{ marginTop: 8 }} />
        ) : null}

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

        <Divider plain>审核</Divider>

        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          当前：{reviewDisplay(task)}
          {task.review_round === 1
            ? '。一审选「已通过」将自动进入二审待审；二审「需要修改」会回到一审。'
            : '。二审「已通过」即整单完成；「需要修改」将回到一审。'}
        </Typography.Paragraph>

        <Form.Item name="review_status" label="本轮审核结果">
          <Select
            options={REVIEW_STATUS_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
          />
        </Form.Item>
        <Form.Item name="review_comment_1" label="一审意见">
          <Input.TextArea rows={3} />
        </Form.Item>
        <Form.Item name="review_comment_2" label="二审意见">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>

      <div className="detail-actions">
        <Space>
          <Button onClick={handleSaveDraft} loading={saving}>
            保存草稿
          </Button>
          <Button type="primary" onClick={handleSubmit} loading={submitting}>
            提交审核
          </Button>
        </Space>
      </div>
    </div>
  )
}
