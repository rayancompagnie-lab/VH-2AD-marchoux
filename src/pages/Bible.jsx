import { useEffect, useState } from 'react'
import { loadBook } from '../utils/bibleStorage'
import { getBooksByTestament, getBookLabel } from '../utils/bibleBooks'
import BibleDailyPlan from '../components/BibleDailyPlan'
import { useAuth } from '../context/AuthContext'
import { ref, update, onValue } from 'firebase/database'
import { db } from '../firebase'

const MAIN_TABS = [
  { key: 'lsg', label: 'Louis Segond (FR)', langue: 'fr', slug: 'lsg' },
  { key: 'kjv', label: 'King James (EN)', langue: 'en', slug: 'kjv' },
  { key: 'quotidien', label: 'Lecture quotidienne', langue: 'fr', slug: 'lsg' }
]

const TESTAMENTS = [
  { key: 'OT', label: 'Ancien Testament' },
  { key: 'NT', label: 'Nouveau Testament' }
]

const COULEURS = ['#f1dfa0', '#a0e5f1', '#f1a0c3', '#bcf1a0']

export default function Bible() {
  const { user } = useAuth()

  // 3 options principales : lsg | kjv | quotidien
  const [mainTab, setMainTab] = useState('lsg')
  const [testament, setTestament] = useState('OT')

  const [selectedBook, setSelectedBook] = useState(null)
  const [chapter, setChapter] = useState(1)
  const [chapterData, setChapterData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Surlignage
  const [highlights, setHighlights] = useState({})
  const [menuSelection, setMenuSelection] = useState(null)

  const currentTab = MAIN_TABS.find((t) => t.key === mainTab) || MAIN_TABS[0]
  const langue = currentTab.langue
  const versionSlug = currentTab.slug

  const booksOfTab = getBooksByTestament(testament, langue)

  // Charger les surlignages de l'utilisateur
  useEffect(() => {
    if (!user?.uid) return
    const unsub = onValue(ref(db, `users/${user.uid}/highlights`), (snap) => {
      setHighlights(snap.val() || {})
    })
    return unsub
  }, [user])

  async function openBook(bookCode, initialChapter = 1) {
    setLoading(true)
    setError('')
    try {
      const book = await loadBook(langue, versionSlug, bookCode)
      setSelectedBook(book)
      const safeChapter = Math.min(Math.max(1, initialChapter), book.chapters?.length || 1)
      setChapter(safeChapter)
      setChapterData(book.chapters?.[safeChapter - 1] || null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  function goToChapter(num) {
    if (!selectedBook) return
    const ch = selectedBook.chapters?.[num - 1] || null
    setChapter(num)
    setChapterData(ch)
    setMenuSelection(null)
  }

  function fermerLecture() {
    setSelectedBook(null)
    setChapterData(null)
    setMenuSelection(null)
  }

  function changeMainTab(key) {
    setMainTab(key)
    setSelectedBook(null)
    setChapterData(null)
    setMenuSelection(null)
  }

  async function surlignerVerset(verseNum, couleur) {
    if (!user?.uid || !selectedBook) return
    const key = `${selectedBook.book}_${chapter}_${verseNum}`
    if (highlights[key] === couleur) {
      await update(ref(db, `users/${user.uid}/highlights`), { [key]: null })
    } else {
      await update(ref(db, `users/${user.uid}/highlights`), { [key]: couleur })
    }
    setMenuSelection(null)
  }

  async function copierVerset(texte) {
    try {
      await navigator.clipboard.writeText(texte)
      alert('Verset copié !')
      setMenuSelection(null)
    } catch (err) {
      alert('Impossible de copier')
    }
  }

  // ─── VUE LECTURE D'UN CHAPITRE ───
  if (selectedBook) {
    const totalChapitres = selectedBook.chapters?.length || 1
    const verses = chapterData?.verses || []

    return (
      <div className="bible-reader" style={{ paddingBottom: 80 }}>
        <button className="bible-back" onClick={fermerLecture}>
          ← Retour aux livres
        </button>

        <h2>{getBookLabel(selectedBook.book, langue)}</h2>

        <div className="bible-nav">
          <button disabled={chapter <= 1} onClick={() => goToChapter(chapter - 1)}>
            ← Précédent
          </button>
          <select value={chapter} onChange={(e) => goToChapter(Number(e.target.value))}>
            {Array.from({ length: totalChapitres }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Chapitre {n}
              </option>
            ))}
          </select>
          <button disabled={chapter >= totalChapitres} onClick={() => goToChapter(chapter + 1)}>
            Suivant →
          </button>
        </div>

        {error && <p className="error">{error}</p>}

        {chapterData && (
          <div className="bible-chapter">
            <h3>Chapitre {chapter}</h3>
            <div className="bible-verses">
              {verses.length === 0 && <p>Aucun verset trouvé.</p>}

              {verses.map((v) => {
                const key = `${selectedBook.book}_${chapter}_${v.number}`
                const bgColor = highlights[key] || 'transparent'
                const fullText = `${v.number} ${v.text}`

                return (
                  <p
                    key={v.number}
                    className="bible-verse"
                    onClick={() => setMenuSelection({ num: v.number, text: fullText })}
                    style={{
                      cursor: 'pointer',
                      backgroundColor: bgColor,
                      padding: '4px 8px',
                      borderRadius: 6,
                      transition: 'background-color 0.2s'
                    }}
                  >
                    <sup>{v.number}</sup> {v.text}
                  </p>
                )
              })}
            </div>
          </div>
        )}

        {menuSelection && (
          <div
            style={{
              position: 'fixed',
              bottom: 20,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'white',
              padding: '12px 20px',
              borderRadius: 30,
              boxShadow: '0 4px 20px rgba(0,0,0,0.2)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              zIndex: 100
            }}
          >
            <span style={{ fontWeight: 'bold', color: 'var(--color-teal-dark)' }}>
              Verset {menuSelection.num}
            </span>

            <div style={{ display: 'flex', gap: 6 }}>
              {COULEURS.map((c) => (
                <button
                  key={c}
                  onClick={() => surlignerVerset(menuSelection.num, c)}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: c,
                    border: '1px solid #ddd',
                    cursor: 'pointer'
                  }}
                />
              ))}
            </div>

            <button
              onClick={() => copierVerset(menuSelection.text)}
              style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }}
              title="Copier"
            >
              📋
            </button>

            <button
              onClick={() => setMenuSelection(null)}
              style={{ background: 'none', border: 'none', color: '#999', fontSize: 20, cursor: 'pointer' }}
            >
              ✕
            </button>
          </div>
        )}
      </div>
    )
  }

  // ─── VUE PRINCIPALE : 3 BOUTONS DE BASE ───
  return (
    <div className="bible-page">
      <h2>📖 Bible</h2>

      {/* 3 choix principaux avec les couleurs de l'app */}
      <div className="bible-main-tabs">
        {MAIN_TABS.map((t) => (
          <button
            key={t.key}
            className={mainTab === t.key ? 'bible-main-tab active' : 'bible-main-tab'}
            onClick={() => changeMainTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading && <p>Chargement...</p>}

      {/* Si Lecture quotidienne choisie */}
      {mainTab === 'quotidien' && (
        <BibleDailyPlan
          books={[...getBooksByTestament('OT', 'fr'), ...getBooksByTestament('NT', 'fr')]}
          onOpenChapter={(book, chapitre) => {
            openBook(book.code, chapitre)
          }}
        />
      )}

      {/* Si Louis Segond ou King James choisi */}
      {mainTab !== 'quotidien' && (
        <>
          <div className="bible-subtabs">
            {TESTAMENTS.map((t) => (
              <button
                key={t.key}
                className={testament === t.key ? 'bible-subtab active' : 'bible-subtab'}
                onClick={() => setTestament(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="bible-books">
            {booksOfTab.map((b) => (
              <button key={b.code} className="bible-book" onClick={() => openBook(b.code)}>
                {b.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}