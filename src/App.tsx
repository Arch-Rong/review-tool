import { useState } from 'react'
import { ConfigProvider, App as AntApp } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { getUsername } from './api/client'
import { LoginPage } from './pages/LoginPage'
import { WorkbenchPage } from './pages/WorkbenchPage'

function App() {
  const [username, setUsernameState] = useState(() => getUsername())

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#1677ff',
          borderRadius: 8,
        },
      }}
    >
      <AntApp>
        {username ? (
          <WorkbenchPage
            username={username}
            onLogout={() => setUsernameState('')}
          />
        ) : (
          <LoginPage onLoggedIn={(name) => setUsernameState(name)} />
        )}
      </AntApp>
    </ConfigProvider>
  )
}

export default App
