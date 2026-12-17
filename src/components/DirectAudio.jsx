import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { ref, onValue, set, remove, push, update, get } from 'firebase/database'
import { db } from '../firebase'

// Chargement unique du SDK Agora
if (typeof window !== 'undefined' && !window.AgoraRTC && !document.getElementById('agora-script')) {
  const script = document.createElement('script')
  script.id = 'agora-script'
  script.src = 'https://download.agora.io/sdk/release/AgoraRTC_N.js'
  script.async = true
  document.body.appendChild(script)
}

export default function DirectAudio() {
  const { user, isAdmin, profile } = useAuth()
  const [liveData, setLiveData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [joined, setJoined] = useState(false)
  const [isMuted, setIsMuted] = useState(false)
  const [isHost, setIsHost] = useState(false)
  const [auditeurs, setAuditeurs] = useState([])

  const clientRef = useRef(null)
  const localAudioTrackRef = useRef(null)
  const auditeursRef = useRef([])
  const isLeavingRef = useRef(false)
  const hostGuardRef = useRef(null)

  // Coupe toute lecture audio locale (anti-écho)
  function disableLocalPlayback() {
    document.querySelectorAll('audio, video').forEach((el) => {
      try {
        if (el.srcObject && el.srcObject.getAudioTracks?.().length > 0) {
          el.muted = true
          el.volume = 0
          el.pause()
          el.srcObject = null
        } else if (!el.paused) {
          el.muted = true
          el.volume = 0
          el.pause()
        }
      } catch (e) {}
    })
  }

  const cleanupFirebase = async (force = false) => {
    if (isHost && user && (!isLeavingRef.current || force)) {
      isLeavingRef.current = true

      try {
        const liveSnap = await get(ref(db, 'live/direct'))
        const data = liveSnap.val()

        if (data?.active && data.hostUid === user.uid) {
          await push(ref(db, 'live/historique'), {
            hostUid: user.uid,
            hostName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
            startedAt: data.startedAt || Date.now(),
            endedAt: Date.now(),
            auditeurs: auditeursRef.current
          })
          await remove(ref(db, 'live/direct'))
          await remove(ref(db, 'live/auditeurs'))
        }
      } catch (e) {
        console.warn('Erreur cleanup live:', e)
      }
    }
  }

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (isHost) cleanupFirebase()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (isHost) cleanupFirebase()
    }
  }, [isHost, user])

  // Sécurité anti-fantôme : nettoyage si lastPing > 15 secondes
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const snap = await get(ref(db, 'live/direct'))
        const data = snap.val()
        if (data?.active && data.lastPing && Date.now() - data.lastPing > 15000) {
          await remove(ref(db, 'live/direct'))
          await remove(ref(db, 'live/auditeurs'))
        }
      } catch (e) {}
    }, 10000)
    return () => clearInterval(interval)
  }, [])

  // Ping de l'hôte
  useEffect(() => {
    if (!isHost) return
    const pingInterval = setInterval(() => {
      update(ref(db, 'live/direct'), { lastPing: Date.now() })
    }, 5000)
    return () => clearInterval(pingInterval)
  }, [isHost])

  // Écoute l'état du direct
  useEffect(() => {
    const unsub = onValue(ref(db, 'live/direct'), (snap) => {
      const data = snap.val()
      setLiveData(data)
      setLoading(false)
      if (!data?.active && joined && !isLeavingRef.current) {
        leaveChannel(false)
      }
    })
    return unsub
  }, [joined])

  // Auditeurs
  useEffect(() => {
    if (!liveData?.active) return
    const unsub = onValue(ref(db, 'live/auditeurs'), (snap) => {
      const data = snap.val() || {}
      const list = Object.values(data)
      setAuditeurs(list)
      auditeursRef.current = list
    })
    return unsub
  }, [liveData?.active])

  async function joinChannel(asHost = false) {
    if (!window.AgoraRTC) {
      setError('SDK Agora en cours de chargement... Réessaie dans 2 secondes.')
      return
    }

    setError('')
    isLeavingRef.current = false

    try {
      const res = await fetch(`/api/agora-token?role=${asHost ? 'host' : 'audience'}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)

      const client = window.AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' })
      clientRef.current = client

      // ✅ Un auditeur n'écoute QUE l'hôte, et jamais un flux parasite
      client.on('user-published', async (remoteUser, mediaType) => {
        if (asHost) return // l'hôte ne lit jamais rien en local

        const currentHostUid = liveData?.hostAgoraUid
        if (currentHostUid && remoteUser.uid !== currentHostUid) {
          return // ignore les anciens flux fantômes
        }

        await client.subscribe(remoteUser, mediaType)
        if (mediaType === 'audio' && remoteUser.audioTrack) {
          remoteUser.audioTrack.play()
        }
      })

      // ✅ On force un UID unique côté Agora si le serveur renvoie 0
      let joinUid = data.uid
      if (!joinUid || joinUid === 0) {
        joinUid = Math.floor(Math.random() * 900000) + 100000
      }

      await client.join(data.appId, data.channel, data.token, joinUid)
      const myAgoraUid = client.uid || joinUid

      if (asHost) {
        // ✅ Micro avec annulation d'écho renforcée
        const localAudioTrack = await window.AgoraRTC.createMicrophoneAudioTrack({
          AEC: true, // Annulation d'écho
          ANS: true, // Réduction du bruit
          AGC: true  // Contrôle automatique du gain
        })

        localAudioTrackRef.current = localAudioTrack
        await client.publish([localAudioTrack])

        // ✅ On ne joue JAMAIS la piste locale, et on coupe tout retour audio
        disableLocalPlayback()

        // ✅ Garde-fou : coupe toute lecture locale toutes les secondes
        hostGuardRef.current = setInterval(() => {
          disableLocalPlayback()
          if (localAudioTrackRef.current?.play) {
            try { localAudioTrackRef.current.stop() } catch (e) {}
          }
        }, 1000)

        await set(ref(db, 'live/direct'), {
          active: true,
          hostUid: user.uid,
          hostName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
          hostAgoraUid: myAgoraUid,
          startedAt: Date.now(),
          lastPing: Date.now()
        })

        setIsHost(true)
      } else {
        await set(ref(db, `live/auditeurs/${user.uid}`), {
          uid: user.uid,
          name: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
          joinedAt: Date.now()
        })
      }

      setJoined(true)
    } catch (err) {
      setError("Impossible de rejoindre : " + err.message)
    }
  }

  async function leaveChannel(updateFirebase = true) {
    if (isLeavingRef.current && updateFirebase) return
    if (updateFirebase) isLeavingRef.current = true

    if (hostGuardRef.current) {
      clearInterval(hostGuardRef.current)
      hostGuardRef.current = null
    }

    if (updateFirebase && !isHost) {
      await remove(ref(db, `live/auditeurs/${user.uid}`))
    }

    if (localAudioTrackRef.current) {
      try {
        localAudioTrackRef.current.stop()
        localAudioTrackRef.current.close()
      } catch (e) {}
      localAudioTrackRef.current = null
    }

    if (clientRef.current) {
      try { await clientRef.current.leave() } catch (e) {}
      clientRef.current = null
    }

    if (updateFirebase && isHost) {
      await push(ref(db, 'live/historique'), {
        hostUid: user.uid,
        hostName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
        startedAt: liveData?.startedAt || Date.now(),
        endedAt: Date.now(),
        auditeurs: auditeursRef.current
      })
      await remove(ref(db, 'live/direct'))
      await remove(ref(db, 'live/auditeurs'))
    }

    setJoined(false)
    setIsMuted(false)
    setIsHost(false)
    setTimeout(() => { isLeavingRef.current = false }, 500)
  }

  async function toggleMute() {
    if (!localAudioTrackRef.current) return

    if (isMuted) {
      await localAudioTrackRef.current.setEnabled(true)
      setIsMuted(false)
    } else {
      await localAudioTrackRef.current.setEnabled(false)
      setIsMuted(true)
    }
  }

  if (loading) return <p>Chargement...</p>

  const isLive = !!liveData?.active
  const canStartDirect = isAdmin && !isLive
  const amITheHostButNotConnected = isLive && liveData?.hostUid === user.uid && !joined

  return (
    <div className="direct-audio" style={{ textAlign: 'center', padding: 20 }}>
      <h2>🎙️ Direct Audio</h2>
      {error && <p className="error">{error}</p>}

      {amITheHostButNotConnected && (
        <div style={{ background: '#fff3cd', padding: 16, borderRadius: 8, marginBottom: 20 }}>
          <p style={{ color: 'var(--color-crimson-dark)', fontWeight: 'bold' }}>
            ⚠️ Ancien direct resté ouvert.
          </p>
          <button
            onClick={() => cleanupFirebase(true)}
            style={{
              background: 'var(--color-crimson)',
              color: 'white',
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer'
            }}
          >
            Forcer la fermeture
          </button>
        </div>
      )}

      {!isLive && !joined && (
        <div>
          <p className="muted-small">Aucun direct en cours.</p>
          {canStartDirect && (
            <button
              onClick={() => joinChannel(true)}
              style={{
                background: 'var(--color-crimson)',
                color: 'white',
                padding: '10px 20px',
                borderRadius: 8,
                border: 'none',
                marginTop: 12,
                cursor: 'pointer',
                fontWeight: 'bold'
              }}
            >
              🔴 Démarrer un direct
            </button>
          )}
        </div>
      )}

      {isLive && !joined && !amITheHostButNotConnected && (
        <div>
          <p style={{ color: 'var(--color-crimson)', fontWeight: 'bold' }}>
            🔴 En direct avec {liveData?.hostName} !
          </p>
          <button
            onClick={() => joinChannel(false)}
            style={{
              background: 'var(--color-teal)',
              color: 'white',
              padding: '10px 20px',
              borderRadius: 8,
              border: 'none',
              marginTop: 12,
              cursor: 'pointer',
              fontWeight: 'bold'
            }}
          >
            🎧 Écouter le direct
          </button>
        </div>
      )}

      {joined && (
        <div>
          <p style={{ color: 'var(--color-green)', fontWeight: 'bold', marginBottom: 20 }}>
            {isHost ? '✅ Vous êtes en direct' : '✅ Vous écoutez le direct'}
          </p>

          {isHost && (
            <p className="muted-small" style={{ marginBottom: 16 }}>
              💡 Pour éviter tout écho, utilisez de préférence des écouteurs ou un casque.
            </p>
          )}

          <div style={{ marginBottom: 20 }}>
            {isHost && (
              <button
                onClick={toggleMute}
                style={{
                  marginRight: 10,
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  background: isMuted ? 'var(--color-crimson)' : 'var(--color-green)',
                  color: 'white',
                  fontWeight: 'bold'
                }}
              >
                {isMuted ? '🎙️ Activer' : '🔇 Couper'}
              </button>
            )}
            <button
              onClick={() => leaveChannel(true)}
              style={{
                background: 'var(--color-crimson-dark)',
                color: 'white',
                border: 'none',
                padding: '8px 16px',
                borderRadius: 8,
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              {isHost ? 'Arrêter' : 'Quitter'}
            </button>
          </div>

          {(isHost || isAdmin) && (
            <div
              style={{
                background: '#faf7ee',
                padding: 16,
                borderRadius: 12,
                maxWidth: 300,
                margin: '0 auto',
                border: '1px solid #ddd6c8'
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, color: 'var(--color-teal-dark)' }}>
                👥 Auditeurs ({auditeurs.length})
              </h3>
              {auditeurs.length === 0 && <p className="muted-small">Personne n'écoute...</p>}
              <ul style={{ listStyle: 'none', padding: 0, margin: '10px 0 0 0', textAlign: 'left' }}>
                {auditeurs.map((a) => (
                  <li
                    key={a.uid}
                    style={{
                      padding: '6px 0',
                      borderBottom: '1px solid #eee7d5',
                      fontSize: 14
                    }}
                  >
                    🎧 {a.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}