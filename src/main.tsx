
// Вариативные шрифты — один импорт включает все начертания и оси вариации
import '@fontsource-variable/golos-text';
import '@fontsource-variable/onest';

// IBM Plex Mono — подключаем нужные начертания явно
// (обычный пакет не поддерживает единый variatic import)
import '@fontsource/ibm-plex-mono/400.css'; // regular
import '@fontsource/ibm-plex-mono/500.css'; // medium
import '@fontsource/ibm-plex-mono/700.css'; // bold

// Добавьте другие веса по необходимости
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import App from './App.tsx'
import { seed } from './db/seed'

// Дождаться сида, а не запустить фоном: ensureInstances на «Сегодня»
// стартует в эффекте сразу при монтировании и читает db.cycles — если
// рендер опередит запись сида, экземпляры циклов на первый заход
// молча не создадутся вовсе (см. задача 3 — обнаружено вручную в
// браузере, тестами на fake-indexeddb не ловится).
seed().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  )
})
