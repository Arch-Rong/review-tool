# 数据库表设计

> SQLite 单库单表首版。配套：[需求说明](./requirements.md)、[SQLite 与部署](./sqlite-and-deployment.md)

库文件默认路径：`.runtime/data.sqlite`（可用环境变量 `SQLITE_PATH` 覆盖）。

---

## 1. 设计原则

| 原则 | 说明 |
| --- | --- |
| 一任务一行 | 对应飞书多维表格一行（一场次） |
| 视频外置 | 成片只存 COS URL，不存二进制 |
| 轮次 + 轮内结果 | `review_round` 表示第几审，`review_status` 表示这一轮结果 |
| 无用户表 | 制作人 / 审核人 / 操作者为自由文本 |

---

## 2. 表：`tasks`

### 2.1 字段一览

| 字段 | 类型 | 约束 | 说明 |
| --- | --- | --- | --- |
| `id` | INTEGER | PK，自增 | 内部主键 |
| `case_code` | TEXT | NOT NULL，UNIQUE | 剧名场次，如 `Case230001` |
| `title` | TEXT | NOT NULL | 展示标题，首版可与 `case_code` 相同 |
| `producer` | TEXT | NOT NULL，默认 `''` | 制作人 |
| `reviewer` | TEXT | 可空 | 审核人（手填，无权限） |
| `production_status` | TEXT | NOT NULL，默认 `not_started` | 制作状态 |
| `review_round` | INTEGER | NOT NULL，默认 `1` | 当前审核轮次：`1` 一审 / `2` 二审 |
| `review_status` | TEXT | NOT NULL，默认 `pending` | **当前这一轮**的结果 |
| `submit_status` | TEXT | NOT NULL，默认 `pending` | 提交状态 |
| `review_comment_1` | TEXT | 可空 | 一审意见（累积保留） |
| `review_comment_2` | TEXT | 可空 | 二审意见（累积保留） |
| `description` | TEXT | 可空 | 任务描述 |
| `deadline` | TEXT | 可空 | 截止时间（文本） |
| `duration_sec` | REAL | 可空 | 最终时长（秒） |
| `source_file_url` | TEXT | 可空 | 任务原片（创建时指派的参考/原始视频） |
| `source_file_name` | TEXT | 可空 | 原片文件名 |
| `file_url` | TEXT | 可空 | 送审成片 COS URL |
| `file_name` | TEXT | 可空 | 成片原始文件名 |
| `submit_note` | TEXT | 可空 | 提交说明（可选） |
| `created_at` | TEXT | NOT NULL | 创建时间 ISO |
| `updated_at` | TEXT | NOT NULL | 更新时间 ISO |
| `created_by` | TEXT | 可空 | 创建者用户名 |
| `updated_by` | TEXT | 可空 | 最后修改者用户名 |

### 2.2 枚举取值

**`production_status`**

| code | 中文 |
| --- | --- |
| `not_started` | 未开始 |
| `in_progress` | 进行中 |
| `completed` | 已完成 |

**`submit_status`**

| code | 中文 | 含义 |
| --- | --- | --- |
| `pending` | 待提交 | 尚未正式交卷 |
| `submitted` | 已提交 | 已进入审核流程 |

**`review_round`**

| 值 | 含义 |
| --- | --- |
| `1` | 当前在一审 |
| `2` | 当前在二审 |

**`review_status`（轮内结果，仅三态）**

| code | 中文 | 含义 |
| --- | --- | --- |
| `pending` | 待审核 | 本轮等待审核 |
| `need_revision` | 需要修改 | 本轮打回改片 |
| `approved` | 已通过 | 本轮通过（一审通过会自动进入二审，见状态机） |

### 2.3 索引

```sql
CREATE UNIQUE INDEX -- 由 UNIQUE(case_code) 提供
CREATE INDEX idx_tasks_producer ON tasks(producer);
CREATE INDEX idx_tasks_review_status ON tasks(review_status);
CREATE INDEX idx_tasks_review_round ON tasks(review_round);
CREATE INDEX idx_tasks_production_status ON tasks(production_status);
```

---

## 3. 审核状态机

```text
提交审核（需已有 file_url）
  → submit_status = submitted
  → review_status = pending
  → review_round 保持（改片再交仍在当前轮；新建默认为 1）

一审（round=1）选「已通过」
  → review_round = 2
  → review_status = pending          # 进入二审待审

一审选「需要修改」
  → review_round = 1
  → review_status = need_revision

二审（round=2）选「已通过」
  → review_round = 2
  → review_status = approved         # 整单完成
  → production_status = completed    # 自动标制作完成

二审选「需要修改」（从一审重来）
  → review_round = 1
  → review_status = need_revision
```

**整单完成判定**：`review_round = 2` 且 `review_status = approved`。

**待审列表**：`submit_status = submitted` 且 `review_status = pending`。

应用层在 `PATCH` 修改 `review_status` 时执行跃迁；导入 / 再提交使用「原样写入」，避免误触发跃迁。

---

## 4. 与飞书旧状态的导入映射

| 飞书审核状态 | 导入后 |
| --- | --- |
| 待审核 / 再次审核 | `review_status=pending`，默认 `review_round=1` |
| 需要修改 / 未通过 | `review_status=need_revision`，`review_round=1` |
| 已通过 | `review_status=approved`，默认 `review_round=2`（视为整单完成） |

本地已有库若仍是旧五态（`pending_review` 等），启动时 `migrateSchema` 会改写为新模型。

---

## 5. 常用查询口径

| 场景 | 条件 |
| --- | --- |
| 待一审 | `review_round=1 AND review_status='pending' AND submit_status='submitted'` |
| 待二审 | `review_round=2 AND review_status='pending'` |
| 需修改 | `review_status='need_revision'` |
| 已完成 | `review_round=2 AND review_status='approved'` |
| 我的任务 | `producer = :username` |

---

## 6. 后续可扩展（未建表）

| 方向 | 说明 |
| --- | --- |
| `attachments` | 多文件 / 多版本 |
| `users` | 用户名白名单 |
| 删除 `submit_note` | 确认不用后再删列 |
