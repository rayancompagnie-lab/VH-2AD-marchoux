import webpush from 'web-push'

const VAPID_PUBLIC = process.env.VITE_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY
const VAPID_EMAIL = process.env.VAPID_EMAIL || 'mailto:contact@vh-2ad-marchoux.vercel.app'

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC, VAPID_PRIVATE)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return res.status(500).json({ error: 'Clés VAPID manquantes côté serveur.' })
  }

  const { subscriptions, title, body, url } = req.body || {}

  if (!title || !body) {
    return res.status(400).json({ error: 'title et body obligatoires.' })
  }

  let targets = []

  if (Array.isArray(subscriptions) && subscriptions.length > 0) {
    targets = subscriptions
  } else if (req.body?.targetUid || req.body?.all) {
    // Utilise Firebase REST API (si règles permettent admin) ou Admin SDK si dispo
    try {
      const adminModule = await import('firebase-admin')
      const admin = adminModule.default || adminModule

      if (!admin.apps.length) {
        const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
        admin.initializeApp({
          credential: admin.credential.cert(serviceAccount),
          databaseURL: process.env.FIREBASE_DATABASE_URL
        })
      }

      const db = admin.database()
      let usersData = {}

      if (req.body.targetUid) {
        const snap = await db.ref(`users/${req.body.targetUid}/pushSubscriptions`).once('value')
        const subs = snap.val() || {}
        targets = Object.values(subs)
      } else if (req.body.all) {
        const snap = await db.ref('users').once('value')
        usersData = snap.val() || {}
        Object.values(usersData).forEach((u) => {
          if (u.pushSubscriptions) {
            targets.push(...Object.values(u.pushSubscriptions))
          }
        })
      }
    } catch (err) {
      return res.status(500).json({
        error: "Impossible de lire Firebase côté serveur : " + err.message
      })
    }
  }

  if (targets.length === 0) {
    return res.status(200).json({ success: true, sent: 0 })
  }

  const payload = JSON.stringify({ title, body, url: url || '/' })

  const results = await Promise.allSettled(
    targets.map((sub) => webpush.sendNotification(sub, payload))
  )

  const sent = results.filter((r) => r.status === 'fulfilled').length
  const failed = results.length - sent

  return res.status(200).json({ success: true, sent, failed })
}