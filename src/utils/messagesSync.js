import { ref, set, push, onValue, get } from 'firebase/database'
import { db, auth } from '../firebase' // ✨ On importe auth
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

export async function sendMessage(basePath, payload) {
  // ✨ SÉCURITÉ : On attend que Firebase confirme que l'utilisateur est bien connecté
  if (!auth.currentUser) {
    throw new Error("Vous devez être connecté pour envoyer un message.")
  }

  const newRef = push(ref(db, basePath))
  const msgId = newRef.key
  
  // ✨ On injecte l'UID DIRECTEMENT ICI pour être sûr que c'est le bon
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

  return msgId
}

export async function flushQueue() {
  const queue = await getQueue()
  if (queue.length === 0) return 0

  console.log(`📤 Envoi de ${queue.length} message(s) en attente`)

  let sent = 0
  for (const item of queue) {
    try {
      const msgRef = ref(db, `${item.basePath}/${item.id}`)
      await set(msgRef, item.payload)
      await removeFromQueue(item.id)
      sent++
    } catch (e) {
      console.warn('Échec envoi message en attente:', e)
    }
  }

  console.log(`✅ ${sent}/${queue.length} message(s) envoyé(s)`)
  return sent
}

export function watchOnlineStatus() {
  window.addEventListener('online', () => {
    console.log('🌐 Connexion rétablie')
    flushQueue()
  })
}