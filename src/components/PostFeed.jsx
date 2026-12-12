import { useEffect, useState, useRef } from 'react'
import { ref, remove, set, update, onValue } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { cleanupExpiredPosts, isExpired } from '../utils/ttl'
import { getCachedMessages } from '../utils/messagesCache'
import { listenMessages } from '../utils/messagesSync'
import Avatar from './Avatar'

export default function PostFeed({ basePath, canDelete, isBadgeGroup }) {
  const { user, isAdmin, canManage } = useAuth()
  const [posts, setPosts] = useState([])
  const [allUsers, setAllUsers] = useState({})
  
  // États pour le menu contextuel
  const [menuPost, setMenuPost] = useState(null)
  const [infoPost, setInfoPost] = useState(null)
  const [editMode, setEditMode] = useState(false)
  const [editText, setEditText] = useState('')
  
  const scrollRef = useRef(null)
  const longPressTimer = useRef(null)

  const canModerate = isAdmin || canDelete === true || (basePath === 'posts/culte' && canManage('actualites')) || (basePath === 'posts/travail' && canManage('infosTravail'))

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

  useEffect(() => {
    if (scrollRef.current && !editMode) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [posts, editMode])

  // ─── GESTION DE L'APPUI LONG (Mobile) et CLIC DROIT (PC) ───
  const startPress = (post) => {
    longPressTimer.current = setTimeout(() => {
      setMenuPost(post)
    }, 500)
  }

  const endPress = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current)
    }
  }

  const handleContextMenu = (e, post) => {
    e.preventDefault()
    setMenuPost(post)
  }

  // ─── ACTIONS DU MENU ───
  const handleDelete = async (post) => {
    if (!window.confirm('Supprimer définitivement ce message ?')) return
    try {
      await remove(ref(db, `${basePath}/${post.id}`))
      setMenuPost(null)
    } catch (err) {
      alert("Erreur : " + err.message)
    }
  }

  const handleEditStart = (post) => {
    setEditText(post.content)
    setEditMode(true)
  }

  const handleEditSave = async () => {
    if (!editText.trim()) return
    try {
      await update(ref(db, `${basePath}/${menuPost.id}`), { content: editText })
      setEditMode(false)
      setMenuPost(null)
    } catch (err) {
      alert("Erreur : " + err.message)
    }
  }

  const handleShowInfo = (post) => {
    setInfoPost(post)
    setMenuPost(null)
  }

  // ─── CONDITIONS D'AFFICHAGE DU MENU ───
  const canEditPost = (post) => {
    if (post.authorUid !== user?.uid) return false
    return Date.now() - post.createdAt < 15 * 60 * 1000 // 15 minutes max
  }

  const canDeletePost = (post) => {
    return post.authorUid === user?.uid || canModerate
  }

  return (
    <div className="chat-wrapper">
      <div className="chat-messages" ref={scrollRef}>
        {posts.map((post) => {
          const isMine = post.authorUid === user?.uid
          
          const readers = post.readBy ? Object.keys(post.readBy) : []
          const visibleReaders = readers.slice(0, 3)
          const remainingReaders = readers.length - 3

          return (
            <div 
              key={post.id} 
              className={`chat-row ${isMine ? 'mine' : 'other'}`}
              onTouchStart={() => startPress(post)}
              onTouchEnd={endPress}
              onTouchMove={endPress}
              onContextMenu={(e) => handleContextMenu(e, post)}
            >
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
                    {isMine && <span style={{ marginLeft: 4 }}>✓✓</span>}
                  </div>
                </div>

                {/* Affichage des avatars "vu par" (uniquement sur mes messages) */}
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
                    {remainingReaders > 0 && <span style={{ fontSize: 10, color: '#667781' }}>+{remainingReaders}</span>}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* ─── MENU CONTEXTUEL (Appui long) ─── */}
      {menuPost && (
        <div className="context-menu-overlay" onClick={() => setMenuPost(null)}>
          <div className="context-menu" onClick={(e) => e.stopPropagation()}>
            {canEditPost(menuPost) && (
              <button onClick={() => handleEditStart(menuPost)}>✏️ Modifier (max 15 min)</button>
            )}
            {canDeletePost(menuPost) && (
              <button className="danger" onClick={() => handleDelete(menuPost)}>🗑️ Supprimer</button>
            )}
            <button onClick={() => handleShowInfo(menuPost)}>ℹ️ Info</button>
            <button onClick={() => setMenuPost(null)} style={{ color: '#999' }}>Annuler</button>
          </div>
        </div>
      )}

      {/* ─── POPUP INFO (Qui a vu ?) ─── */}
      {infoPost && (
        <div className="modal-backdrop" onClick={() => setInfoPost(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 300 }}>
            <button className="modal-close" onClick={() => setInfoPost(null)}>✕</button>
            <h3 style={{ textAlign: 'center', fontSize: 16 }}>Vu par</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0' }}>
              {(infoPost.readBy ? Object.keys(infoPost.readBy) : []).length === 0 && (
                <li style={{ textAlign: 'center', color: '#999', fontSize: 14 }}>Personne n'a encore vu ce message.</li>
              )}
              {(infoPost.readBy ? Object.keys(infoPost.readBy) : []).map(uid => {
                const reader = allUsers[uid]
                if (!reader) return null
                return (
                  <li key={uid} style={{ padding: '8px 0', borderBottom: '1px solid #eee', fontSize: 14, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Avatar avatarId={reader.avatarId} size={24} name={reader.prenom} />
                    {reader.prenom} {reader.nom}
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      )}

      {/* ─── POPUP MODIFICATION ─── */}
      {editMode && (
        <div className="modal-backdrop" onClick={() => setEditMode(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setEditMode(false)}>✕</button>
            <h3 style={{ fontSize: 16 }}>Modifier le message</h3>
            <textarea 
              value={editText} 
              onChange={(e) => setEditText(e.target.value)}
              style={{ width: '100%', minHeight: 80, padding: 10, marginTop: 10, borderRadius: 8, border: '1px solid #ddd' }}
            />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button onClick={() => setEditMode(false)} style={{ flex: 1, padding: 10, background: '#eee', border: 'none', borderRadius: 8 }}>Annuler</button>
              <button onClick={handleEditSave} style={{ flex: 1, padding: 10, background: '#00a884', color: 'white', border: 'none', borderRadius: 8, fontWeight: 'bold' }}>Enregistrer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}