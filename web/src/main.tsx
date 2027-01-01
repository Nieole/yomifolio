import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from './App.tsx'
import { PreferenceScope } from './session/PreferenceScope'
import { SUPPORTED_LOCALES } from './i18n/core'
import { loadLocaleMessages } from './i18n/LocaleProvider'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { ToastProvider } from './components/ToastProvider.tsx'
import './index.css'

async function bootstrap() {
  await Promise.all(SUPPORTED_LOCALES.map(loadLocaleMessages))

  // 路由表在 App 的 <Routes> 里。数据路由只在外面包一条通配路由，页面因此用得上只有数据路由才有的
  // useBlocker（设置页的离页确认）。
  const router = createBrowserRouter([
    { path: '*', element: <App /> },
  ])

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AuthProvider>
        <PreferenceScope>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </PreferenceScope>
      </AuthProvider>
    </StrictMode>,
  )
}

void bootstrap()
