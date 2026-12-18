import webpush from 'web-push'

const VAPID_PUBLIC = process.env.VITE_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY
const VAPID_EMAIL = process.env.VAPID_EMAIL || 'mailto:rayan.compagnie@gmail.com'
const DB_URL =
  process.env.VITE_FIREBASE_DATABASE_URL ||
  process.env.FIREBASE_DATABASE_URL ||
  'https://vase-d-honneur-2ad-default-rtdb.europe-west1.firebasedatabase.app'

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC, VAPID_PRIVATE)
}

function labelForPath(basePath) {
  if (!basePath) return "Vases d'Honneur"
  if (basePath === 'posts/communion') return 'Communion Fraternelle'
  if (basePath === 'posts/culte') return 'Actualités'
  if (basePath === 'posts/travail') return 'Infos travail'
  if (basePath === 'groupes/kanegnon') return 'Kanegnon'
  if (basePath === 'groupes/leaman') return 'Leaman'
  if (basePath.startsWith('groupes/tribu-')) return 'Tribu'
  if (basePath.startsWith('groupes/badge-')) return 'Salon Badge'
  return 'Groupe'
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  if (!VAPID_PUBLIC || !VAPID_PRIVATE) {
    return res.status(500).json({ error: 'Clés VAPID manquantes côté serveur.' })
  }

  const authHeader = req.headers.authorization || ''
  const idToken = authHeader.replace('Bearer ', '').trim()

  if (!idToken) {
    return res.status(401).json({ error: 'Token utilisateur manquant.' })
  }

  const { basePath, senderUid, authorName, content, type } = req.body || {}

  try {
    // Lecture de tous les utilisateurs via REST API avec l'ID token (autorisé par "users/.read": "auth != null")
    const url = `${DB_URL}/users.json?auth=${encodeURIComponent(idToken)}`
    const resp = await fetch(url)
    if (!resp.ok) {
      const txt = await resp.text()
      return res.status(500).json({ error: `Lecture Firebase impossible (${resp.status}): ${txt}` })
    }

    const users = (await resp.json()) || {}

    const targets = []
    const seenEndpoints = new Set()

    for (const [uid, u] of Object.entries(users)) {
      if (!u || typeof u !== 'object') continue
      if (senderUid && uid === senderUid) continue // ✅ Ne notifie pas l'expéditeur

      const subs = u.pushSubscriptions || {}
      for (const [subKey, sub] of Object.entries(subs)) {
        if (!sub || !sub.endpoint) continue
        if (seenEndpoints.has(sub.endpoint)) continue
        seenEndpoints.add(sub.endpoint)
        targets.push({ sub, uid, subKey })
      }
    }

    if (targets.length === 0) {
      return res.status(200).json({ success: true, sent: 0, failed: 0, info: 'Aucun abonnement trouvé.' })
    }

    const groupLabel = labelForPath(basePath)
    const bodyText =
      type === 'image'
        ? `📷 Photo envoyée par ${authorName || 'un membre'}`
        : `${authorName || 'Un membre'}: ${(content || '').slice(0, 120)}`

    const payload = JSON.stringify({
      title: `${groupLabel}`,
      body: bodyText,
      url: '/'
    })

    const results = await Promise.allSettled(
      targets.map(({ sub }) => webpush.sendNotification(sub, payload))
    )

    let sent = 0
    let failed = 0

    results.forEach((r) => {
      if (r.status === 'fulfilled') sent++
      else {
        failed++
        console.warn('Échec push:', r.reason?.statusCode, r.reason?.body || r.reason?.message)
      }
    })

    return res.status(200).json({ success: true, sent, failed, total: targets.length })
  } catch (err) {
    console.error('Erreur send-push:', err)
    return res.status(500).json({ error: err.message })
  }
}