import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from './App.tsx'
import { ThemeProvider } from './theme/ThemeProvider.tsx'
import { initializeTheme } from './theme/themes.ts'
import { DEFAULT_LOCALE, type AppLocale } from './i18n/core.ts'
import { LocaleProvider, getClientLocale, loadLocaleMessages } from './i18n/LocaleProvider.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { ToastProvider } from './components/ToastProvider.tsx'
import './index.css'

// Cache buster: 1
initializeTheme()

async function bootstrap() {
  const initialLocale = getClientLocale()
  const fallbackLocale = DEFAULT_LOCALE as AppLocale
  const [initialMessages, fallbackMessages] = await Promise.all(
    initialLocale === fallbackLocale
      ? [loadLocaleMessages(initialLocale), loadLocaleMessages(initialLocale)]
      : [loadLocaleMessages(initialLocale), loadLocaleMessages(fallbackLocale)],
  )

  // 路由表在 App 的 <Routes> 里。数据路由只在外面包一条通配路由，页面因此用得上只有数据路由才有的
  // useBlocker（设置页的离页确认）。
  const router = createBrowserRouter([
    { path: '*', element: <AuthProvider><App /></AuthProvider> },
  ])

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <LocaleProvider
        initialLocale={initialLocale}
        initialMessages={initialMessages}
        fallbackMessages={fallbackMessages}
      >
        <ThemeProvider>
          <ToastProvider>
            <RouterProvider router={router} />
          </ToastProvider>
        </ThemeProvider>
      </LocaleProvider>
    </StrictMode>,
  )
}

void bootstrap()
