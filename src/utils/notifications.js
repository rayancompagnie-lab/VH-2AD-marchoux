import { ref, set, remove, get } from 'firebase/database'
import { db } from '../firebase'

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function getPermissionStatus() {
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}

export function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream
}

export function isStandalone() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

function subscriptionKey(subscription) {
  const endpoint = subscription.endpoint || ''
  let hash = 0
  for (let i = 0; i < endpoint.length; i++) {
    hash = (hash << 5) - hash + endpoint.charCodeAt(i)
    hash |= 0
  }
  return 'sub_' + Math.abs(hash)
}

async function waitForActiveRegistration(timeoutMs = 10000) {
  if (!('serviceWorker' in navigator)) {
    throw new Error('Service Worker non supporté')
  }

  let registration = await navigator.serviceWorker.getRegistration()
  if (!registration) {
    registration = await navigator.serviceWorker.register('/service-worker.js')
  }

  if (registration.active) return registration

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (registration.pushManager) resolve(registration)
      else reject(new Error('Service Worker non actif après délai'))
    }, timeoutMs)

    const check = () => {
      if (registration.active) {
        clearTimeout(timer)
        resolve(registration)
      }
    }

    if (registration.installing) {
      registration.installing.addEventListener('statechange', check)
    }
    if (registration.waiting) {
      registration.waiting.addEventListener('statechange', check)
    }
    check()
  })
}

// ✅ Sauvegarde dans Firebase un abonnement déjà existant sur l'appareil
export async function syncExistingSubscription(uid) {
  if (!uid || !isPushSupported()) return null
  try {
    const registration = await waitForActiveRegistration()
    const subscription = await registration.pushManager.getSubscription()
    if (!subscription) return null

    const key = subscriptionKey(subscription)
    await set(ref(db, `users/${uid}/pushSubscriptions/${key}`), {
      ...subscription.toJSON(),
      createdAt: Date.now()
    })
    console.log('✅ Abonnement push synchronisé dans Firebase')
    return subscription
  } catch (e) {
    console.warn('Sync abonnement échouée:', e)
    return null
  }
}

export async function subscribeToPush(uid) {
  if (!isPushSupported()) {
    throw new Error("Les notifications ne sont pas supportées sur cet appareil.")
  }

  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
  if (!vapidKey) {
    throw new Error("Clé VAPID publique manquante (VITE_VAPID_PUBLIC_KEY).")
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error("Permission refusée. Autorise les notifications dans les réglages.")
  }

  const registration = await waitForActiveRegistration()

  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey)
    })
  }

  const key = subscriptionKey(subscription)
  await set(ref(db, `users/${uid}/pushSubscriptions/${key}`), {
    ...subscription.toJSON(),
    createdAt: Date.now()
  })

  return subscription
}

export async function unsubscribeFromPush(uid) {
  if (!isPushSupported()) return
  try {
    const registration = await waitForActiveRegistration()
    const subscription = await registration.pushManager.getSubscription()
    if (subscription) {
      const key = subscriptionKey(subscription)
      await remove(ref(db, `users/${uid}/pushSubscriptions/${key}`))
      await subscription.unsubscribe()
    }
  } catch (e) {
    console.warn('Désabonnement échoué:', e)
  }
}

export async function hasActiveSubscription() {
  if (!isPushSupported()) return false
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    const subscription = await registration?.pushManager.getSubscription()
    return !!subscription
  } catch {
    return false
  }
}