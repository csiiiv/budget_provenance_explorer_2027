import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const FmrExplorerApp = lazy(() =>
  import('./App.jsx').then((module) => ({ default: (props) => module.default(props) })))

createRoot(document.getElementById('app')).render(
  <Suspense fallback={<div className="loading" role="status">Loading title comparison…</div>}>
    <FmrExplorerApp mode="titles" />
  </Suspense>)
