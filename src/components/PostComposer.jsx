import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { computeExpiresAt } from '../utils/ttl'
import { sendMessage } from '../utils/messagesSync'
import { fileToResizedBase64, isImageTooLarge } from '../utils/images'

const MAX_PHOTOS = 20

export default function PostComposer({ basePath, defaultDurationHours = 24 }) {
  const { user, profile } = useAuth()
  const [text, setText] = useState('')
  const [images, setImages] = useState([]) // Tableau pour les 20 photos
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  // Gérer la sélection de plusieurs photos (max 20)
  async function handleImagesChange(e) {
    const files = Array.from(e.target.files)
    if (!files.length) return

    setError('')
    
    // On vérifie combien il reste de place
    const slotsRestants = MAX_PHOTOS - images.length
    if (slotsRestants <= 0) {
      setError(`Tu as déjà sélectionné ${MAX_PHOTOS} photos maximum.`)
      return
    }

    // On ne garde que les photos qui rentrent dans la limite
    const filesToProcess = files.slice(0, slotsRestants)

    try {
      // On compresse toutes les images
      const base64s = await Promise.all(
        filesToProcess.map((f) => fileToResizedBase64(f, 600, 0.6))
      )
      
      // Vérifier que chaque image n'est pas trop lourde
      for (const b64 of base64s) {
        if (isImageTooLarge(b64, 150)) { // Max 150 Ko par image
          setError("Une ou plusieurs images sont trop lourdes (max 150 Ko). Choisis des images plus simples.")
          return
        }
      }
      
      setImages((prev) => [...prev, ...base64s].slice(0, MAX_PHOTOS))
      e.target.value = '' // Réinitialiser l'input file pour pouvoir re-sélectionner
    } catch (err) {
      setError("Erreur lors du traitement des images.")
    }
  }

  // Retirer une image de la sélection
  function removeImage(index) {
    setImages((prev) => prev.filter((_, i) => i !== index))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!text.trim() && images.length === 0) return
    if (sending) return 

    setError('')
    setSending(true)

    const currentText = text
    const currentImages = images

    // Vider le champ immédiatement
    setText('')
    setImages([])

    try {
      await sendMessage(basePath, {
        authorUid: user.uid,
        authorName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
        authorAvatarId: profile?.avatarId || '',
        type: currentImages.length > 0 ? 'image' : 'texte',
        content: currentText,
        images: currentImages.length > 0 ? currentImages : null,
        createdAt: Date.now(),
        expiresAt: computeExpiresAt({ durationHours: defaultDurationHours }),
        reactions: {},
        readBy: { [user.uid]: true }
      })
    } catch (err) {
      setText(currentText)
      setImages(currentImages)
      setError("Échec de l'envoi. Le message était peut-être trop lourd pour la connexion.")
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ 
      padding: '10px', 
      background: 'var(--color-bg)', 
      borderTop: '1px solid #ddd', 
      zIndex: 10,
      display: 'flex',
      flexDirection: 'column',
      gap: '8px'
    }}>
      {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
      
      {/* Aperçu des images sélectionnées (défilement horizontal) */}
      {images.length > 0 && (
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8, paddingTop: 4 }}>
          {images.map((img, i) => (
            <div key={i} style={{ position: 'relative', flexShrink: 0 }}>
              <img src={img} alt="Aperçu" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd' }} />
              <button 
                type="button" 
                onClick={() => removeImage(i)} 
                style={{ position: 'absolute', top: -6, right: -6, background: 'var(--color-crimson)', color: 'white', border: '2px solid white', borderRadius: '50%', width: 22, height: 22, fontSize: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="chat-input-bar">
        {/* Bouton Appareil Photo (Icone) */}
        <label style={{ cursor: 'pointer', fontSize: 22, color: 'var(--color-teal)', padding: '0 8px', display: 'flex', alignItems: 'center' }}>
          📷
          <input 
            type="file" 
            accept="image/*" 
            multiple 
            onChange={handleImagesChange} 
            style={{ display: 'none' }} 
          />
        </label>

        {/* Champ de texte */}
        <input 
          placeholder={images.length > 0 ? `Envoi de ${images.length} photo(s)...` : "Message..."} 
          value={text} 
          onChange={(e) => setText(e.target.value)} 
          disabled={sending}
          style={{ flex: 1, padding: '10px 16px', borderRadius: 20, border: '1px solid #ccc', fontSize: 15, outline: 'none' }}
        />

        {/* Bouton Envoyer */}
        <button 
          type="submit" 
          disabled={sending || (!text.trim() && images.length === 0)}
          style={{
            background: (sending || (!text.trim() && images.length === 0)) ? '#ccc' : 'var(--color-teal-dark)',
            color: 'white',
            border: 'none',
            width: 40,
            height: 40,
            borderRadius: '50%',
            cursor: (sending || (!text.trim() && images.length === 0)) ? 'not-allowed' : 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 18,
            transition: 'background 0.2s'
          }}
        >
          {sending ? '⏳' : '➤'}
        </button>
      </div>
    </form>
  )
}