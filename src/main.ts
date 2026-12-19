import './lib/theme'
import 'flag-icons/css/flag-icons.min.css'
import { createApp } from 'vue'
import App from './App.vue'
import { cleanVersionParam, registerServiceWorker } from './lib/version'
import './styles/main.css'

const navigationKeys = new Set([
  'Tab',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

document.addEventListener(
  'keydown',
  (event) => {
    if (!event.metaKey && !event.ctrlKey && !event.altKey && navigationKeys.has(event.key)) {
      document.documentElement.dataset.keyboard = 'true'
    }
  },
  true,
)

document.addEventListener(
  'pointerdown',
  () => {
    delete document.documentElement.dataset.keyboard
  },
  true,
)

cleanVersionParam()
registerServiceWorker()

createApp(App).mount('#app')
;(window as Window & { __solisBooted?: boolean }).__solisBooted = true
try {
  sessionStorage.removeItem('solis-boot-recover')
} catch {
  /* Private browsing or restricted storage. */
}
