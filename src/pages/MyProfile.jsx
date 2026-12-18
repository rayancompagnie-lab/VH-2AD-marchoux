import { useEffect, useState } from 'react'
import { ref, onValue, update, push, set } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { normalizeIvorianPhone } from '../utils/phone'
import { findTribu, findStatut, TRIBUS } from '../utils/groups'
import { memberStats } from '../utils/attendance'
import { listenAllPatriarches, getTitreResponsable } from '../utils/patriarches'
import {
  subscribeToPush,
  unsubscribeFromPush,
  syncExistingSubscription,
  getPermissionStatus,
  hasActiveSubscription,
  isPushSupported,
  isIOS,
  isStandalone
} from '../utils/notifications'
import PremiumBadge from '../components/PremiumBadge'
import Avatar from '../components/Avatar'
import AvatarPicker from '../components/AvatarPicker'

export default function MyProfile() {
  const { user, profile, logout } = useAuth()

  const [form, setForm] = useState({
    avatarId: profile?.avatarId || '',
    titre: profile?.titre || '',
    experience: profile?.experience || '',
    contact: profile?.contact || '',
    lieuHabitation: profile?.lieuHabitation || '',
    service: profile?.service || '',
    serviceVisible: !!profile?.serviceVisible
  })

  const [selectedTribu, setSelectedTribu] = useState(profile?.tribu || '')
  const [demandeEnCours, setDemandeEnCours] = useState(null)
  const [patriarchesMap, setPatriarchesMap] = useState({})

  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const [stats, setStats] = useState(null)

  const [notifStatus, setNotifStatus] = useState('default')
  const [notifBusy, setNotifBusy] = useState(false)
  const [notifMessage, setNotifMessage] = useState('')
  const [notifError, setNotifError] = useState('')

  useEffect(() => {
    const unsub = listenAllPatriarches(setPatriarchesMap)
    return unsub
  }, [])

  const myRole = getTitreResponsable(user?.uid, patriarchesMap, { [user?.uid]: profile })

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

  useEffect(() => {
    if (!profile?.tribu || !user?.uid) return
    let cultesCache = []
    let attendanceCache = {}
    const updateStats = () => setStats(memberStats(attendanceCache, user.uid, profile.tribu, cultesCache, 5))
    const unsubC = onValue(ref(db, 'cultes'), (snap) => {
      const data = snap.val() || {}
      cultesCache = Object.entries(data).map(([id, c]) => ({ id, ...c })).filter(c => c.closed === true).sort((a, b) => `${b.date || ''}${b.heure || ''}`.localeCompare(`${a.date || ''}${a.heure || ''}`))
      updateStats()
    })
    const unsubA = onValue(ref(db, 'attendance'), (snap) => {
      attendanceCache = snap.val() || {}
      updateStats()
    })
    return () => { unsubC(); unsubA() }
  }, [profile?.tribu, user?.uid])

  // ✅ Vérification + synchronisation automatique au chargement
  useEffect(() => {
    async function checkAndSync() {
      if (!user?.uid) return
      if (!isPushSupported()) {
        setNotifStatus('unsupported')
        return
      }

      const perm = getPermissionStatus()
      if (perm === 'granted') {
        const active = await hasActiveSubscription()
        if (active) {
          setNotifStatus('active')
          await syncExistingSubscription(user.uid)
        } else {
          setNotifStatus('granted_no_sub')
        }
      } else {
        setNotifStatus(perm)
      }
    }
    checkAndSync()
  }, [user?.uid])

  async function handleEnableNotifications() {
    setNotifBusy(true)
    setNotifError('')
    setNotifMessage('')
    try {
      await subscribeToPush(user.uid)
      setNotifStatus('active')
      setNotifMessage('✅ Notifications activées sur cet appareil.')
    } catch (err) {
      setNotifError(err.message)
    } finally {
      setNotifBusy(false)
    }
  }

  async function handleDisableNotifications() {
    setNotifBusy(true)
    setNotifError('')
    setNotifMessage('')
    try {
      await unsubscribeFromPush(user.uid)
      setNotifStatus('default')
      setNotifMessage('Notifications désactivées.')
    } catch (err) {
      setNotifError(err.message)
    } finally {
      setNotifBusy(false)
    }
  }

  function updateField(field, value) {
    setForm((f) => ({ ...f, [field]: value }))
    setSaved(false)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    if (!form.contact) return setError('Le contact est obligatoire.')
    if (!form.avatarId) return setError('Choisis un avatar.')
    setSending(true)
    try {
      await update(ref(db, `users/${user.uid}`), { ...form, contact: normalizeIvorianPhone(form.contact) })
      setSaved(true)
      setTimeout(() => setSaved(false), 3000)
    } catch (err) {
      setError("Erreur : " + err.message)
    } finally {
      setSending(false)
    }
  }

  async function handleDemandeTribu(e) {
    e.preventDefault()
    if (selectedTribu === profile.tribu) return
    setSending(true)
    try {
      await set(push(ref(db, 'demandesTribu')), {
        uid: user.uid,
        nomComplet: `${profile.prenom} ${profile.nom}`,
        tribuActuelle: profile.tribu,
        tribuDemandee: selectedTribu,
        statut: 'en_attente',
        createdAt: Date.now()
      })
      alert("✅ Demande envoyée ! Le responsable doit l'accepter.")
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
  const iosNotInstalled = isIOS() && !isStandalone()

  return (
    <div className="my-profile">
      <h2>Mon profil</h2>

      <div className="profile-summary">
        <Avatar avatarId={form.avatarId || profile.avatarId} size={84} name={profile.prenom} />
        <p><strong>{profile.prenom} {profile.nom}</strong></p>
        <p className="muted">{profile.email}</p>
        <p className="muted">{profile.sexe === 'femme' ? '🌸 Femme' : profile.sexe === 'homme' ? '🛡️ Homme' : '—'}</p>

        <div className="badges" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          <PremiumBadge show={premium} canRequest={!premium} name={`${profile.prenom} ${profile.nom}`} />
          <PremiumBadge roleTitre={myRole} />
          {tribu && <span className="badge-pill" style={{ background: tribu.color }}>{tribu.label}</span>}
          {statut && <span className="badge-pill" style={{ background: statut.color }}>{statut.label}</span>}
        </div>

        {stats && stats.total > 0 && (
          <div style={{ marginTop: 10, padding: 10, background: '#faf7ee', borderRadius: 8, width: '100%' }}>
            <p className="muted-small" style={{ margin: 0 }}>📊 <strong>Ma présence</strong> (5 derniers cultes)</p>
            <p style={{ margin: '4px 0 0 0' }}>✅ {stats.presents} / {stats.total} {stats.absents > 0 && <>— ❌ {stats.absents}</>}</p>
          </div>
        )}
      </div>

      {/* ─── SECTION NOTIFICATIONS ─── */}
      <div style={{
        background: '#fdfcf9',
        border: '1px solid #ddd6c8',
        borderRadius: 12,
        padding: 16,
        marginBottom: 20
      }}>
        <h3 style={{ margin: '0 0 10px 0', fontSize: 16, color: 'var(--color-teal-dark)' }}>
          🔔 Notifications
        </h3>

        {notifStatus === 'unsupported' && (
          <p className="muted-small">
            Les notifications ne sont pas supportées sur ce navigateur.
          </p>
        )}

        {iosNotInstalled && notifStatus !== 'unsupported' && (
          <div style={{ background: '#fff3cd', padding: 10, borderRadius: 8, marginBottom: 10, fontSize: 13 }}>
            Sur iPhone, ajoute d'abord l'application à l'écran d'accueil (Partager → Sur l'écran d'accueil), puis ouvre-la depuis cette icône pour activer les notifications.
          </div>
        )}

        {notifStatus === 'denied' && (
          <p className="error">
            Tu as refusé les notifications. Active-les dans les réglages du navigateur / téléphone.
          </p>
        )}

        {notifStatus === 'active' && (
          <>
            <p className="success">✅ Notifications activées sur cet appareil.</p>
            <button
              type="button"
              onClick={handleDisableNotifications}
              disabled={notifBusy}
              style={{
                background: 'var(--color-crimson-dark)',
                color: 'white',
                border: 'none',
                padding: '10px 16px',
                borderRadius: 8,
                fontWeight: 'bold',
                cursor: 'pointer'
              }}
            >
              {notifBusy ? '...' : 'Désactiver les notifications'}
            </button>
          </>
        )}

        {(notifStatus === 'default' || notifStatus === 'granted_no_sub') && !iosNotInstalled && (
          <button
            type="button"
            onClick={handleEnableNotifications}
            disabled={notifBusy}
            style={{
              background: 'linear-gradient(120deg, var(--color-teal-dark), var(--color-teal))',
              color: 'white',
              border: 'none',
              padding: '11px 18px',
              borderRadius: 8,
              fontWeight: 'bold',
              cursor: 'pointer'
            }}
          >
            {notifBusy ? 'Activation...' : '🔔 Activer les notifications'}
          </button>
        )}

        {notifMessage && <p className="success" style={{ marginTop: 8 }}>{notifMessage}</p>}
        {notifError && <p className="error" style={{ marginTop: 8 }}>{notifError}</p>}
      </div>

      <form onSubmit={handleSubmit} className="auth-form profile-form">
        {error && <p className="error">{error}</p>}
        {saved && <p className="success">Profil mis à jour.</p>}

        <AvatarPicker sexe={profile.sexe} value={form.avatarId} onChange={(id) => updateField('avatarId', id)} />

        <input placeholder="Titre (facultatif)" value={form.titre} onChange={(e) => updateField('titre', e.target.value)} />
        <input placeholder="Expérience (facultatif)" value={form.experience} onChange={(e) => updateField('experience', e.target.value)} />
        <input placeholder="Contact WhatsApp (obligatoire)" value={form.contact} onChange={(e) => updateField('contact', e.target.value)} required />
        <input placeholder="Lieu d'habitation" value={form.lieuHabitation} onChange={(e) => updateField('lieuHabitation', e.target.value)} />

        <label className="field-with-toggle">
          <input placeholder="Mon service" value={form.service} onChange={(e) => updateField('service', e.target.value)} />
          <span><input type="checkbox" checked={form.serviceVisible} onChange={(e) => updateField('serviceVisible', e.target.checked)} /> Apparaître dans l'annuaire</span>
        </label>

        <button type="submit" disabled={sending}>{sending ? 'Enregistrement...' : 'Enregistrer mes infos'}</button>
      </form>

      <div style={{ marginTop: 24, padding: 16, background: '#fdfcf9', border: '1px solid #ddd6c8', borderRadius: 12 }}>
        <h3 style={{ margin: '0 0 10px 0', fontSize: 16, color: 'var(--color-teal-dark)' }}>Ma Tribu</h3>
        {demandeEnCours ? (
          <div style={{ background: '#fff3cd', padding: 12, borderRadius: 8, color: '#856404' }}>
            <p style={{ margin: 0, fontWeight: 'bold' }}>⏳ Demande en cours</p>
            <p style={{ margin: '4px 0 0 0', fontSize: 13 }}>En attente pour la tribu <strong>{findTribu(demandeEnCours.tribuDemandee)?.label}</strong>.</p>
          </div>
        ) : (
          <form onSubmit={handleDemandeTribu}>
            <p className="muted-small" style={{ marginBottom: 8 }}>Tribu actuelle : <strong>{tribu ? tribu.label : 'Aucune'}</strong></p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select value={selectedTribu} onChange={(e) => setSelectedTribu(e.target.value)} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid #ddd6c8' }}>
                {TRIBUS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <button type="submit" disabled={selectedTribu === profile.tribu || sending} style={{ background: 'var(--color-teal)', color: 'white', border: 'none', padding: '10px 16px', borderRadius: 8, fontWeight: 'bold', cursor: selectedTribu === profile.tribu ? 'not-allowed' : 'pointer', opacity: selectedTribu === profile.tribu ? 0.5 : 1 }}>Demander</button>
            </div>
          </form>
        )}
      </div>

      <div style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid #ddd6c8' }}>
        <button type="button" onClick={logout} style={{ width: '100%', padding: '14px', backgroundColor: 'var(--color-crimson-dark)', color: 'white', border: 'none', borderRadius: '8px', fontSize: '15px', fontWeight: 'bold', cursor: 'pointer' }}>Se déconnecter</button>
      </div>
    </div>
  )
}