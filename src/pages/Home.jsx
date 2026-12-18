import { useEffect, useMemo, useState } from 'react'
import { get, ref, onValue } from 'firebase/database'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { findTribu, findStatut } from '../utils/groups'
import { listenAllPatriarches, getTribuOfPatriarche } from '../utils/patriarches'
import { isExpired } from '../utils/ttl'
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

  // ✅ Données live pour compter les non-lus
  const [rawPosts, setRawPosts] = useState(null)
  const [rawGroupes, setRawGroupes] = useState(null)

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

  // ✅ Écoute posts et groupes pour compter les non-lus
  useEffect(() => {
    const unsubPosts = onValue(ref(db, 'posts'), (snap) => {
      setRawPosts(snap.val() || {})
    })
    const unsubGroupes = onValue(ref(db, 'groupes'), (snap) => {
      setRawGroupes(snap.val() || {})
    })
    return () => {
      unsubPosts()
      unsubGroupes()
    }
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

    Object.entries(profile.badges || {}).forEach(([badgeId, hasBadge]) => {
      if (hasBadge !== true) return
      const badgeMeta = allBadges[badgeId]
      if (!badgeMeta || !badgeMeta.name) return
      const count = users.filter((u) => u.badges?.[badgeId] === true).length
      if (count >= 2) {
        groups.push({
          path: `badge-${badgeId}`,
          label: `Salon ${badgeMeta.name}`
        })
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

  useEffect(() => {
    if (!visibleTabs.includes(tab)) {
      setTab('Communion Fraternelle')
    }
  }, [visibleTabs, tab])

  const activeGroup = myGroups.find((g) => g.label === tab)

  const isChatTab =
    ['Communion Fraternelle', 'Actualités', 'Infos travail', 'Kanegnon', 'Leaman'].includes(tab) ||
    activeGroup !== undefined

  // ✅ Calcul des messages non lus par onglet
  const unreadCounts = useMemo(() => {
    const counts = {}
    if (!user?.uid) return counts

    const countUnread = (nodeData) => {
      if (!nodeData || typeof nodeData !== 'object') return 0
      let total = 0
      Object.values(nodeData).forEach((post) => {
        if (!post || typeof post !== 'object') return
        if (isExpired(post)) return
        if (post.authorUid === user.uid) return
        if (!post.readBy || !post.readBy[user.uid]) total++
      })
      return total
    }

    counts['Communion Fraternelle'] = countUnread(rawPosts?.communion)
    counts['Actualités'] = countUnread(rawPosts?.culte)
    counts['Infos travail'] = countUnread(rawPosts?.travail)
    counts['Kanegnon'] = countUnread(rawGroupes?.kanegnon)
    counts['Leaman'] = countUnread(rawGroupes?.leaman)

    myGroups.forEach((g) => {
      counts[g.label] = countUnread(rawGroupes?.[g.path])
    })

    return counts
  }, [rawPosts, rawGroupes, myGroups, user?.uid])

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
        {visibleTabs.map((t) => {
          const count = unreadCounts[t] || 0
          const showBadge = count > 0 && tab !== t
          return (
            <button
              key={t}
              className={tab === t ? 'tab active' : 'tab'}
              onClick={() => setTab(t)}
            >
              {t}
              {showBadge && (
                <span className="tab-unread-badge">
                  {count > 99 ? '99+' : count}
                </span>
              )}
            </button>
          )
        })}
      </nav>

      <main
        className="tab-content"
        style={{
          flex: 1,
          overflowY: isChatTab ? 'hidden' : 'auto',
          display: 'flex',
          flexDirection: 'column',
          padding: isChatTab ? 0 : '16px'
        }}
      >
        {!isChatTab && (
          <div style={{ paddingBottom: '60px' }}>
            {tab === 'Direct' && <DirectAudio />}
            {tab === 'Bible' && <Bible />}
            {tab === 'Témoignages' && <Testimonies />}
            {tab === 'Présence' && <Attendance />}
            {tab === 'Mon profil' && <MyProfile />}
            {tab === 'Marché' && <Marketplace />}
            {tab === 'Rapport de présence' && isAdmin && <AttendanceReport />}
            {tab === 'Service' && <ServiceDirectory />}
            {tab === 'Administration' && isAdmin && <AdminPanel />}
          </div>
        )}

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

        {tab === 'Kanegnon' && <KanegnonBoard />}
        {tab === 'Leaman' && <LeamanBoard />}

        {activeGroup && (
          <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
            <div style={{ padding: '16px 16px 0' }}>
              <h2 style={{ color: 'var(--color-teal-dark)', fontSize: 18, marginBottom: 4 }}>
                {activeGroup.label}
              </h2>
              <p className="muted-small" style={{ marginBottom: 12 }}>
                Seuls les membres de ce groupe peuvent voir ces messages.
              </p>
            </div>
            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed
                basePath={`groupes/${activeGroup.path}`}
                isBadgeGroup={activeGroup.path.startsWith('badge-')}
              />
            </div>
            <PostComposer basePath={`groupes/${activeGroup.path}`} defaultDurationHours={168} />
          </div>
        )}
      </main>
    </div>
  )
}