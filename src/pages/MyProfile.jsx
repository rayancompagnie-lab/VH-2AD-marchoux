import { useEffect, useState } from 'react'
import { ref, onValue, update, push, set, get } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { normalizeIvorianPhone } from '../utils/phone'
import { findTribu, findStatut, TRIBUS } from '../utils/groups'
import { memberStats } from '../utils/attendance'
import PremiumBadge from '../components/PremiumBadge'
import Avatar from '../components/Avatar'
import AvatarPicker from '../components/AvatarPicker'

export default function MyProfile() {
  const { user, profile, logout } = useAuth()
  
  // Formulaire principal
  const [form, setForm] = useState({
    avatarId: profile?.avatarId || '',
    titre: profile?.titre || '',
    experience: profile?.experience || '',
    contact: profile?.contact || '',
    lieuHabitation: profile?.lieuHabitation || '',
    service: profile?.service || '',
    serviceVisible: !!profile?.serviceVisible
  })

  // Gestion de la tribu
  const [selectedTribu, setSelectedTribu] = useState(profile?.tribu || '')
  const [demandeEnCours, setDemandeEnCours] = useState(null)

  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [stats, setStats] = useState(null)

  // Écouter si une demande est en cours
  useEffect(() => {
    if (!user?.uid) return
    const unsub = onValue(ref(db, 'demandesTribu'), (snap) => {
      const data = snap.val() || {}
      const mine = Object.entries(data)
        .map(([id, d]) => ({ id, ...d }))
        .find(d => d.uid === user.uid && d.statut === 'en_attente')
      setDemandeEnCours(mine || null)
    })
    return unsub
  }, [user?.uid])

  // Statistiques de présence
  useEffect(() => {
    if (!profile?.tribu || !user?.uid) return
    let cultesCache = []
    let attendanceCache = {}

    const updateStats = () => {
      setStats(memberStats(attendanceCache, user.uid, profile.tribu, cultesCache, 5))
    }

    const unsubC = onValue(ref(db, 'cultes'), (snap) => {
      const data = snap.val() || {}
      cultesCache = Object.entries(data)
        .map(([id, c]) => ({ id, ...c }))
        .filter((c) => c.closed === true)
        .sort((a, b) => `${b.date || ''}${b.heure || ''}`.localeCompare(`${a.date || ''}${a.heure || ''}`))
      updateStats()
    })

    const unsubA = onValue(ref(db, 'attendance'), (snap) => {
      attendanceCache = snap.val() || {}
      updateStats()
    })

    return () => { unsubC(); unsubA() }
  }, [profile?.tribu, user?.uid])

  // Mise à jour des champs normaux
  function updateField(field, value) {
    setForm((f) => ({ ...f, [field]: value }))
    setSaved(false)
  }

  // Sauvegarde du profil (incluant le numéro de téléphone)
  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!form.contact) return setError('Le contact est obligatoire.')
    if (!form.avatarId) return setError('Choisis un avatar.')
    
    setSending(true)
    try {
      await update(ref(db, `users/${user.uid}`), {
        ...form,
        contact: normalizeIvorianPhone(form.contact)
      })
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (err) {
      setError("Erreur lors de la sauvegarde : " + err.message)
    } finally {
      setSending(false)
    }
  }

  // Envoi de la demande de changement de tribu
  async function handleDemandeTribu(e) {
    e.preventDefault()
    if (selectedTribu === profile.tribu) return
    
    setSending(true)
    try {
      const newRef = push(ref(db, 'demandesTribu'))
      await set(newRef, {
        uid: user.uid,
        nomComplet: `${profile.prenom} ${profile.nom}`,
        tribuActuelle: profile.tribu,
        tribuDemandee: selectedTribu,
        statut: 'en_attente',
        createdAt: Date.now()
      })
      alert("✅ Demande envoyée ! Le patriarche de la nouvelle tribu doit l'accepter.")
    } catch (err) {
      setError("Erreur : " + err.message)
    } finally {
      setSending(false)
    }
  }

  if (!profile) return null

  const premium = !!profile.premium || profile.role === 'admin'
  const tribu = findTribu(profile.tribu)
  const statut = findStatut(profile.statutRelationnel)

  return (
    <div className="my-profile">
      <h2>Mon profil</h2>
      
      <div className="profile-summary">
        <div style={{ marginBottom: 8 }}>
          <Avatar avatarId={form.avatarId || profile.avatarId} size={84} name={profile.prenom} />
        </div>
        <p><strong>{profile.prenom} {profile.nom}</strong></p>
        <p className="muted">{profile.email}</p>
        <p className="muted">
          {profile.sexe === 'femme' ? '🌸 Femme' : profile.sexe === 'homme' ? '🛡️ Homme' : '—'}
        </p>
        <div className="badges">
          <PremiumBadge show={premium} canRequest={!premium} name={`${profile.prenom} ${profile.nom}`} />
          {tribu && <span className="badge-pill" style={{ background: tribu.color }}>{tribu.label}</span>}
          {statut && <span className="badge-pill" style={{ background: statut.color }}>{statut.label}</span>}
        </div>

        {stats && stats.total > 0 && (
          <div style={{ marginTop: 10, padding: 10, background: '#faf7ee', borderRadius: 8, width: '100%' }}>
            <p className="muted-small" style={{ margin: 0 }}>
              📊 <strong>Ma présence</strong> (5 derniers cultes clôturés)
            </p>
            <p style={{ margin: '4px 0 0 0' }}>
              ✅ {stats.presents} / {stats.total}
              {stats.absents > 0 && <> — ❌ {stats.absents}</>}
              {stats.nonPointes > 0 && <> — ⏳ {stats.nonPointes} non pointé(s)</>}
            </p>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="auth-form profile-form">
        {error && <p className="error">{error}</p>}
        {saved && <p className="success">Profil mis à jour.</p>}

        <AvatarPicker
          sexe={profile.sexe}
          value={form.avatarId}
          onChange={(id) => updateField('avatarId', id)}
        />

        <input
          placeholder="Titre / responsabilité (facultatif)"
          value={form.titre}
          onChange={(e) => updateField('titre', e.target.value)}
        />
        <input
          placeholder="Travail ou expérience (facultatif)"
          value={form.experience}
          onChange={(e) => updateField('experience', e.target.value)}
        />
        
        {/* MODIFICATION DU NUMÉRO ICI */}
        <input
          placeholder="Contact WhatsApp (obligatoire), ex: 0102030405"
          value={form.contact}
          onChange={(e) => updateField('contact', e.target.value)}
          required
        />
        
        <input
          placeholder="Lieu d'habitation (facultatif)"
          value={form.lieuHabitation}
          onChange={(e) => updateField('lieuHabitation', e.target.value)}
        />

        <label className="field-with-toggle">
          <input
            placeholder="Mon service"
            value={form.service}
            onChange={(e) => updateField('service', e.target.value)}
          />
          <span>
            <input
              type="checkbox"
              checked={form.serviceVisible}
              onChange={(e) => updateField('serviceVisible', e.target.checked)}
            />{' '}
            Apparaître dans l'annuaire des services
          </span>
        </label>

        <button type="submit" disabled={sending}>
          {sending ? 'Enregistrement...' : 'Enregistrer mes infos'}
        </button>
      </form>

      {/* ⚠️ ZONE CHANGEMENT DE TRIBU */}
      <div style={{ marginTop: 24, padding: 16, background: '#fdfcf9', border: '1px solid #ddd6c8', borderRadius: 12 }}>
        <h3 style={{ margin: '0 0 10px 0', fontSize: 16, color: 'var(--color-teal-dark)' }}>Ma Tribu</h3>
        
        {demandeEnCours ? (
          <div style={{ background: '#fff3cd', padding: 12, borderRadius: 8, color: '#856404' }}>
            <p style={{ margin: 0, fontWeight: 'bold' }}>⏳ Demande en cours</p>
            <p style={{ margin: '4px 0 0 0', fontSize: 13 }}>
              Vous avez demandé à rejoindre la tribu <strong>{findTribu(demandeEnCours.tribuDemandee)?.label || demandeEnCours.tribuDemandee}</strong>. En attente de validation du patriarche.
            </p>
          </div>
        ) : (
          <form onSubmit={handleDemandeTribu}>
            <p className="muted-small" style={{ marginBottom: 8 }}>
              Tribu actuelle : <strong>{tribu ? tribu.label : 'Aucune'}</strong>
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select 
                value={selectedTribu} 
                onChange={(e) => setSelectedTribu(e.target.value)}
                style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid #ddd6c8' }}
              >
                {TRIBUS.map(t => (
                  <option key={t.key} value={t.key}>{t.label}</option>
                ))}
              </select>
              <button 
                type="submit" 
                disabled={selectedTribu === profile.tribu || sending}
                style={{
                  background: 'var(--color-teal)',
                  color: 'white',
                  border: 'none',
                  padding: '10px 16px',
                  borderRadius: 8,
                  fontWeight: 'bold',
                  cursor: selectedTribu === profile.tribu ? 'not-allowed' : 'pointer',
                  opacity: selectedTribu === profile.tribu ? 0.5 : 1
                }}
              >
                Demander le changement
              </button>
            </div>
          </form>
        )}
      </div>

      {/* BOUTON DECONNEXION */}
      <div style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid #ddd6c8' }}>
        <button
          type="button"
          onClick={logout}
          style={{
            width: '100%',
            padding: '14px',
            backgroundColor: 'var(--color-crimson-dark)',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '15px',
            fontWeight: 'bold',
            cursor: 'pointer'
          }}
        >
          Se déconnecter
        </button>
      </div>
    </div>
  )
}