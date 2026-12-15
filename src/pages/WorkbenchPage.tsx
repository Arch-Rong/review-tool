import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Button,
  Card,
  Col,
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
import {
  clearUsername,
  createTask,
  fetchProducers,
  fetchStats,
  fetchTasks,
  importCsv,
  patchTask,
} from '../api/client'
import { TaskDetailPanel } from '../components/TaskDetailPanel'
import type { Task, TaskStats } from '../shared/status'
import {
  PRODUCTION_STATUS_OPTIONS,
  REVIEW_ROUND_OPTIONS,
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
  const [reviewRound, setReviewRound] = useState<string | undefined>()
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
  const [newCaseCode, setNewCaseCode] = useState('')

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedId) || null,
    [tasks, selectedId],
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
          reviewRound,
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
    reviewRound,
    submitStatus,
  ])

  useEffect(() => {
    void reload()
  }, [reload])

  const handleReviewChange = async (task: Task, value: string) => {
    try {
      const updated = await patchTask(task.id, {
        review_status: value as Task['review_status'],
      })
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)))
      message.success('审核状态已更新')
      const statsRes = await fetchStats()
      setStats(statsRes)
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新失败')
    }
  }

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
      width: 110,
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
      width: 200,
      render: (_, row) => (
        <Space size={4} direction="vertical">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {reviewDisplay(row)}
          </Typography.Text>
          <Select
            size="small"
            value={row.review_status}
            style={{ width: 128 }}
            options={REVIEW_STATUS_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
            }))}
            onClick={(e) => e.stopPropagation()}
            onChange={(v) => void handleReviewChange(row, v)}
          />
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
      dataIndex: 'file_url',
      width: 80,
      render: (url: string | null) =>
        url ? (
          <Typography.Link
            href={url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
          >
            成片
          </Typography.Link>
        ) : (
          <Typography.Text type="secondary">无</Typography.Text>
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
                placeholder="审核轮次"
                style={{ width: 100 }}
                value={reviewRound}
                onChange={setReviewRound}
                options={REVIEW_ROUND_OPTIONS.map((o) => ({
                  value: String(o.value),
                  label: o.label,
                }))}
              />
              <Select
                allowClear
                placeholder="本轮结果"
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

      <Modal
        title="简易创建任务"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => {
          void (async () => {
            try {
              const task = await createTask({
                case_code: newCaseCode,
                producer: username,
              })
              message.success('已创建')
              setCreateOpen(false)
              setNewCaseCode('')
              await reload()
              setSelectedId(task.id)
            } catch (err) {
              message.error(err instanceof Error ? err.message : '创建失败')
            }
          })()
        }}
      >
        <Input
          placeholder="剧名场次，如 Case230010"
          value={newCaseCode}
          onChange={(e) => setNewCaseCode(e.target.value)}
        />
      </Modal>
    </div>
  )
}
