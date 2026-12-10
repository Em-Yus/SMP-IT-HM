import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import 'katex/dist/katex.min.css'
import './index.css'
import { initPwaInstallManager, registerPwaServiceWorker } from './utils/pwaInstallManager'

initPwaInstallManager()
registerPwaServiceWorker()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
