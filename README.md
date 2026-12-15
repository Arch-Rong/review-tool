# 审核工具（Review Tool）

轻量 Web 工具：用列表 + 详情替代飞书多维表格中的制作 / 审核协作，**视频上传到腾讯云 COS**，任务状态与意见落在 **SQLite**。首版简单用户名登录、无密码、不分权限。

## 文档

| 文档 | 说明 |
| --- | --- |
| [需求说明](docs/requirements.md) | 背景、字段、状态流、界面范围、上传与验收 |
| [数据库表设计](docs/database-schema.md) | `tasks` 字段、枚举、两轮审核状态机 |
| [SQLite 与部署](docs/sqlite-and-deployment.md) | 为何用 SQLite、多人如何访问、部署形态 |

## 技术要点

- 前端：React + TypeScript + Vite + Ant Design
- 后端：Node（Express）+ 内置 `node:sqlite`
- 对象存储：COS 桶 `baimo-task-1398842995`（预签名直传）
- 协作：一台机器跑服务，同事用浏览器访问同一地址

## 本地开发

需要 Node.js 22+（推荐 24）、pnpm。

```bash
cp .env.example .env
# 编辑 .env，填入 COS_SECRET_ID / COS_SECRET_KEY（上传成片需要）

pnpm install
pnpm dev
```

- 前端：http://localhost:5173（通过代理访问 API）
- API：http://localhost:3780
- SQLite 默认：`.runtime/data.sqlite`

未配置 COS 密钥时，列表 / 改状态 / 导入仍可用，上传会提示配置密钥。

## 单机给同事用

```bash
pnpm build
pnpm start
```

同事访问 `http://<这台机器内网IP>:3780`。进程同时托管前端静态资源与 API。

## CSV 导入

工作台「导入 CSV」：首行使用飞书列名（如 `剧名场次,制作人,制作状态,审核状态,...`），中文状态会自动映射为内部 code。已有 COS 链接可直接写入成片地址。

## 环境变量

见 [.env.example](.env.example)。密钥只放服务端，勿提交到 Git。
