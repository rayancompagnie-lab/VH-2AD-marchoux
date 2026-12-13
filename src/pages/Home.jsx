import { useEffect, useMemo, useState } from 'react'
import { get, ref } from 'firebase/database'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { findTribu, findStatut } from '../utils/groups'
import { listenAllPatriarches, getTribuOfPatriarche } from '../utils/patriarches'
import ServiceDirectory from '../components/ServiceDirectory'
import PostFeed from '../components/PostFeed'
import PostComposer from '../components/PostComposer'
import AdminPanel from '../components/AdminPanel'
import Marketplace from '../components/Marketplace'
import Testimonies from '../components/Testimonies'
import PremiumBadge from '../components/PremiumBadge'
import LeamanBoard from '../components/LeamanBoard'
import KanegnonBoard from '../components/KanegnonBoard'
import Avatar from '../components/Avatar'
import DirectAudio from '../components/DirectAudio'
import Bible from './Bible'
import MyProfile from './MyProfile'
import Attendance from './Attendance'
import AttendanceReport from '../components/AttendanceReport'

const BASE_TABS = [
  'Communion Fraternelle',
  'Direct',
  'Actualités',
  'Bible',
  'Témoignages',
  'Mon profil',
  'Infos travail',
  'Marché',
  'Service'
]

