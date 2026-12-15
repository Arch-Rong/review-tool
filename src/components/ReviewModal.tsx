import { useEffect, useState } from 'react'
import { Form, Input, Modal, Select, Typography, message } from 'antd'
import { patchTask } from '../api/client'
import type { Task } from '../shared/status'
import { REVIEW_STATUS_OPTIONS, reviewDisplay } from '../shared/status'

interface ReviewModalProps {
  task: Task | null
  open: boolean
  /** 当前登录用户，确认审核时写入 reviewer */
  username: string
  onClose: () => void
  onSaved: (task: Task) => void
}

export function ReviewModal({
  task,
  open,
  username,
  onClose,
  onSaved,
}: ReviewModalProps) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !task) return
    // 界面暂只暴露一轮审核；二审 comment_2 字段保留但不展示
    form.setFieldsValue({
      review_status:
        task.review_round === 2 ? 'approved' : task.review_status,
      review_comment_1: task.review_comment_1 || '',
    })
  }, [open, task, form])

  const handleOk = async () => {
    if (!task) return
    const values = await form.validateFields()
    setSaving(true)
    try {
      const reviewer = username.trim()
      const updated = await patchTask(task.id, {
        review_status: values.review_status,
        review_comment_1: values.review_comment_1
          ? String(values.review_comment_1)
          : null,
        ...(reviewer ? { reviewer } : {}),
      })
      message.success(
        reviewer ? `审核已提交（审核人：${reviewer}）` : '审核已提交',
      )
      onSaved(updated)
      onClose()
    } catch (err) {
      message.error(err instanceof Error ? err.message : '审核失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={task ? `审核 · ${task.title}` : '审核'}
      open={open}
      onCancel={onClose}
      onOk={() => void handleOk()}
      okText="确认审核"
      cancelText="取消"
      confirmLoading={saving}
      destroyOnHidden
      width={520}
    >
      {task ? (
        <Form form={form} layout="vertical">
          <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
            当前：{reviewDisplay(task)}
            。选「已通过」表示审核完成；「需要修改」由制作人改完再提交。
          </Typography.Paragraph>

          <Form.Item
            name="review_status"
            label="审核结果"
            rules={[{ required: true, message: '请选择审核结果' }]}
          >
            <Select
              options={REVIEW_STATUS_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
            />
          </Form.Item>

          <Form.Item name="review_comment_1" label="审核意见">
            <Input.TextArea rows={4} placeholder="填写审核意见" />
          </Form.Item>
        </Form>
      ) : null}
    </Modal>
  )
}
