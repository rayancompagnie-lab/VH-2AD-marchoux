import { ref, set, remove } from 'firebase/database'
import { db } from '../firebase'

// Convertit la clé VAPID base64 en Uint8Array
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
  return Notification.permission // 'default' | 'granted' | 'denied'
}

// Génère une clé courte pour stocker l'abonnement dans Firebase
function subscriptionKey(subscription) {
  const endpoint = subscription.endpoint
  let hash = 0
  for (let i = 0; i < endpoint.length; i++) {
    hash = (hash << 5) - hash + endpoint.charCodeAt(i)
    hash |= 0
  }
  return 'sub_' + Math.abs(hash)
}

export async function subscribeToPush(uid) {
  if (!isPushSupported()) {
    throw new Error("Les notifications ne sont pas supportées sur cet appareil/navigateur.")
  }

  const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY
  if (!vapidKey) {
    throw new Error("Clé VAPID publique (VITE_VAPID_PUBLIC_KEY) manquante.")
  }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error("Permission refusée. Autorise les notifications dans les réglages.")
  }

  // On utilise le même SW que celui du cache PWA
  const registration = await navigator.serviceWorker.ready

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

  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()

  if (subscription) {
    const key = subscriptionKey(subscription)
    await remove(ref(db, `users/${uid}/pushSubscriptions/${key}`))
    await subscription.unsubscribe()
  }
}

export async function hasActiveSubscription() {
  if (!isPushSupported()) return false
  try {
    const registration = await navigator.serviceWorker.ready
    const subscription = await registration.pushManager.getSubscription()
    return !!subscription
  } catch {
    return false
  }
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