import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { ref, onValue, set, remove, push, update, get } from 'firebase/database'
import { db } from '../firebase'

if (
  typeof window !== 'undefined' &&
  !window.AgoraRTC &&
  !document.getElementById('agora-script')
) {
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
  const [endedMessage, setEndedMessage] = useState('')

  // ✅ État du chat en direct
  const [chatMessages, setChatMessages] = useState([])
  const [chatText, setChatText] = useState('')
  const [sendingChat, setSendingChat] = useState(false)
  const chatScrollRef = useRef(null)

  const clientRef = useRef(null)
  const localAudioTrackRef = useRef(null)
  const auditeursRef = useRef([])
  const isLeavingRef = useRef(false)
  const hostGuardRef = useRef(null)
  const wasLiveRef = useRef(false)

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

  // ✅ Supprime l'état du direct + le chat
  async function clearFirebaseLive() {
    try {
      const liveSnap = await get(ref(db, 'live/direct'))
      const data = liveSnap.val()
      if (data?.active && data.hostUid === user?.uid) {
        await push(ref(db, 'live/historique'), {
          hostUid: user.uid,
          hostName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
          startedAt: data.startedAt || Date.now(),
          endedAt: Date.now(),
          auditeurs: auditeursRef.current
        })
      }
    } catch (e) {
      console.warn('Historique live échoué:', e)
    }
    try { await remove(ref(db, 'live/direct')) } catch (e) {}
    try { await remove(ref(db, 'live/auditeurs')) } catch (e) {}
    try { await remove(ref(db, 'live/chat')) } catch (e) {} // ✅ Chat supprimé
  }

  useEffect(() => {
    const handleBeforeUnload = () => {
      if (isHost) clearFirebaseLive()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
      if (isHost) clearFirebaseLive()
    }
  }, [isHost, user])

  // Anti-fantôme
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const snap = await get(ref(db, 'live/direct'))
        const data = snap.val()
        if (data?.active && data.lastPing && Date.now() - data.lastPing > 15000) {
          await remove(ref(db, 'live/direct'))
          await remove(ref(db, 'live/auditeurs'))
          await remove(ref(db, 'live/chat'))
        }
      } catch (e) {}
    }, 10000)
    return () => clearInterval(interval)
  }, [])

  // Ping de l'hôte
  useEffect(() => {
    if (!isHost) return
    const pingInterval = setInterval(() => {
      update(ref(db, 'live/direct'), { lastPing: Date.now() }).catch(() => {})
    }, 5000)
    return () => clearInterval(pingInterval)
  }, [isHost])

  // Écoute l'état du direct
  useEffect(() => {
    const unsub = onValue(ref(db, 'live/direct'), (snap) => {
      const data = snap.val()
      setLiveData(data)
      setLoading(false)

      const nowLive = !!data?.active
      if (wasLiveRef.current && !nowLive) {
        setEndedMessage('Le direct est terminé.')
        setTimeout(() => setEndedMessage(''), 5000)
      }
      wasLiveRef.current = nowLive

      if (!nowLive && joined && !isLeavingRef.current) {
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

  // ✅ Écoute le chat en direct
  useEffect(() => {
    if (!liveData?.active) {
      setChatMessages([])
      return
    }
    const unsub = onValue(ref(db, 'live/chat'), (snap) => {
      const data = snap.val() || {}
      const list = Object.entries(data)
        .map(([id, m]) => ({ id, ...m }))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      setChatMessages(list)
    })
    return unsub
  }, [liveData?.active])

  // Auto-scroll chat
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight
    }
  }, [chatMessages])

  // ✅ Envoi d'un message dans le chat du direct
  async function sendChat(e) {
    e.preventDefault()
    if (!chatText.trim() || sendingChat || !user) return
    setSendingChat(true)
    try {
      const newRef = push(ref(db, 'live/chat'))
      await set(newRef, {
        authorUid: user.uid,
        authorName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
        content: chatText.trim(),
        createdAt: Date.now()
      })
      setChatText('')
    } catch (err) {
      console.warn('Erreur envoi chat live:', err)
    } finally {
      setSendingChat(false)
    }
  }

  async function joinChannel(asHost = false) {
    if (!window.AgoraRTC) {
      setError('SDK Agora en cours de chargement... Réessaie dans 2 secondes.')
      return
    }
    setError('')
    setEndedMessage('')
    isLeavingRef.current = false

    try {
      const res = await fetch(`/api/agora-token?role=${asHost ? 'host' : 'audience'}`)
      const data = await res.json()
      if (data.error) throw new Error(data.error)

      const client = window.AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' })
      clientRef.current = client

      client.on('user-published', async (remoteUser, mediaType) => {
        if (asHost) return
        const currentHostUid = liveData?.hostAgoraUid
        if (currentHostUid && remoteUser.uid !== currentHostUid) return

        await client.subscribe(remoteUser, mediaType)
        if (mediaType === 'audio' && remoteUser.audioTrack) {
          remoteUser.audioTrack.play()
        }
      })

      let joinUid = data.uid
      if (!joinUid || joinUid === 0) {
        joinUid = Math.floor(Math.random() * 900000) + 100000
      }

      await client.join(data.appId, data.channel, data.token, joinUid)
      const myAgoraUid = client.uid || joinUid

      if (asHost) {
        const localAudioTrack = await window.AgoraRTC.createMicrophoneAudioTrack({
          AEC: true,
          ANS: true,
          AGC: true
        })
        localAudioTrackRef.current = localAudioTrack
        await client.publish([localAudioTrack])
        disableLocalPlayback()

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
      setError('Impossible de rejoindre : ' + err.message)
    }
  }

  async function leaveChannel(updateFirebase = true) {
    if (isLeavingRef.current && updateFirebase) return
    if (updateFirebase) isLeavingRef.current = true

    if (hostGuardRef.current) {
      clearInterval(hostGuardRef.current)
      hostGuardRef.current = null
    }

    try {
      if (localAudioTrackRef.current) {
        localAudioTrackRef.current.stop()
        localAudioTrackRef.current.close()
        localAudioTrackRef.current = null
      }
    } catch (e) {
      console.warn('Erreur arrêt micro:', e)
    }

    try {
      if (clientRef.current) {
        await clientRef.current.leave()
      }
    } catch (e) {
      console.warn('Erreur leave Agora:', e)
    } finally {
      clientRef.current = null
    }

    try {
      if (updateFirebase && !isHost && user?.uid) {
        await remove(ref(db, `live/auditeurs/${user.uid}`))
      }
    } catch (e) {
      console.warn('Erreur remove auditeur:', e)
    }

    if (updateFirebase && isHost) {
      await clearFirebaseLive()
    }

    setJoined(false)
    setIsMuted(false)
    setIsHost(false)

    setTimeout(() => {
      isLeavingRef.current = false
    }, 500)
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

      {isLive && (
        <div
          style={{
            background: 'linear-gradient(120deg, var(--color-crimson), var(--color-crimson-dark))',
            color: 'white',
            padding: '12px 18px',
            borderRadius: 14,
            marginBottom: 18,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            fontWeight: 800,
            fontSize: 15,
            boxShadow: '0 6px 18px rgba(179,18,58,0.35)'
          }}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              background: '#fff',
              display: 'inline-block',
              boxShadow: '0 0 8px rgba(255,255,255,0.9)'
            }}
          />
          EN DIRECT — {liveData?.hostName}
        </div>
      )}

      {!isLive && endedMessage && (
        <div
          style={{
            background: '#f5f5f5',
            color: 'var(--color-text-muted)',
            padding: '10px 16px',
            borderRadius: 10,
            marginBottom: 14,
            fontWeight: 600,
            fontSize: 13
          }}
        >
          ⏹️ {endedMessage}
        </div>
      )}

      {error && <p className="error">{error}</p>}

      {amITheHostButNotConnected && (
        <div style={{ background: '#fff3cd', padding: 16, borderRadius: 8, marginBottom: 20 }}>
          <p style={{ color: 'var(--color-crimson-dark)', fontWeight: 'bold' }}>
            ⚠️ Ancien direct resté ouvert.
          </p>
          <button
            onClick={async () => {
              await clearFirebaseLive()
              setIsHost(false)
            }}
            style={{
              background: 'var(--color-crimson)',
              color: 'white',
              padding: '8px 16px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700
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
                background: 'linear-gradient(120deg, var(--color-crimson), var(--color-crimson-dark))',
                color: 'white',
                padding: '12px 22px',
                borderRadius: 10,
                border: 'none',
                marginTop: 12,
                cursor: 'pointer',
                fontWeight: 800,
                fontSize: 15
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
              background: 'linear-gradient(120deg, var(--color-teal-dark), var(--color-teal))',
              color: 'white',
              padding: '12px 22px',
              borderRadius: 10,
              border: 'none',
              marginTop: 12,
              cursor: 'pointer',
              fontWeight: 800
            }}
          >
            🎧 Écouter le direct
          </button>
        </div>
      )}

      {joined && (
        <div>
          <p
            style={{
              color: isHost ? 'var(--color-crimson)' : 'var(--color-green)',
              fontWeight: 800,
              marginBottom: 20,
              fontSize: 16
            }}
          >
            {isHost ? '🔴 Vous êtes en direct' : '🎧 Vous écoutez le direct'}
          </p>

          {isHost && (
            <p className="muted-small" style={{ marginBottom: 16 }}>
              💡 Pour éviter tout écho, utilisez de préférence des écouteurs.
            </p>
          )}

          <div style={{ marginBottom: 20 }}>
            {isHost && (
              <button
                onClick={toggleMute}
                style={{
                  marginRight: 10,
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: 'none',
                  cursor: 'pointer',
                  background: isMuted ? 'var(--color-crimson)' : 'var(--color-green)',
                  color: 'white',
                  fontWeight: 800
                }}
              >
                {isMuted ? '🎙️ Activer le micro' : '🔇 Couper le micro'}
              </button>
            )}
            <button
              onClick={() => leaveChannel(true)}
              style={{
                background: 'var(--color-crimson-dark)',
                color: 'white',
                border: 'none',
                padding: '10px 18px',
                borderRadius: 10,
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              {isHost ? '⏹️ Arrêter le direct' : '⏹️ Quitter'}
            </button>
          </div>

          {(isHost || isAdmin) && (
            <div
              style={{
                background: '#faf7ee',
                padding: 16,
                borderRadius: 12,
                maxWidth: 300,
                margin: '0 auto 20px',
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

      {/* ✅ CHAT EN DIRECT — visible tant que le direct est actif */}
      {isLive && (
        <div
          style={{
            marginTop: 8,
            background: '#fff',
            borderRadius: 14,
            boxShadow: '0 4px 14px rgba(0,0,0,0.1)',
            border: '1px solid #eee7d5',
            display: 'flex',
            flexDirection: 'column',
            maxHeight: 420,
            textAlign: 'left',
            overflow: 'hidden'
          }}
        >
          <div
            style={{
              padding: '10px 14px',
              borderBottom: '1px solid #eee7d5',
              fontWeight: 800,
              color: 'var(--color-teal-dark)',
              fontSize: 14,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center'
            }}
          >
            <span>💬 Discussion en direct</span>
            <span style={{ fontSize: 12, color: 'var(--color-text-muted)', fontWeight: 600 }}>
              {chatMessages.length} message{chatMessages.length > 1 ? 's' : ''}
            </span>
          </div>

          <div
            ref={chatScrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: '10px',
              background: '#efeae2',
              minHeight: 140,
              maxHeight: 300
            }}
          >
            {chatMessages.length === 0 && (
              <p className="muted-small" style={{ textAlign: 'center', padding: 12 }}>
                Aucun message pour le moment. Sois le premier à écrire !
              </p>
            )}
            {chatMessages.map((m) => {
              const isMine = m.authorUid === user?.uid
              return (
                <div key={m.id} className={`chat-row ${isMine ? 'mine' : 'other'}`}>
                  <div className="chat-content-wrapper">
                    {!isMine && <div className="chat-author-name">{m.authorName}</div>}
                    <div className="chat-bubble" style={{ fontSize: 14, padding: '8px 12px' }}>
                      {m.content}
                      <div className="chat-time">
                        {new Date(m.createdAt).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          <form
            onSubmit={sendChat}
            style={{
              display: 'flex',
              gap: 6,
              padding: '8px 10px',
              borderTop: '1px solid #eee7d5',
              background: '#fff',
              alignItems: 'center'
            }}
          >
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Écris ton message..."
              disabled={sendingChat}
              maxLength={500}
              style={{
                flex: 1,
                padding: '9px 14px',
                borderRadius: 20,
                border: '1px solid #ccc',
                fontSize: 14,
                outline: 'none'
              }}
            />
            <button
              type="submit"
              disabled={sendingChat || !chatText.trim()}
              style={{
                background: 'var(--color-crimson)',
                color: 'white',
                border: 'none',
                width: 40,
                height: 40,
                borderRadius: '50%',
                cursor: sendingChat || !chatText.trim() ? 'not-allowed' : 'pointer',
                opacity: sendingChat || !chatText.trim() ? 0.5 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 16
              }}
            >
              {sendingChat ? '⏳' : '➤'}
            </button>
          </form>
        </div>
      )}
    </div>
  )
}