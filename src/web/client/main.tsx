import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/noto-sans-jp'
import { App } from './App.tsx'
import { locale } from './i18n.ts'
import { refreshOnReturn } from './refresh-on-return.ts'
import './styles.css'
import { UiProvider } from './ui/index.ts'

const root = document.getElementById('root')
if (!root) throw new Error('#root がありません')
refreshOnReturn()
createRoot(root).render(
  <StrictMode>
    <UiProvider locale={locale}>
      <App />
    </UiProvider>
  </StrictMode>,
)
