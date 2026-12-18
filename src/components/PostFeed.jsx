import { useEffect, useState, useRef } from 'react'
import { ref, remove, set, update, onValue } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { cleanupExpiredPosts, isExpired } from '../utils/ttl'
import { getCachedMessages } from '../utils/messagesCache'
import { listenMessages } from '../utils/messagesSync'
import { getRoomGradient, getRoomTextColor } from '../utils/colors'
import Avatar from './Avatar'

export default function PostFeed({ basePath, canDelete, isBadgeGroup, roomColors }) {
  const { user, isAdmin, canManage } = useAuth()
  const [posts, setPosts] = useState([])
  const [allUsers, setAllUsers] = useState({})

  const [menuPost, setMenuPost] = useState(null)
  const [infoPost, setInfoPost] = useState(null)
  const [editMode, setEditMode] = useState(false)
  const [editText, setEditText] = useState('')

  const [photoActive, setPhotoActive] = useState(null)
  const [touchStart, setTouchStart] = useState(null)
  const [touchEnd, setTouchEnd] = useState(null)
  const minSwipeDistance = 50

  const scrollRef = useRef(null)
  const longPressTimer = useRef(null)

  const canModerate =
    isAdmin ||
    canDelete === true ||
    (basePath === 'posts/culte' && canManage('actualites')) ||
    (basePath === 'posts/travail' && canManage('infosTravail'))

  useEffect(() => {
    const unsub = onValue(ref(db, 'users'), (snap) => setAllUsers(snap.val() || {}))
    return unsub
  }, [])

  useEffect(() => {
    getCachedMessages(basePath).then((cached) => {
      if (Object.keys(cached).length > 0) {
        setPosts(
          Object.entries(cached)
            .filter(([, p]) => !isExpired(p))
            .map(([id, p]) => ({ id, ...p }))
            .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
        )
      }
    })

    const unsubscribe = listenMessages(basePath, async (data) => {
      await cleanupExpiredPosts(basePath, data)
      const list = Object.entries(data)
        .filter(([, p]) => !isExpired(p))
        .map(([id, p]) => ({ id, ...p }))
        .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      setPosts(list)

      if (user?.uid) {
        list.forEach((post) => {
          if (post.authorUid !== user.uid && !post.readBy?.[user.uid]) {
            update(ref(db, `${basePath}/${post.id}/readBy`), { [user.uid]: true })
          }
        })
      }
    })
    return unsubscribe
  }, [basePath, user?.uid])

  useEffect(() => {
    if (scrollRef.current && !editMode) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [posts, editMode])

  const startPress = (post) => {
    longPressTimer.current = setTimeout(() => setMenuPost(post), 500)
  }
  const endPress = () => {
    if (longPressTimer.current) clearTimeout(longPressTimer.current)
  }
  const handleContextMenu = (e, post) => {
    e.preventDefault()
    setMenuPost(post)
  }

  const handleDelete = async (post) => {
    if (!window.confirm('Supprimer définitivement ce message ?')) return
    try {
      await remove(ref(db, `${basePath}/${post.id}`))
      setMenuPost(null)
    } catch (err) {
      alert('Erreur : ' + err.message)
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
      alert('Erreur : ' + err.message)
    }
  }

  const handleShowInfo = (post) => {
    setInfoPost(post)
    setMenuPost(null)
  }

  const canEditPost = (post) =>
    post.authorUid === user?.uid && Date.now() - post.createdAt < 15 * 60 * 1000
  const canDeletePost = (post) => post.authorUid === user?.uid || canModerate

  const onTouchStart = (e) => {
    setTouchEnd(null)
    setTouchStart(e.targetTouches[0].clientX)
  }
  const onTouchMove = (e) => setTouchEnd(e.targetTouches[0].clientX)
  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return
    const distance = touchStart - touchEnd
    const isLeftSwipe = distance > minSwipeDistance
    const isRightSwipe = distance < -minSwipeDistance
    if (isLeftSwipe && photoActive && photoActive.index < photoActive.images.length - 1) {
      setPhotoActive({ ...photoActive, index: photoActive.index + 1 })
    }
    if (isRightSwipe && photoActive && photoActive.index > 0) {
      setPhotoActive({ ...photoActive, index: photoActive.index - 1 })
    }
  }

  const myBubbleBg = getRoomGradient(roomColors, 'var(--color-teal-dark)')
  const myBubbleText = getRoomTextColor(roomColors)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1, overflow: 'hidden' }}>
      <div
        ref={scrollRef}
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 10px',
          background: '#efeae2',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px'
        }}
      >
        {posts.map((post) => {
          const isMine = post.authorUid === user?.uid
          const allReaderUids = post.readBy ? Object.keys(post.readBy) : []
          const readers = allReaderUids.filter((uid) => uid !== post.authorUid)
          const visibleReaders = readers.slice(0, 3)
          const remainingReaders = readers.length - 3
          const images = post.images || []

          return (
            <div
              key={post.id}
              className={`chat-row ${isMine ? 'mine' : 'other'}`}
              onTouchStart={() => startPress(post)}
              onTouchEnd={endPress}
              onTouchMove={endPress}
              onContextMenu={(e) => handleContextMenu(e, post)}
            >
              <div className="chat-content-wrapper">
                {!isMine && <div className="chat-author-name">{post.authorName}</div>}

                <div
                  className="chat-bubble"
                  style={
                    isMine
                      ? {
                          background: myBubbleBg,
                          color: myBubbleText,
                          textShadow:
                            myBubbleText === '#ffffff'
                              ? '0 1px 2px rgba(0,0,0,0.25)'
                              : 'none'
                        }
                      : undefined
                  }
                >
                  {post.content && (
                    <div style={{ whiteSpace: 'pre-wrap' }}>{post.content}</div>
                  )}

                  {images.length > 0 && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: images.length === 1 ? '1fr' : '1fr 1fr',
                        gap: 4,
                        marginTop: 8,
                        borderRadius: 8,
                        overflow: 'hidden'
                      }}
                    >
                      {images.slice(0, 4).map((img, i) => {
                        const isLast = i === 3 && images.length > 4
                        return (
                          <div
                            key={i}
                            style={{
                              position: 'relative',
                              cursor: 'pointer',
                              height: images.length === 1 ? 'auto' : 100
                            }}
                            onClick={() => setPhotoActive({ images, index: i })}
                          >
                            <img
                              src={img}
                              alt="Image"
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                                borderRadius: 4
                              }}
                            />
                            {isLast && (
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  background: 'rgba(0,0,0,0.5)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: 'white',
                                  fontSize: 24,
                                  fontWeight: 'bold'
                                }}
                              >
                                +{images.length - 3}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}

                  <div className="chat-time">
                    {new Date(post.createdAt).toLocaleTimeString('fr-FR', {
                      hour: '2-digit',
                      minute: '2-digit'
                    })}
                    {isMine && <span style={{ marginLeft: 4 }}>✓✓</span>}
                  </div>
                </div>

                {isMine && readers.length > 0 && (
                  <div className="read-by-container">
                    <div className="read-by-avatars">
                      {visibleReaders.map((uid) => {
                        const reader = allUsers[uid]
                        if (!reader) return null
                        return (
                          <div
                            key={uid}
                            className="read-by-avatar"
                            style={{ background: 'var(--color-teal)' }}
                          >
                            <Avatar avatarId={reader.avatarId} size={16} name={reader.prenom} />
                          </div>
                        )
                      })}
                    </div>
                    {remainingReaders > 0 && (
                      <span style={{ fontSize: 10, color: '#667781' }}>
                        +{remainingReaders}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Visionneuse photo */}
      {photoActive && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'black',
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column'
          }}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
        >
          <div
            style={{
              padding: 16,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              color: 'white'
            }}
          >
            <span style={{ fontSize: 14, fontWeight: 'bold' }}>
              {photoActive.index + 1} / {photoActive.images.length}
            </span>
            <button
              onClick={() => setPhotoActive(null)}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: 'white',
                width: 40,
                height: 40,
                borderRadius: '50%',
                fontSize: 20,
                cursor: 'pointer'
              }}
            >
              ✕
            </button>
          </div>

          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 10
            }}
          >
            <img
              src={photoActive.images[photoActive.index]}
              alt="Zoom"
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          </div>

          <div style={{ textAlign: 'center', color: '#aaa', padding: 16, fontSize: 12 }}>
            Glissez à gauche ou à droite pour changer de photo
          </div>
        </div>
      )}

      {/* Menu contextuel */}
      {menuPost && (
        <div className="context-menu-overlay" onClick={() => setMenuPost(null)}>
          <div className="context-menu" onClick={(e) => e.stopPropagation()}>
            {canEditPost(menuPost) && (
              <button onClick={() => handleEditStart(menuPost)}>✏️ Modifier</button>
            )}
            {canDeletePost(menuPost) && (
              <button className="danger" onClick={() => handleDelete(menuPost)}>
                🗑️ Supprimer
              </button>
            )}
            {menuPost.authorUid === user?.uid && (
              <button onClick={() => handleShowInfo(menuPost)}>ℹ️ Info</button>
            )}
            <button onClick={() => setMenuPost(null)} style={{ color: '#999' }}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* Popup Vu par */}
      {infoPost && (
        <div className="modal-backdrop" onClick={() => setInfoPost(null)}>
          <div
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 300 }}
          >
            <button className="modal-close" onClick={() => setInfoPost(null)}>
              ✕
            </button>
            <h3 style={{ textAlign: 'center', fontSize: 16 }}>Vu par</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: '16px 0' }}>
              {(() => {
                const livePost = posts.find((p) => p.id === infoPost.id) || infoPost
                const allUids = livePost.readBy ? Object.keys(livePost.readBy) : []
                const otherUids = allUids.filter((uid) => uid !== infoPost.authorUid)

                if (otherUids.length === 0) {
                  return (
                    <li style={{ textAlign: 'center', color: '#999', fontSize: 14 }}>
                      Personne n'a encore vu ce message.
                    </li>
                  )
                }

                return otherUids.map((uid) => {
                  const reader = allUsers[uid]
                  if (!reader) return null
                  return (
                    <li
                      key={uid}
                      style={{
                        padding: '8px 0',
                        borderBottom: '1px solid #eee',
                        fontSize: 14,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10
                      }}
                    >
                      <Avatar avatarId={reader.avatarId} size={24} name={reader.prenom} />
                      {reader.prenom} {reader.nom}
                    </li>
                  )
                })
              })()}
            </ul>
          </div>
        </div>
      )}

      {/* Popup Modifier */}
      {editMode && (
        <div className="modal-backdrop" onClick={() => setEditMode(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setEditMode(false)}>
              ✕
            </button>
            <h3 style={{ fontSize: 16 }}>Modifier le message</h3>
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              style={{
                width: '100%',
                minHeight: 80,
                padding: 10,
                marginTop: 10,
                borderRadius: 8,
                border: '1px solid #ddd'
              }}
            />
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                onClick={() => setEditMode(false)}
                style={{ flex: 1, padding: 10, background: '#eee', border: 'none', borderRadius: 8 }}
              >
                Annuler
              </button>
              <button
                onClick={handleEditSave}
                style={{
                  flex: 1,
                  padding: 10,
                  background: '#00a884',
                  color: 'white',
                  border: 'none',
                  borderRadius: 8,
                  fontWeight: 'bold'
                }}
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}