import { useState, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { computeExpiresAt } from '../utils/ttl'
import { sendMessage } from '../utils/messagesSync'
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage'
import { storage } from '../firebase' // On va importer storage

const MAX_PHOTOS = 20
const MAX_VIDEO_DURATION = 90 // 1m30

export default function PostComposer({ basePath, defaultDurationHours = 24 }) {
  const { user, profile } = useAuth()
  const [text, setText] = useState('')
  const [images, setImages] = useState([]) // Fichiers File
  const [video, setVideo] = useState(null) // Fichier File
  const [previews, setPreviews] = useState([]) // Aperçus (URLs locales)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  
  const videoRef = useRef(null)

  // Gérer la sélection de photos
  function handleImagesChange(e) {
    const files = Array.from(e.target.files)
    if (!files.length) return
    setError('')

    const slotsRestants = MAX_PHOTOS - images.length
    if (slotsRestants <= 0) return setError(`Maximum ${MAX_PHOTOS} photos.`)

    const newFiles = files.slice(0, slotsRestants)
    setImages((prev) => [...prev, ...newFiles])
    
    // Créer des URLs d'aperçu locales
    const newPreviews = newFiles.map(file => URL.createObjectURL(file))
    setPreviews((prev) => [...prev, ...newPreviews])

    e.target.value = ''
  }

  // Gérer la sélection de vidéo
  function handleVideoChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setError('')

    const videoElement = document.createElement('video')
    videoElement.preload = 'metadata'
    videoElement.onloadedmetadata = () => {
      window.URL.revokeObjectURL(videoElement.src)
      if (videoElement.duration > MAX_VIDEO_DURATION) {
        setError("La vidéo est trop longue. Maximum 1 minute 30 (1:30).")
        e.target.value = ''
        return
      }
      setVideo(file)
      setPreviews([URL.createObjectURL(file)]) // Un seul aperçu pour la vidéo
      setImages([]) // On vide les images si on ajoute une vidéo
    }
    videoElement.src = URL.createObjectURL(file)
  }

  // Retirer une image ou la vidéo
  function removeImage(index) {
    setImages((prev) => prev.filter((_, i) => i !== index))
    setPreviews((prev) => prev.filter((_, i) => i !== index))
  }

  function removeVideo() {
    setVideo(null)
    setPreviews([])
    if (videoRef.current) videoRef.current.value = ''
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!text.trim() && images.length === 0 && !video) return
    if (sending) return 

    setError('')
    setSending(true)

    try {
      const uploadedImages = []
      let uploadedVideoUrl = null

      // 1. Upload des images sur Storage
      for (const file of images) {
        const storageRef = ref(storage, `posts/${basePath}/${Date.now()}_${file.name}`)
        const snapshot = await uploadBytes(storageRef, file)
        const url = await getDownloadURL(snapshot.ref)
        uploadedImages.push(url)
      }

      // 2. Upload de la vidéo sur Storage
      if (video) {
        const storageRef = ref(storage, `videos/${basePath}/${Date.now()}_${video.name}`)
        const snapshot = await uploadBytes(storageRef, video)
        uploadedVideoUrl = await getDownloadURL(snapshot.ref)
      }

      // 3. Sauvegarde du message dans la base de données
      await sendMessage(basePath, {
        authorUid: user.uid,
        authorName: `${profile?.prenom || ''} ${profile?.nom || ''}`.trim(),
        authorAvatarId: profile?.avatarId || '',
        type: uploadedVideoUrl ? 'video' : (uploadedImages.length > 0 ? 'image' : 'texte'),
        content: text,
        images: uploadedImages.length > 0 ? uploadedImages : null,
        videoUrl: uploadedVideoUrl,
        createdAt: Date.now(),
        expiresAt: computeExpiresAt({ durationHours: defaultDurationHours }),
        reactions: {},
        readBy: { [user.uid]: true }
      })

      // Réinitialiser le formulaire
      setText('')
      setImages([])
      setVideo(null)
      setPreviews([])

    } catch (err) {
      setError("Échec de l'envoi : " + err.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ padding: '10px', background: 'var(--color-bg)', borderTop: '1px solid #ddd', zIndex: 10, display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
      
      {/* Aperçu Vidéo */}
      {video && previews[0] && (
        <div style={{ position: 'relative', display: 'inline-block', marginBottom: 8 }}>
          <video src={previews[0]} style={{ width: 100, height: 100, objectFit: 'cover', borderRadius: 8 }} />
          <button type="button" onClick={removeVideo} style={{ position: 'absolute', top: -6, right: -6, background: 'var(--color-crimson)', color: 'white', border: '2px solid white', borderRadius: '50%', width: 22, height: 22, fontSize: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
        </div>
      )}

      {/* Aperçu Photos */}
      {images.length > 0 && (
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8, paddingTop: 4 }}>
          {previews.map((preview, i) => (
            <div key={i} style={{ position: 'relative', flexShrink: 0 }}>
              <img src={preview} alt="Aperçu" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd' }} />
              <button type="button" onClick={() => removeImage(i)} style={{ position: 'absolute', top: -6, right: -6, background: 'var(--color-crimson)', color: 'white', border: '2px solid white', borderRadius: '50%', width: 22, height: 22, fontSize: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
            </div>
          ))}
        </div>
      )}

      <div className="chat-input-bar">
        <label style={{ cursor: 'pointer', fontSize: 22, color: 'var(--color-teal)', padding: '0 4px', display: 'flex', alignItems: 'center' }}>
          📷
          <input type="file" accept="image/*" multiple onChange={handleImagesChange} style={{ display: 'none' }} disabled={!!video} />
        </label>

        <label style={{ cursor: 'pointer', fontSize: 22, color: 'var(--color-teal)', padding: '0 4px', display: 'flex', alignItems: 'center' }}>
          🎥
          <input type="file" accept="video/*" onChange={handleVideoChange} style={{ display: 'none' }} disabled={images.length > 0} ref={videoRef} />
        </label>

        <input placeholder={images.length > 0 ? `Envoi de ${images.length} photo(s)...` : (video ? "Envoi de la vidéo..." : "Message...")} value={text} onChange={(e) => setText(e.target.value)} disabled={sending} style={{ flex: 1, padding: '10px 16px', borderRadius: 20, border: '1px solid #ccc', fontSize: 15, outline: 'none' }} />
        
        <button type="submit" disabled={sending || (!text.trim() && images.length === 0 && !video)} style={{ background: (sending || (!text.trim() && images.length === 0 && !video)) ? '#ccc' : 'var(--color-teal-dark)', color: 'white', border: 'none', width: 40, height: 40, borderRadius: '50%', cursor: (sending || (!text.trim() && images.length === 0 && !video)) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>
          {sending ? '⏳' : '➤'}
        </button>
      </div>
    </form>
  )
}