import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import HowItWorks from './HowItWorks'
import './index.css'

// One extra page besides the app: /how-it-works (src/HowItWorks.tsx).
const page = window.location.pathname.replace(/\/+$/, '').endsWith('/how-it-works') ? <HowItWorks /> : <App />

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode>{page}</React.StrictMode>)
