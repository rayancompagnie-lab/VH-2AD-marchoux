import React, { useState, useEffect } from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import { AuthProvider } from './context/AuthContext.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { watchOnlineStatus } from './utils/messagesSync'
import './styles/app.css'

// Composant qui gère le bouton "Mettre à jour"
function PwaUpdatePrompt() {
  const [waitingWorker, setWaitingWorker] = useState(null)
  const [showPrompt, setShowPrompt] = useState(false)

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('/service-worker.js')
          .then((reg) => {
            console.log('✅ Service Worker enregistré:', reg.scope)
            
            // Si un SW est déjà en attente au chargement de la page
            if (reg.waiting) {
              setWaitingWorker(reg.waiting)
              setShowPrompt(true)
            }

            // Si un nouveau SW est trouvé en cours d'utilisation
            reg.addEventListener('updatefound', () => {
              const newWorker = reg.installing
              newWorker.addEventListener('statechange', () => {
                if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                  setWaitingWorker(newWorker)
                  setShowPrompt(true)
                }
              })
            })
          })
          .catch((err) => console.warn('⚠️ Service Worker non enregistré:', err))
      })

      // Si le SW prend le contrôle, on recharge la page
      let refreshing = false
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) {
          refreshing = true
          window.location.reload()
        }
      })
    }
  }, [])

  const handleUpdate = () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' })
      setShowPrompt(false)
    }
  }

  if (!showPrompt) return null

  return (
    <div style={{
      position: 'fixed',
      bottom: 20,
      left: '50%',
      transform: 'translateX(-50%)',
      background: 'var(--color-teal-dark)',
      color: 'white',
      padding: '12px 20px',
      borderRadius: 30,
      boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
      zIndex: 9999,
      display: 'flex',
      alignItems: 'center',
      gap: 12,
      fontSize: 14,
      fontWeight: 'bold',
      whiteSpace: 'nowrap'
    }}>
      <span>✨ Nouvelle version disponible</span>
      <button 
        onClick={handleUpdate}
        style={{
          background: 'var(--color-gold)',
          color: 'var(--color-teal-dark)',
          border: 'none',
          padding: '6px 14px',
          borderRadius: 20,
          fontWeight: '900',
          cursor: 'pointer'
        }}
      >
        Mettre à jour
      </button>
    </div>
  )
}

// Écoute le retour en ligne pour envoyer les messages en attente
watchOnlineStatus()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <App />
          <PwaUpdatePrompt />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>
)