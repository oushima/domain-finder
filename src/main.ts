import './lib/theme'
import 'flag-icons/css/flag-icons.min.css'
import { createApp } from 'vue'
import App from './App.vue'
import { cleanVersionParam, registerServiceWorker } from './lib/version'
import './styles/main.css'

cleanVersionParam()
registerServiceWorker()

createApp(App).mount('#app')
;(window as Window & { __solisBooted?: boolean }).__solisBooted = true
try {
  sessionStorage.removeItem('solis-boot-recover')
} catch {
  /* Private browsing or restricted storage. */
}
