import { useEffect, useMemo, useState } from 'react'
import { get, ref, onValue } from 'firebase/database'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import { db } from '../firebase'
import { useAuth } from '../context/AuthContext'
import { findTribu, findStatut } from '../utils/groups'
import { listenAllPatriarches, getTribuOfPatriarche } from '../utils/patriarches'
import { isExpired } from '../utils/ttl'
import { normalizeColors, getRoomGradient, getRoomTextColor } from '../utils/colors'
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

const OTHER_BASE_TABS = [
  'Actualités',
  'Bible',
  'Témoignages',
  'Mon profil',
  'Infos travail',
  'Service'
]

export default function Home() {
  const { user, profile, isSemiAdmin, isAdmin, isPremium, canManage, offline } = useAuth()
  const [tab, setTab] = useState('Communion Fraternelle')
  const [allUsers, setAllUsers] = useState({})
  const [allBadges, setAllBadges] = useState({})
  const [patriarchesMap, setPatriarchesMap] = useState({})

  const [rawPosts, setRawPosts] = useState(null)
  const [rawGroupes, setRawGroupes] = useState(null)
  const [liveData, setLiveData] = useState(null)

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
    const unsubBadges = onValue(ref(db, 'badges'), (snap) => {
      const badgesData = snap.val() || {}
      setAllBadges(badgesData)
      idbSet('cache-all-badges', badgesData).catch(() => {})
    })
    return () => unsubBadges()
  }, [])

  useEffect(() => {
    const unsub = listenAllPatriarches(setPatriarchesMap)
    return unsub
  }, [])

  // Écoute posts, groupes et direct pour trier les onglets selon l'activité
  useEffect(() => {
    const unsubPosts = onValue(ref(db, 'posts'), (snap) => {
      setRawPosts(snap.val() || {})
    })
    const unsubGroupes = onValue(ref(db, 'groupes'), (snap) => {
      setRawGroupes(snap.val() || {})
    })
    const unsubLive = onValue(ref(db, 'live/direct'), (snap) => {
      setLiveData(snap.val())
    })
    return () => {
      unsubPosts()
      unsubGroupes()
      unsubLive()
    }
  }, [])

  const amIPatriarche = !!getTribuOfPatriarche(user?.uid, patriarchesMap)
  const isLive = !!liveData?.active

  const myGroups = useMemo(() => {
    if (!profile) return []
    const users = Object.values(allUsers)
    const groups = []

    if (profile.tribu) {
      const count = users.filter((u) => u.tribu === profile.tribu).length
      if (count >= 2) {
        const t = findTribu(profile.tribu)
        const colors = t?.color ? [t.color] : []
        groups.push({
          path: `tribu-${profile.tribu}`,
          label: t ? t.label : profile.tribu,
          colors,
          color: colors[0] || 'var(--color-teal-dark)',
          isBadge: false
        })
      }
    }

    if (profile.statutRelationnel) {
      const count = users.filter((u) => u.statutRelationnel === profile.statutRelationnel).length
      if (count >= 2) {
        const s = findStatut(profile.statutRelationnel)
        const colors = s?.color ? [s.color] : []
        groups.push({
          path: `statut-${profile.statutRelationnel}`,
          label: s ? s.label : profile.statutRelationnel,
          colors,
          color: colors[0] || 'var(--color-teal-dark)',
          isBadge: false
        })
      }
    }

    Object.entries(profile.badges || {}).forEach(([badgeId, hasBadge]) => {
      if (hasBadge !== true) return
      const badgeMeta = allBadges[badgeId]
      if (!badgeMeta || !badgeMeta.name) return

      const count = users.filter((u) => u.badges?.[badgeId] === true).length
      if (count >= 2) {
        const colors = normalizeColors(badgeMeta.colors)
        groups.push({
          path: `badge-${badgeId}`,
          label: `Salon ${badgeMeta.name}`,
          colors,
          color: colors[0] || 'var(--color-teal-dark)',
          isBadge: true
        })
      }
    })

    return groups
  }, [profile, allUsers, allBadges])

  // Tous les onglets autorisés (hors Communion, Marché, Direct qui sont gérés à part)
  const allowedOtherTabs = useMemo(() => {
    const list = [...OTHER_BASE_TABS]

    if (isAdmin || amIPatriarche) list.push('Présence')
    if (isAdmin) list.push('Rapport de présence', 'Administration')
    if (profile?.sexe === 'femme') list.push('Leaman')
    if (profile?.sexe === 'homme') list.push('Kanegnon')

    myGroups.forEach((g) => {
      if (!list.includes(g.label)) list.push(g.label)
    })

    return list
  }, [isAdmin, amIPatriarche, profile?.sexe, myGroups])

  // Calcule la date du dernier message par onglet (pour trier par activité récente)
  const activityByTab = useMemo(() => {
    const map = {}

    const getMaxCreatedAt = (node) => {
      if (!node || typeof node !== 'object') return 0
      let max = 0
      Object.values(node).forEach((post) => {
        if (!post || typeof post !== 'object') return
        if (isExpired(post)) return
        if (typeof post.createdAt === 'number' && post.createdAt > max) {
          max = post.createdAt
        }
      })
      return max
    }

    map['Actualités'] = getMaxCreatedAt(rawPosts?.culte)
    map['Infos travail'] = getMaxCreatedAt(rawPosts?.travail)
    map['Kanegnon'] = getMaxCreatedAt(rawGroupes?.kanegnon)
    map['Leaman'] = getMaxCreatedAt(rawGroupes?.leaman)

    myGroups.forEach((g) => {
      map[g.label] = getMaxCreatedAt(rawGroupes?.[g.path])
    })

    return map
  }, [rawPosts, rawGroupes, myGroups])

  // Trie les onglets restants selon l'activité la plus récente
  const sortedOtherTabs = useMemo(() => {
    const withIndex = allowedOtherTabs.map((label, idx) => ({
      label,
      idx,
      ts: activityByTab[label] || 0
    }))

    withIndex.sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts
      return a.idx - b.idx
    })

    return withIndex.map((x) => x.label)
  }, [allowedOtherTabs, activityByTab])

  // Ordre final : Communion, Marché, Direct (si autorisé), puis le reste trié
  const orderedTabs = useMemo(() => {
    const list = ['Communion Fraternelle', 'Marché']

    const canSeeDirect = isAdmin || isLive
    if (canSeeDirect) list.push('Direct')

    sortedOtherTabs.forEach((t) => {
      if (!list.includes(t)) list.push(t)
    })

    return list
  }, [isAdmin, isLive, sortedOtherTabs])

  useEffect(() => {
    if (!orderedTabs.includes(tab)) {
      setTab('Communion Fraternelle')
    }
  }, [orderedTabs, tab])

  const activeGroup = myGroups.find((g) => g.label === tab)

  const isChatTab =
    ['Communion Fraternelle', 'Actualités', 'Infos travail', 'Kanegnon', 'Leaman'].includes(tab) ||
    activeGroup !== undefined

  // Compteur de non-lus par onglet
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

  const activeGroupColors = activeGroup?.colors || []
  const activeGroupGradient = getRoomGradient(
    activeGroupColors,
    activeGroup?.color || 'var(--color-teal-dark)'
  )
  const activeGroupText = getRoomTextColor(activeGroupColors)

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
        {orderedTabs.map((t) => {
          const count = unreadCounts[t] || 0
          const showBadge = count > 0 && tab !== t
          const grp = myGroups.find((g) => g.label === t)
          const isCustomGroup = !!grp
          const isDirect = t === 'Direct'

          // Style spécial rouge pour Direct
          let style = undefined
          if (isDirect) {
            style = {
              background:
                tab === t
                  ? 'linear-gradient(120deg, #8f0e2e, #6e0a22)'
                  : 'linear-gradient(120deg, var(--color-crimson), var(--color-crimson-dark))',
              color: '#fff',
              borderColor: 'var(--color-crimson-dark)',
              boxShadow: isLive ? '0 0 0 3px rgba(179,18,58,0.3)' : '0 2px 8px rgba(179,18,58,0.35)'
            }
          } else if (isCustomGroup && tab !== t) {
            style = { borderColor: grp.color || 'var(--color-gold)' }
          }

          return (
            <button
              key={t}
              className={tab === t ? 'tab active' : 'tab'}
              onClick={() => setTab(t)}
              style={style}
            >
              {isCustomGroup && (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: grp.color || 'var(--color-teal)',
                    display: 'inline-block',
                    flexShrink: 0,
                    boxShadow: tab === t ? '0 0 0 1.5px rgba(255,255,255,0.85)' : 'none'
                  }}
                />
              )}
              {isDirect && isLive ? '🔴 ' : ''}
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
            <div style={{ padding: '12px 16px 0' }}>
              <div
                style={{
                  background: activeGroupGradient,
                  padding: '12px 16px',
                  borderRadius: 14,
                  boxShadow: '0 4px 12px rgba(0,0,0,0.12)'
                }}
              >
                <h2
                  style={{
                    color: activeGroupText,
                    fontSize: 18,
                    margin: 0,
                    textShadow:
                      activeGroupText === '#ffffff'
                        ? '0 1px 2px rgba(0,0,0,0.3)'
                        : 'none'
                  }}
                >
                  {activeGroup.label}
                </h2>
                <p
                  style={{
                    margin: '4px 0 0 0',
                    fontSize: 12,
                    color:
                      activeGroupText === '#ffffff'
                        ? 'rgba(255,255,255,0.85)'
                        : 'rgba(0,0,0,0.65)'
                  }}
                >
                  Seuls les membres de ce groupe peuvent voir ces messages.
                </p>
              </div>
            </div>

            <div style={{ flex: 1, overflow: 'hidden' }}>
              <PostFeed
                key={activeGroup.path}
                basePath={`groupes/${activeGroup.path}`}
                isBadgeGroup={activeGroup.path.startsWith('badge-')}
                roomColors={activeGroupColors}
              />
            </div>

            <PostComposer
              basePath={`groupes/${activeGroup.path}`}
              defaultDurationHours={168}
              roomColors={activeGroupColors}
            />
          </div>
        )}
      </main>
    </div>
  )
}