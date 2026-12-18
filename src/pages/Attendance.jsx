import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { listenCultes } from '../utils/cultes'
import {
  listenAllPatriarches,
  getTribuOfPatriarche,
  getTitreResponsable
} from '../utils/patriarches'
import { listenAllDelegatedMembers } from '../utils/delegatedMembers'
import AttendanceTribu from '../components/AttendanceTribu'
import AttendanceAdmin from '../components/AttendanceAdmin'
import PatriarcheCreateMember from '../components/PatriarcheCreateMember'
import { ref, onValue } from 'firebase/database'
import { db } from '../firebase'
import { TRIBUS } from '../utils/groups'

export default function Attendance() {
  const { user, profile, isAdmin } = useAuth()
  const [cultes, setCultes] = useState([])
  const [patriarchesMap, setPatriarchesMap] = useState({})
  const [allAttendance, setAllAttendance] = useState({})
  const [allUsers, setAllUsers] = useState({})
  const [delegatedMembers, setDelegatedMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)

  useEffect(() => {
    const unsubC = listenCultes((list) => {
      setCultes(list)
      setLoading(false)
    })
    const unsubP = listenAllPatriarches(setPatriarchesMap)
    const unsubD = listenAllDelegatedMembers(setDelegatedMembers)
    const unsubA = onValue(ref(db, 'attendance'), (snap) => {
      setAllAttendance(snap.val() || {})
    })
    const unsubU = onValue(ref(db, 'users'), (snap) => {
      setAllUsers(snap.val() || {})
    })

    return () => {
      unsubC()
      unsubP()
      unsubD()
      unsubA()
      unsubU()
    }
  }, [])

  const myTribuAsPatriarche = getTribuOfPatriarche(user?.uid, patriarchesMap)
  const amIPatriarche = !!myTribuAsPatriarche

  if (!amIPatriarche && !isAdmin) {
    return (
      <div className="attendance">
        <h2>Présence</h2>
        <p className="muted-small">
          Cet onglet est réservé aux Patriarches, Matriarches et aux Administrateurs.
        </p>
      </div>
    )
  }

  if (loading) return <div className="loading">Chargement...</div>

  const myRole = getTitreResponsable(user?.uid, patriarchesMap, { [user?.uid]: profile })
  const roleLabel = myRole?.label || 'Patriarche'
  const tribuLabel =
    TRIBUS.find((t) => t.key === myTribuAsPatriarche)?.label || myTribuAsPatriarche

  return (
    <div className="attendance">
      <h2>Présence</h2>

      {amIPatriarche && !isAdmin && (
        <>
          {/* Bouton pour afficher le formulaire de création */}
          <div style={{ marginBottom: 16 }}>
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              style={{
                background: showCreate ? 'var(--color-crimson)' : 'linear-gradient(120deg, var(--color-teal-dark), var(--color-teal))',
                color: 'white',
                border: 'none',
                padding: '10px 18px',
                borderRadius: 10,
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 3px 10px rgba(13,79,79,0.2)'
              }}
            >
              {showCreate
                ? '✕ Fermer'
                : `➕ Créer un membre sans téléphone (${roleLabel})`}
            </button>
          </div>

          {/* Formulaire de création */}
          {showCreate && (
            <PatriarcheCreateMember
              tribuKey={myTribuAsPatriarche}
              onCreated={() => setShowCreate(false)}
            />
          )}

          {cultes.length === 0 ? (
            <p className="muted-small">
              Aucun culte programmé. {isAdmin && 'Programme un culte depuis le panneau Administration.'}
            </p>
          ) : (
            <AttendanceTribu
              tribuKey={myTribuAsPatriarche}
              tribuLabel={tribuLabel}
              cultes={cultes}
              allAttendance={allAttendance}
              allUsers={allUsers}
              delegatedMembers={delegatedMembers}
            />
          )}
        </>
      )}

      {isAdmin && (
        <AttendanceAdmin
          cultes={cultes}
          allAttendance={allAttendance}
          allUsers={allUsers}
          delegatedMembers={delegatedMembers}
          patriarchesMap={patriarchesMap}
          myTribuAsPatriarche={myTribuAsPatriarche}
        />
      )}
    </div>
  )
}