import { ref, set, push, onValue, get } from 'firebase/database'
import { db, auth } from '../firebase'
import {
  getCachedMessages,
  saveCachedMessages,
  addToQueue,
  getQueue,
  removeFromQueue
} from './messagesCache'

export function listenMessages(basePath, callback) {
  const messagesRef = ref(db, basePath)

  return onValue(
    messagesRef,
    (snap) => {
      const data = snap.val() || {}
      saveCachedMessages(basePath, data)
      callback(data)
    },
    (err) => {
      console.warn('Erreur Firebase, lecture depuis le cache:', err)
      getCachedMessages(basePath).then(callback)
    }
  )
}

// ✅ Envoie l'ID token au serveur pour qu'il puisse lire les abonnements dans Firebase
async function triggerPushNotification({ basePath, payload, senderUid }) {
  try {
    if (!auth.currentUser) return
    const idToken = await auth.currentUser.getIdToken()

    const res = await fetch('/api/send-push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`
      },
      body: JSON.stringify({
        basePath,
        senderUid,
        authorName: payload.authorName,
        content: payload.content,
        type: payload.type
      })
    })

    const data = await res.json().catch(() => ({}))
    console.log('Push response:', data)
  } catch (e) {
    console.warn('Erreur notification push:', e)
  }
}

export async function sendMessage(basePath, payload) {
  if (!auth.currentUser) {
    throw new Error("Vous devez être connecté pour envoyer un message.")
  }

  const newRef = push(ref(db, basePath))
  const msgId = newRef.key

  const safePayload = {
    ...payload,
    authorUid: auth.currentUser.uid
  }

  if (navigator.onLine) {
    await set(newRef, safePayload)
  } else {
    console.log('📵 Hors ligne, message en attente')
    await addToQueue({
      id: msgId,
      basePath,
      payload: safePayload,
      createdAt: Date.now()
    })
  }

  // ✅ IMPORTANT : await pour que Vercel ne coupe pas la fonction avant l'envoi
  await triggerPushNotification({
    basePath,
    payload: safePayload,
    senderUid: auth.currentUser.uid
  })

  return msgId
}

export async function flushQueue() {
  const queue = await getQueue()
  if (queue.length === 0) return 0

  let sent = 0
  for (const item of queue) {
    try {
      const msgRef = ref(db, `${item.basePath}/${item.id}`)
      await set(msgRef, item.payload)
      await removeFromQueue(item.id)
      sent++

      await triggerPushNotification({
        basePath: item.basePath,
        payload: item.payload,
        senderUid: item.payload.authorUid
      })
    } catch (e) {
      console.warn('Échec envoi message en attente:', e)
    }
  }

  return sent
}

export function watchOnlineStatus() {
  window.addEventListener('online', () => {
    console.log('🌐 Connexion rétablie')
    flushQueue()
  })
}