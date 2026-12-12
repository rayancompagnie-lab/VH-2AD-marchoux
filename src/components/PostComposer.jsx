import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { computeExpiresAt } from '../utils/ttl'
import { sendMessage } from '../utils/messagesSync'
import { fileToResizedBase64, isImageTooLarge } from '../utils/images'

export default function PostComposer({ basePath, defaultDurationHours = 24 }) {
  const { user, profile } = useAuth()
  const [text, setText] = useState('')
  const [images, setImages] = useState([])
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  async function handleImagesChange(e) {
    const files = Array.from(e.target.files).slice(0, 1)
    try {
      const base64s = await Promise.all(files.map((f) => fileToResizedBase64(f, 600, 0.5)))
      for (const b64 of base64s) {
        if (isImageTooLarge(b64, 100)) {
          setError("Image trop lourde (max 100 Ko).")
          return
        }
      }
      setImages(base64s)
    } catch (err) {
      setError("Erreur avec l'image.")
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!text && images.length === 0) return setError('Ajoute un texte ou une image.')

    setSending(true)
    try {
      await sendMessage(basePath, {
        authorUid: user.uid,
        authorName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
        authorAvatarId: profile?.avatarId || '',
        type: images.length > 0 ? 'image' : 'texte',
        content: text,
        images: images.length > 0 ? images : null,
        createdAt: Date.now(),
        expiresAt: computeExpiresAt({ durationHours: defaultDurationHours }),
        reactions: {},
        readBy: { [user.uid]: true }
      })
      setText('')
      setImages([])
    } catch (err) {
      setError("Échec de l'envoi (fichier trop lourd ?).")
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ position: 'sticky', bottom: 0, padding: '10px', background: '#f6f6f6', borderTop: '1px solid #ddd', zIndex: 10 }}>
      {error && <p className="error" style={{ margin: '0 0 8px 0' }}>{error}</p>}
      
      {images.length > 0 && (
        <div style={{ position: 'relative', display: 'inline-block', marginBottom: 8 }}>
          <img src={images[0]} alt="Aperçu" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8 }} />
          <button type="button" onClick={() => setImages([])} style={{ position: 'absolute', top: -4, right: -4, background: '#ff3b30', color: 'white', border: 'none', borderRadius: '50%', width: 20, height: 20, fontSize: 10, cursor: 'pointer' }}>✕</button>
        </div>
      )}

      <div className="chat-input-bar">
        <label style={{ cursor: 'pointer', fontSize: 20, color: '#007aff', padding: '0 8px' }}>
          📷
          <input type="file" accept="image/*" onChange={handleImagesChange} style={{ display: 'none' }} />
        </label>
        <input 
          placeholder="Message..." 
          value={text} 
          onChange={(e) => setText(e.target.value)} 
          style={{ flex: 1, padding: '10px 16px', borderRadius: '20px', border: '1px solid #ccc', fontSize: 15, outline: 'none' }}
        />
        <button type="submit" disabled={sending} style={{ background: '#007aff', color: 'white', border: 'none', width: 40, height: 40, borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
          {sending ? '...' : '➤'}
        </button>
      </div>
    </form>
  )
}