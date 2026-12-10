import { useEffect, useState } from 'react'
import { onValue, ref, update, remove } from 'firebase/database'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { TRIBUS } from '../utils/groups'
import { listenAllDelegatedMembers, deleteDelegatedMember } from '../utils/delegatedMembers'
import Avatar from './Avatar'

export default function PatriarcheManageTribu() {
  const { user, profile } = useAuth()
  const [tribus, setTribus] = useState({})
  const [delegatedMembers, setDelegatedMembers] = useState([])
  const [demandes, setDemandes] = useState([])
  const [selectedTribu, setSelectedTribu] = useState(TRIBUS[0].key)

  useEffect(() => {
    const unsub = onValue(ref(db, 'tribus'), (snap) => setTribus(snap.val() || {}))
    const unsubD = listenAllDelegatedMembers(setDelegatedMembers)
    const unsubReq = onValue(ref(db, 'demandesTribu'), (snap) => {
      const data = snap.val() || {}
      const list = Object.entries(data)
        .map(([id, d]) => ({ id, ...d }))
        .filter(d => d.statut === 'en_attente')
        .sort((a, b) => b.createdAt - a.createdAt)
      setDemandes(list)
    })
    
    return () => { unsub(); unsubD(); unsubReq() }
  }, [])

  // Filtrer les demandes pour la tribu dont je suis le patriarche
  const mesDemandes = demandes.filter(d => {
    const tribuKey = d.tribuDemandee
    return tribus[tribuKey]?.patriarcheUid === user.uid
  })

  const deleguesOfTribu = delegatedMembers.filter((m) => m.tribu === selectedTribu)

  async function handleAccepter(demande) {
    if (!window.confirm(`Accepter ${demande.nomComplet} dans la tribu ${findTribuLabel(demande.tribuDemandee)} ?`)) return
    try {
      // 1. Changer la tribu du membre
      await update(ref(db, `users/${demande.uid}`), { tribu: demande.tribuDemandee })
      // 2. Supprimer la demande
      await remove(ref(db, `demandesTribu/${demande.id}`))
    } catch (err) {
      alert('Erreur : ' + err.message)
    }
  }

  async function handleRefuser(demande) {
    if (!window.confirm(`Refuser la demande de ${demande.nomComplet} ?`)) return
    try {
      await remove(ref(db, `demandesTribu/${demande.id}`))
    } catch (err) {
      alert('Erreur : ' + err.message)
    }
  }

  async function handleDelete(m) {
    if (!window.confirm(`Supprimer définitivement la fiche de ${m.prenom} ${m.nom} ?`)) return
    try {
      await deleteDelegatedMember(m.uid)
    } catch (err) {
      alert('Échec : ' + err.message)
    }
  }

  function findTribuLabel(key) {
    return TRIBUS.find(t => t.key === key)?.label || key
  }

  return (
    <section>
      {/* SECTION DEMANDES DE CHANGEMENT DE TRIBU */}
      {mesDemandes.length > 0 && (
        <div style={{ marginBottom: 24, padding: 16, background: '#e6f7ec', borderRadius: 12, border: '1px solid #1f7a4d' }}>
          <h3 style={{ color: '#1f7a4d', margin: '0 0 12px 0', fontSize: 16 }}>
            🔔 Demandes d'adhésion à ma tribu ({mesDemandes.length})
          </h3>
          {mesDemandes.map(d => (
            <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'white', padding: 12, borderRadius: 8, marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
              <div>
                <strong>{d.nomComplet}</strong>
                <p className="muted-small" style={{ margin: 0 }}>Quitte : {findTribuLabel(d.tribuActuelle)}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => handleAccepter(d)} style={{ background: 'var(--color-green)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: 6, cursor: 'pointer', fontWeight: 'bold' }}>Accepter</button>
                <button onClick={() => handleRefuser(d)} style={{ background: 'var(--color-crimson)', color: 'white', border: 'none', padding: '6px 12px', borderRadius: 6, cursor: 'pointer' }}>Refuser</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <h3>👥 Membres délégués par tribu</h3>
      <p className="muted-small">
        Les membres délégués sont créés par leur patriarche. Ils n'ont pas de compte Firebase.
      </p>

      <select
        value={selectedTribu}
        onChange={(e) => setSelectedTribu(e.target.value)}
        style={{ padding: 8, borderRadius: 8, border: '1px solid #ddd6c8', marginBottom: 12 }}
      >
        {TRIBUS.map((t) => (
          <option key={t.key} value={t.key}>
            {t.label} ({delegatedMembers.filter((m) => m.tribu === t.key).length})
          </option>
        ))}
      </select>

      {deleguesOfTribu.length === 0 && <p className="muted-small">Aucun membre délégué.</p>}

      {deleguesOfTribu.map((m) => (
        <div
          key={m.uid}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 0',
            borderBottom: '1px solid #eee7d5'
          }}
        >
          <Avatar avatarId={m.avatarId} size={32} name={m.prenom} />
          <span style={{ flex: 1, fontSize: 14 }}>
            {m.prenom} {m.nom}
            {m.contact && <em className="muted-small"> — {m.contact}</em>}
          </span>
          <button
            onClick={() => handleDelete(m)}
            style={{
              background: 'var(--color-crimson-dark)',
              color: 'white',
              border: 'none',
              padding: '4px 10px',
              borderRadius: 6,
              cursor: 'pointer',
              fontSize: 12
            }}
          >
            Supprimer
          </button>
        </div>
      ))}
    </section>
  )
}