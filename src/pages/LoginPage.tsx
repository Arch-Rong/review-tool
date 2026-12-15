import { Button, Card, Form, Input, Typography } from 'antd'
import { setUsername } from '../api/client'

interface LoginPageProps {
  onLoggedIn: (username: string) => void
}

export function LoginPage({ onLoggedIn }: LoginPageProps) {
  const [form] = Form.useForm<{ username: string }>()

  return (
    <div className="login-page">
      <Card className="login-card" title="审核工具">
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          输入用户名即可进入，无需密码。姓名会用于「我的任务」筛选与操作记录。
        </Typography.Paragraph>
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => {
            const name = values.username.trim()
            setUsername(name)
            onLoggedIn(name)
          }}
        >
          <Form.Item
            name="username"
            label="用户名"
            rules={[{ required: true, message: '请输入用户名' }]}
          >
            <Input
              autoFocus
              size="large"
              placeholder="例如：王伯心"
              maxLength={40}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" size="large" block>
            进入工作台
          </Button>
        </Form>
      </Card>
    </div>
  )
}
