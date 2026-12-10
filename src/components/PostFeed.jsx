import { useEffect, useState, useRef } from 'react'
import { ref, remove, set, update } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { cleanupExpiredPosts, isExpired } from '../utils/ttl'
import { getCachedMessages } from '../utils/messagesCache'
import { listenMessages } from '../utils/messagesSync'
import Avatar from './Avatar'

export default function PostFeed({ basePath, canDelete, isBadgeGroup }) {
  const { user, profile, isAdmin, canManage } = useAuth()
  const [posts, setPosts] = useState([])
  const [allUsers, setAllUsers] = useState({})
  const [selectedReaders, setSelectedReaders] = useState(null)
  
  // Ref pour scroller en bas automatiquement
  const scrollRef = useRef(null)

  const canModerate = isAdmin || canDelete === true || (basePath === 'posts/culte' && canManage('actualites')) || (basePath === 'posts/travail' && canManage('infosTravail'))

  // Écouter les utilisateurs pour afficher les avatars de "vu par"
  useEffect(() => {
    const unsub = onValue(ref(db, 'users'), (snap) => {
      setAllUsers(snap.val() || {})
    })
    return unsub
  }, [])

  useEffect(() => {
    getCachedMessages(basePath).then((cached) => {
      if (Object.keys(cached).length > 0) {
        setPosts(Object.entries(cached).filter(([, p]) => !isExpired(p)).map(([id, p]) => ({ id, ...p })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)))
      }
    })

    const unsubscribe = listenMessages(basePath, async (data) => {
      await cleanupExpiredPosts(basePath, data)
      const list = Object.entries(data).filter(([, p]) => !isExpired(p)).map(([id, p]) => ({ id, ...p })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      setPosts(list)

      // Marquer automatiquement les messages des autres comme lus
      if (user?.uid && isBadgeGroup) {
        list.forEach(post => {
          if (post.authorUid !== user.uid && !post.readBy?.[user.uid]) {
            update(ref(db, `${basePath}/${post.id}/readBy`), { [user.uid]: true })
          }
        })
      }
    })
    return unsubscribe
  }, [basePath, user?.uid, isBadgeGroup])

  // Auto-scroll en bas quand un message arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [posts])

  async function handleDelete(post) {
    if (!window.confirm('Supprimer définitivement ce message ?')) return
    try {
      await remove(ref(db, `${basePath}/${post.id}`))
    } catch (err) {
      alert("Erreur : " + err.message)
    }
  }

  return (
    <div style={{ position: 'relative' }}>
      <div className="chat-container" ref={scrollRef} style={{ maxHeight: '60vh', overflowY: 'auto' }}>
        {posts.map((post) => {
          const isMine = post.authorUid === user?.uid
          const canDeleteThisPost = isMine || canModerate
          
          // Logique "VU PAR"
          const readers = post.readBy ? Object.keys(post.readBy) : []
          // On affiche max 3 avatars, puis +X
          const visibleReaders = readers.slice(0, 3)
          const remainingReaders = readers.length - 3

          return (
            <div key={post.id} className={`chat-row ${isMine ? 'mine' : 'other'}`}>
              
              {/* Nom de l'auteur (si ce n'est pas moi) */}
              {!isMine && <div className="chat-author-name">{post.authorName}</div>}

              <div>
                <div className="chat-bubble">
                  {post.content && <div style={{ whiteSpace: 'pre-wrap' }}>{post.content}</div>}
                  
                  {post.images && post.images.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 8 }}>
                      {post.images.map((img, i) => (
                        <img key={i} src={img} alt="Image" style={{ maxWidth: '100%', maxHeight: 200, borderRadius: 10 }} />
                      ))}
                    </div>
                  )}

                  <div className="chat-time">
                    {new Date(post.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>

                {/* BOUTONS D'ACTION (Supprimer) */}
                {canDeleteThisPost && (
                  <button onClick={() => handleDelete(post)} style={{ background: 'none', border: 'none', color: '#ff3b30', fontSize: 11, cursor: 'pointer', marginTop: 4, display: 'block', textAlign: isMine ? 'right' : 'left', width: '100%' }}>
                    Supprimer
                  </button>
                )}

                {/* ✨ AVATARS "VU PAR" (uniquement sur mes messages) */}
                {isMine && readers.length > 0 && (
                  <div className="read-by-container">
                    <div className="read-by-avatars">
                      {visibleReaders.map(uid => {
                        const reader = allUsers[uid]
                        if (!reader) return null
                        return (
                          <div key={uid} className="read-by-avatar" style={{ background: 'var(--color-teal)' }}>
                             <Avatar avatarId={reader.avatarId} size={16} name={reader.prenom} />
                          </div>
                        )
                      })}
                    </div>
                    {remainingReaders > 0 && <span style={{ fontSize: 10, color: '#8e8e93' }}>+{remainingReaders}</span>}
                    
                    {/* Clic pour voir la liste des noms */}
                    <button onClick={() => setSelectedReaders({ names: readers.map(uid => allUsers[uid]?.prenom || 'Inconnu') })} style={{ background: 'none', border: 'none', color: '#007aff', fontSize: 10, cursor: 'pointer' }}>
                      Vu
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* MODAL POUR VOIR QUI A VU */}
      {selectedReaders && (
        <div className="modal-backdrop" onClick={() => setSelectedReaders(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 300 }}>
            <button className="modal-close" onClick={() => setSelectedReaders(null)}>✕</button>
            <h3 style={{ textAlign: 'center', fontSize: 16 }}>Vu par</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0' }}>
              {selectedReaders.names.map((name, i) => (
                <li key={i} style={{ padding: '8px 0', borderBottom: '1px solid #eee', fontSize: 14 }}>{name}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}