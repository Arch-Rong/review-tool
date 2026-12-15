import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const ROOT_DIR = path.resolve(__dirname, '..')

function loadEnvFile(): void {
  const envPath = path.join(ROOT_DIR, '.env')
  if (!fs.existsSync(envPath)) return
  const text = fs.readFileSync(envPath, 'utf8')
  for (const line of text.split(/\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    // 允许 .env 覆盖空字符串（避免 shell 里已有 COS_SECRET_ID= 挡住配置）
    const existing = process.env[key]
    if (existing === undefined || existing === '') {
      process.env[key] = value
    }
  }
}

loadEnvFile()

export const config = {
  port: Number(process.env.PORT || 3780),
  sqlitePath:
    process.env.SQLITE_PATH ||
    path.join(ROOT_DIR, '.runtime', 'data.sqlite'),
  cos: {
    secretId: process.env.COS_SECRET_ID || '',
    secretKey: process.env.COS_SECRET_KEY || '',
    bucket: process.env.COS_BUCKET || 'baimo-task-1398842995',
    region: process.env.COS_REGION || 'ap-guangzhou',
    signExpires: Number(process.env.COS_SIGN_EXPIRES || 3600),
  },
}

export function isCosConfigured(): boolean {
  return Boolean(config.cos.secretId && config.cos.secretKey)
}
