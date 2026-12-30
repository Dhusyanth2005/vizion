import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import './recorder.css'
import { RecorderEditor } from './RecorderEditor'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RecorderEditor />
  </React.StrictMode>
)