export default function Home() {
  const { user, profile, isSemiAdmin, isAdmin, isPremium, canManage, offline } = useAuth()
  const [tab, setTab] = useState('Communion Fraternelle')
  const [allUsers, setAllUsers] = useState({})
  const [allBadges, setAllBadges] = useState({})
  const [patriarchesMap, setPatriarchesMap] = useState({})

  useEffect(() => {
    async function loadData() {
      try {
        const cachedUsers = await idbGet('cache-all-users')
        if (cachedUsers) setAllUsers(cachedUsers)
        const cachedBadges = await idbGet('cache-all-badges')
        if (cachedBadges) setAllBadges(cachedBadges)
      } catch (e) { console.warn(e) }

      if (!navigator.onLine) return

      try {
        const usersSnap = await get(ref(db, 'users'))
        const usersData = usersSnap.val() || {}
        setAllUsers(usersData)
        await idbSet('cache-all-users', usersData)

        const badgesSnap = await get(ref(db, 'badges'))
        const badgesData = badgesSnap.val() || {}
        setAllBadges(badgesData)
        await idbSet('cache-all-badges', badgesData)
      } catch (err) { console.warn(err) }
    }

    loadData()
    const handleOnline = () => loadData()
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

  useEffect(() => {
    const unsub = listenAllPatriarches(setPatriarchesMap)
    return unsub
  }, [])

  const amIPatriarche = !!getTribuOfPatriarche(user?.uid, patriarchesMap)

  const myGroups = useMemo(() => {
    if (!profile) return []
    const users = Object.values(allUsers)
    const groups = []

    if (profile.tribu) {
      const count = users.filter((u) => u.tribu === profile.tribu).length
      if (count >= 2) {
        const t = findTribu(profile.tribu)
        groups.push({ path: `tribu-${profile.tribu}`, label: t ? t.label : profile.tribu })
      }
    }

    if (profile.statutRelationnel) {
      const count = users.filter((u) => u.statutRelationnel === profile.statutRelationnel).length
      if (count >= 2) {
        const s = findStatut(profile.statutRelationnel)
        groups.push({ path: `statut-${profile.statutRelationnel}`, label: s ? s.label : profile.statutRelationnel })
      }
    }

    Object.keys(profile.badges || {}).forEach((badgeId) => {
      const count = users.filter((u) => u.badges?.[badgeId]).length
      if (count >= 2) {
        groups.push({ path: `badge-${badgeId}`, label: `Salon ${allBadges[badgeId]?.name || 'Badge'}` })
      }
    })

    return groups
  }, [profile, allUsers, allBadges])

  const visibleTabs = [
    ...BASE_TABS,
    ...(isAdmin || amIPatriarche ? ['Présence'] : []),
    ...(isAdmin ? ['Rapport de présence', 'Administration'] : []),
    ...(profile?.sexe === 'femme' ? ['Leaman'] : []),
    ...(profile?.sexe === 'homme' ? ['Kanegnon'] : []),
    ...myGroups.map((g) => g.label)
  ]

  const activeGroup = myGroups.find((g) => g.label === tab)
  
  // On définit quels onglets sont des chats (plein écran)
  const isChatTab = ['Communion Fraternelle', 'Actualités', 'Infos travail'].includes(tab) || activeGroup !== undefined

  return (
    <div className="home" style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <header className="topbar">
        <div className="brand">
          <img src="/logo.png" alt="Vases d'Honneur" className="logo" />
          <h1>Vases d'Honneur — 2AD Marchoux</h1>
        </div>
        <div className="user-chip">
          <button className="user-mini" onClick={() => setTab('Mon profil')} title="Voir mon profil">
            <Avatar avatarId={profile?.avatarId} size={26} name={profile?.prenom} />
            <span>
              {profile?.prenom} {profile?.nom}
              {isAdmin && ' (Admin)'} {!isAdmin && isSemiAdmin && ' (Semi-admin)'}
              <PremiumBadge show={isPremium} />
            </span>
          </button>
        </div>
      </header>

      {offline && <div className="offline-banner">📵 Mode hors ligne</div>}

      <nav className="tabs">
        {visibleTabs.map((t) => (
          <button key={t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>

      {/* On modifie le style ici pour bloquer le défilement si c'est un chat */}
      <main className="tab-content" style={{ 
        flex: 1, 
        overflowY: isChatTab ? 'hidden' : 'auto', 
        display: 'flex', 
        flexDirection: 'column',
        paddingBottom: isChatTab ? 0 : 60
      }}>
        
        {/* --- ONGLETS CLASSIQUES (défilement normal) --- */}
        {!isChatTab && (
          <div style={{ padding: '16px' }}>
            {tab === 'Direct' && <DirectAudio />}
            {tab === 'Bible' && <Bible />}
            {tab === 'Témoignages' && <Testimonies />}
            {tab === 'Présence' && <Attendance />}
            {tab === 'Mon profil' && <MyProfile />}
            {tab === 'Marché' && <Marketplace />}
            {tab === 'Rapport de présence' && isAdmin && <AttendanceReport />}
            {tab === 'Service' && <ServiceDirectory />}
            {tab === 'Administration' && isAdmin && <AdminPanel />}
            {tab === 'Leaman' && profile?.sexe === 'femme' && <LeamanBoard />}
            {tab === 'Kanegnon' && profile?.sexe === 'homme' && <KanegnonBoard />}
          </div>
        )}

        {/* --- COMMUNION FRATERNELLE (Style Chat) --- */}
        {tab === 'Communion Fraternelle' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
            <div style={{ padding: '16px 16px 0' }}>
              <h2>🌍 Communion Fraternelle</h2>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed basePath="posts/communion" />
            </div>
            <PostComposer basePath="posts/communion" defaultDurationHours={720} />
          </div>
        )}

        {/* --- ACTUALITÉS (Style Chat, barre de saisie en bas si admin) --- */}
        {tab === 'Actualités' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
            <div style={{ padding: '16px 16px 0' }}>
              <h2>Actualités</h2>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed basePath="posts/culte" canDelete={canManage('actualites')} />
            </div>
            {canManage('actualites') && <PostComposer basePath="posts/culte" defaultDurationHours={24} />}
          </div>
        )}

        {/* --- INFOS TRAVAIL (Style Chat, barre de saisie en bas si admin) --- */}
        {tab === 'Infos travail' && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
            <div style={{ padding: '16px 16px 0' }}>
              <h2>Infos travail</h2>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed basePath="posts/travail" canDelete={canManage('infosTravail')} />
            </div>
            {canManage('infosTravail') && <PostComposer basePath="posts/travail" defaultDurationHours={168} />}
          </div>
        )}

        {/* --- GROUPES & BADGES (Style Chat) --- */}
        {activeGroup && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
            <div style={{ padding: '16px 16px 0' }}>
              <h2 style={{ color: 'var(--color-teal-dark)', fontSize: 18, marginBottom: 4 }}>{activeGroup.label}</h2>
              <p className="muted-small" style={{ marginBottom: 12 }}>Seuls les membres de ce groupe peuvent voir ces messages.</p>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed basePath={`groupes/${activeGroup.path}`} isBadgeGroup={activeGroup.path.startsWith('badge-')} />
            </div>
            <PostComposer basePath={`groupes/${activeGroup.path}`} defaultDurationHours={168} />
          </div>
        )}
      </main>
    </div>
  )
}