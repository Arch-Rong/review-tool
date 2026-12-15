import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Button,
  Card,
  Col,
  DatePicker,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
  Upload,
  message,
} from 'antd'
import type { ColumnsType } from 'antd/es/table'
import type { Dayjs } from 'dayjs'
import {
  clearUsername,
  createTask,
  fetchProducers,
  fetchStats,
  fetchTasks,
  importCsv,
} from '../api/client'
import { CosFileUpload } from '../components/CosFileUpload'
import { ReviewModal } from '../components/ReviewModal'
import { TaskDetailPanel } from '../components/TaskDetailPanel'
import type { Task, TaskStats } from '../shared/status'
import {
  PRODUCTION_STATUS_OPTIONS,
  REVIEW_STATUS_OPTIONS,
  SUBMIT_STATUS_OPTIONS,
  colorOf,
  labelOf,
  reviewDisplay,
} from '../shared/status'

interface WorkbenchPageProps {
  username: string
  onLogout: () => void
}

type TabKey = 'all' | 'mine' | 'review'

export function WorkbenchPage({ username, onLogout }: WorkbenchPageProps) {
  const [tab, setTab] = useState<TabKey>('all')
  const [keyword, setKeyword] = useState('')
  const [producer, setProducer] = useState<string | undefined>()
  const [productionStatus, setProductionStatus] = useState<string | undefined>()
  const [reviewStatus, setReviewStatus] = useState<string | undefined>()
  const [submitStatus, setSubmitStatus] = useState<string | undefined>()
  const [tasks, setTasks] = useState<Task[]>([])
  const [stats, setStats] = useState<TaskStats>({
    total: 0,
    inProduction: 0,
    pendingReview: 0,
    completed: 0,
  })
  const [producers, setProducers] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [reviewTaskId, setReviewTaskId] = useState<number | null>(null)
  const [newCaseCode, setNewCaseCode] = useState('')
  const [newProducer, setNewProducer] = useState('')
  const [newReviewer, setNewReviewer] = useState('')
  const [newDeadline, setNewDeadline] = useState<Dayjs | null>(null)
  const [newSourceUrl, setNewSourceUrl] = useState('')
  const [newSourceName, setNewSourceName] = useState('')
  const [newDescription, setNewDescription] = useState('')

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedId) || null,
    [tasks, selectedId],
  )

  const reviewTask = useMemo(
    () => tasks.find((t) => t.id === reviewTaskId) || null,
    [tasks, reviewTaskId],
  )

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const [taskRes, statsRes, producerRes] = await Promise.all([
        fetchTasks({
          tab,
          keyword: keyword.trim() || undefined,
          producer,
          productionStatus,
          reviewStatus,
          submitStatus,
        }),
        fetchStats(),
        fetchProducers(),
      ])
      setTasks(taskRes.items)
      setStats(statsRes)
      setProducers(producerRes.items)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [
    tab,
    keyword,
    producer,
    productionStatus,
    reviewStatus,
    submitStatus,
  ])

  useEffect(() => {
    void reload()
  }, [reload])

  const columns: ColumnsType<Task> = [
    {
      title: '任务',
      dataIndex: 'title',
      render: (_, row) => (
        <div className="task-name-cell">
          <div className="task-title">{row.title}</div>
          <div className="task-code">{row.case_code}</div>
        </div>
      ),
    },
    {
      title: '制作人',
      dataIndex: 'producer',
      width: 100,
    },
    {
      title: '审核人',
      dataIndex: 'reviewer',
      width: 100,
      render: (v: string | null) => v || '—',
    },
    {
      title: '制作状态',
      dataIndex: 'production_status',
      width: 110,
      render: (value: Task['production_status']) => (
        <Tag color={colorOf(PRODUCTION_STATUS_OPTIONS, value)}>
          {labelOf(PRODUCTION_STATUS_OPTIONS, value)}
        </Tag>
      ),
    },
    {
      title: '审核',
      key: 'review',
      width: 140,
      render: (_, row) => (
        <Space size={4} direction="vertical">
          <Tag
            color={
              row.review_round === 2
                ? 'success'
                : colorOf(REVIEW_STATUS_OPTIONS, row.review_status)
            }
          >
            {reviewDisplay(row)}
          </Tag>
          <Button
            size="small"
            type="link"
            style={{ padding: 0, height: 'auto' }}
            onClick={(e) => {
              e.stopPropagation()
              setReviewTaskId(row.id)
            }}
          >
            审核
          </Button>
        </Space>
      ),
    },
    {
      title: '截止时间',
      dataIndex: 'deadline',
      width: 140,
      render: (v: string | null) => v || '—',
    },
    {
      title: '文件',
      key: 'files',
      width: 100,
      render: (_, row) => (
        <Space size={4} direction="vertical">
          {row.source_file_url ? (
            <Typography.Link
              href={row.source_file_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              原片
            </Typography.Link>
          ) : null}
          {row.file_url ? (
            <Typography.Link
              href={row.file_url}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => e.stopPropagation()}
            >
              成片
            </Typography.Link>
          ) : null}
          {!row.source_file_url && !row.file_url ? (
            <Typography.Text type="secondary">无</Typography.Text>
          ) : null}
        </Space>
      ),
    },
  ]

  return (
    <div className="workbench">
      <header className="workbench-header">
        <div>
          <Typography.Text type="secondary">制作中心 / </Typography.Text>
          <Typography.Text strong>工作分配</Typography.Text>
        </div>
        <Space>
          <Typography.Text>当前用户：{username}</Typography.Text>
          <Button
            onClick={() => {
              clearUsername()
              onLogout()
            }}
          >
            退出
          </Button>
        </Space>
      </header>

      <div className="workbench-body">
        <div className="workbench-main">
          <Row gutter={12} className="stats-row">
            <Col span={6}>
              <Card size="small">
                <div className="stat-label">任务总数</div>
                <div className="stat-value">{stats.total}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card size="small">
                <div className="stat-label">制作中</div>
                <div className="stat-value">{stats.inProduction}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card size="small">
                <div className="stat-label">待审核</div>
                <div className="stat-value">{stats.pendingReview}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card size="small">
                <div className="stat-label">已完成</div>
                <div className="stat-value">{stats.completed}</div>
              </Card>
            </Col>
          </Row>

          <div className="toolbar">
            <Tabs
              activeKey={tab}
              onChange={(k) => setTab(k as TabKey)}
              items={[
                { key: 'all', label: '全部任务' },
                { key: 'mine', label: '我的任务' },
                { key: 'review', label: '待我审核' },
              ]}
            />
            <Space wrap>
              <Input.Search
                allowClear
                placeholder="搜索剧名场次 / 标题"
                style={{ width: 220 }}
                onSearch={(v) => setKeyword(v)}
                onChange={(e) => {
                  if (!e.target.value) setKeyword('')
                }}
              />
              <Select
                allowClear
                placeholder="制作人"
                style={{ width: 120 }}
                value={producer}
                onChange={setProducer}
                options={producers.map((p) => ({ value: p, label: p }))}
              />
              <Select
                allowClear
                placeholder="制作状态"
                style={{ width: 120 }}
                value={productionStatus}
                onChange={setProductionStatus}
                options={PRODUCTION_STATUS_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
              />
              <Select
                allowClear
                placeholder="审核结果"
                style={{ width: 120 }}
                value={reviewStatus}
                onChange={setReviewStatus}
                options={REVIEW_STATUS_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
              />
              <Select
                allowClear
                placeholder="提交状态"
                style={{ width: 110 }}
                value={submitStatus}
                onChange={setSubmitStatus}
                options={SUBMIT_STATUS_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.label,
                }))}
              />
              <Button onClick={() => setCreateOpen(true)}>简易创建</Button>
              <Upload
                accept=".csv,text/csv"
                showUploadList={false}
                beforeUpload={(file) => {
                  void file.text().then(async (text) => {
                    try {
                      const result = await importCsv(text)
                      message.success(
                        `导入完成：新增 ${result.inserted}，更新 ${result.updated}`,
                      )
                      await reload()
                    } catch (err) {
                      message.error(
                        err instanceof Error ? err.message : '导入失败',
                      )
                    }
                  })
                  return false
                }}
              >
                <Button>导入 CSV</Button>
              </Upload>
              <Button onClick={() => void reload()}>刷新</Button>
            </Space>
          </div>

          <Table
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={tasks}
            pagination={{ pageSize: 20, showSizeChanger: true }}
            onRow={(row) => ({
              onClick: () => setSelectedId(row.id),
              className: row.id === selectedId ? 'row-selected' : undefined,
            })}
            size="middle"
          />
        </div>

        <aside className="workbench-side">
          <TaskDetailPanel
            task={selectedTask}
            onClose={() => setSelectedId(null)}
            onSaved={(task) => {
              setTasks((prev) =>
                prev.map((t) => (t.id === task.id ? task : t)),
              )
              void fetchStats().then(setStats)
            }}
          />
        </aside>
      </div>

      <ReviewModal
        task={reviewTask}
        open={reviewTaskId !== null}
        username={username}
        onClose={() => setReviewTaskId(null)}
        onSaved={(task) => {
          setTasks((prev) => prev.map((t) => (t.id === task.id ? task : t)))
          void fetchStats().then(setStats)
        }}
      />

      <Modal
        centered
        title="创建任务"
        open={createOpen}
        okText="创建"
        onCancel={() => setCreateOpen(false)}
        afterOpenChange={(open) => {
          if (open) {
            setNewProducer(username)
            setNewReviewer('')
            setNewDeadline(null)
            setNewSourceUrl('')
            setNewSourceName('')
            setNewDescription('')
          }
        }}
        onOk={() => {
          void (async () => {
            try {
              if (!newCaseCode.trim()) {
                message.warning('请填写剧名场次')
                return
              }
              if (!newProducer.trim()) {
                message.warning('请指派制作人')
                return
              }
              const sourceName =
                newSourceName.trim() ||
                (newSourceUrl.trim()
                  ? decodeURIComponent(
                      newSourceUrl
                        .trim()
                        .split('/')
                        .pop()
                        ?.split('?')[0] || '原片',
                    )
                  : undefined)
              const task = await createTask({
                case_code: newCaseCode.trim(),
                producer: newProducer.trim(),
                reviewer: newReviewer.trim() || undefined,
                deadline: newDeadline
                  ? newDeadline.format('YYYY-MM-DD HH:mm')
                  : undefined,
                description: newDescription.trim() || undefined,
                source_file_url: newSourceUrl.trim() || undefined,
                source_file_name: sourceName,
              })
              message.success('已创建')
              setCreateOpen(false)
              setNewCaseCode('')
              setNewDeadline(null)
              await reload()
              setSelectedId(task.id)
            } catch (err) {
              message.error(err instanceof Error ? err.message : '创建失败')
            }
          })()
        }}
      >
        <Space direction="vertical" style={{ width: '100%' }} size="middle">
          <div>
            <Typography.Text type="secondary">剧名场次</Typography.Text>
            <Input
              placeholder="如 Case230010"
              value={newCaseCode}
              onChange={(e) => setNewCaseCode(e.target.value)}
              style={{ marginTop: 4 }}
            />
          </div>
          <div>
            <Typography.Text type="secondary">指派制作人</Typography.Text>
            <Input
              placeholder="谁来完成"
              value={newProducer}
              onChange={(e) => setNewProducer(e.target.value)}
              list="producer-suggestions"
              style={{ marginTop: 4 }}
            />
            <datalist id="producer-suggestions">
              {producers.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </div>
          <div>
            <Typography.Text type="secondary">审核人（可选）</Typography.Text>
            <Input
              placeholder="可选"
              value={newReviewer}
              onChange={(e) => setNewReviewer(e.target.value)}
              style={{ marginTop: 4 }}
            />
          </div>
          <div>
            <Typography.Text type="secondary">截止时间（可选）</Typography.Text>
            <DatePicker
              showTime={{ format: 'HH:mm' }}
              format="YYYY-MM-DD HH:mm"
              placeholder="选择截止日期与时间"
              value={newDeadline}
              onChange={(value) => setNewDeadline(value)}
              style={{ marginTop: 4, width: '100%' }}
            />
          </div>
          <div>
            <Typography.Text type="secondary">
              任务原片（上传视频后自动生成 COS 链接）
            </Typography.Text>
            <Input
              placeholder="也可直接粘贴已有 COS 地址"
              value={newSourceUrl}
              onChange={(e) => {
                setNewSourceUrl(e.target.value)
                setNewSourceName('')
              }}
              style={{ marginTop: 4 }}
            />
            <div style={{ marginTop: 8 }}>
              <CosFileUpload
                caseCode={newCaseCode.trim() || 'draft'}
                label=""
                value={newSourceUrl || undefined}
                fileName={newSourceName || undefined}
                onUploaded={({ fileUrl, fileName }) => {
                  setNewSourceUrl(fileUrl)
                  setNewSourceName(fileName)
                }}
                onClear={() => {
                  setNewSourceUrl('')
                  setNewSourceName('')
                }}
              />
            </div>
          </div>
          <div>
            <Typography.Text type="secondary">任务说明（可选）</Typography.Text>
            <Input.TextArea
              rows={2}
              placeholder="任务要求"
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              style={{ marginTop: 4 }}
            />
          </div>
        </Space>
      </Modal>
    </div>
  )
}
