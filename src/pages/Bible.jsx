import { useEffect, useState } from 'react'
import { loadBook } from '../utils/bibleStorage'
import { getBooksByTestament, getBookLabel } from '../utils/bibleBooks'
import BibleDailyPlan from '../components/BibleDailyPlan'
import { useAuth } from '../context/AuthContext'
import { ref, update, onValue } from 'firebase/database'
import { db } from '../firebase'

const VERSIONS = [
  { langue: 'fr', slug: 'lsg', label: 'Louis Segond (FR)' },
  { langue: 'en', slug: 'kjv', label: 'King James Version (EN)' }
]

const SOUS_ONGLETS = [
  { key: 'ancien', label: 'Ancien Testament', testament: 'OT' },
  { key: 'nouveau', label: 'Nouveau Testament', testament: 'NT' },
  { key: 'quotidien', label: 'Lecture quotidienne', testament: null }
]

const COULEURS = ['#f1dfa0', '#a0e5f1', '#f1a0c3', '#bcf1a0'] // Jaune, Bleu, Rose, Vert clair

export default function Bible() {
  const { user } = useAuth()
  const [versionIdx, setVersionIdx] = useState(0)
  const [sousOnglet, setSousOnglet] = useState('ancien')
  const [selectedBook, setSelectedBook] = useState(null)
  const [chapter, setChapter] = useState(1)
  const [chapterData, setChapterData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  // Gestion des surlignages
  const [highlights, setHighlights] = useState({})
  const [menuSelection, setMenuSelection] = useState(null) // { verseNum: 1, text: '...' }

  const version = VERSIONS[versionIdx]
  const langue = version.langue

  const booksOfTab = SOUS_ONGLETS.find((s) => s.key === sousOnglet)?.testament
    ? getBooksByTestament(SOUS_ONGLETS.find((s) => s.key === sousOnglet).testament, langue)
    : []

  // Charger les surlignages de l'utilisateur
  useEffect(() => {
    if (!user?.uid) return
    const unsub = onValue(ref(db, `users/${user.uid}/highlights`), (snap) => {
      setHighlights(snap.val() || {})
    })
    return unsub
  }, [user])

  async function openBook(bookCode) {
    setLoading(true)
    setError('')
    try {
      const book = await loadBook(langue, version.slug, bookCode)
      setSelectedBook(book)
      setChapter(1)
      setChapterData(book.chapters?.[0] || null)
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
    setMenuSelection(null) // Fermer le menu si on change de chapitre
  }

  function fermerLecture() {
    setSelectedBook(null)
    setChapterData(null)
    setMenuSelection(null)
  }

  function changeVersion(idx) {
    setVersionIdx(idx)
    setSelectedBook(null)
    setChapterData(null)
  }

  // Marquer un verset avec une couleur
  async function surlignerVerset(verseNum, couleur) {
    if (!user?.uid || !selectedBook) return
    const key = `${selectedBook.book}_${chapter}_${verseNum}`
    
    // Si on reclique sur la même couleur, on l'enlève
    if (highlights[key] === couleur) {
      await update(ref(db, `users/${user.uid}/highlights`), { [key]: null })
    } else {
      await update(ref(db, `users/${user.uid}/highlights`), { [key]: couleur })
    }
    setMenuSelection(null)
  }

  // Copier le verset
  async function copierVerset(texte) {
    try {
      await navigator.clipboard.writeText(texte)
      alert("Verset copié !")
      setMenuSelection(null)
    } catch (err) {
      alert("Impossible de copier")
    }
  }

  if (selectedBook) {
    const totalChapitres = selectedBook.chapters?.length || 1
    const verses = chapterData?.verses || []

    return (
      <div className="bible-reader" style={{ paddingBottom: 80 }}>
        <button className="bible-back" onClick={fermerLecture}>← Retour aux livres</button>

        <h2>{getBookLabel(selectedBook.book, langue)}</h2>

        <div className="bible-nav">
          <button disabled={chapter <= 1} onClick={() => goToChapter(chapter - 1)}>← Précédent</button>
          <select value={chapter} onChange={(e) => goToChapter(Number(e.target.value))}>
            {Array.from({ length: totalChapitres }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>Chapitre {n}</option>
            ))}
          </select>
          <button disabled={chapter >= totalChapitres} onClick={() => goToChapter(chapter + 1)}>Suivant →</button>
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

        {/* ✨ MENU FLOTTANT DE SÉLECTION ✨ */}
        {menuSelection && (
          <div style={{
            position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)',
            background: 'white', padding: '12px 20px', borderRadius: 30, boxShadow: '0 4px 20px rgba(0,0,0,0.2)',
            display: 'flex', alignItems: 'center', gap: 12, zIndex: 100
          }}>
            <span style={{ fontWeight: 'bold', color: 'var(--color-teal-dark)' }}>Verset {menuSelection.num}</span>
            
            {/* Couleurs */}
            <div style={{ display: 'flex', gap: 6 }}>
              {COULEURS.map(c => (
                <button 
                  key={c} 
                  onClick={() => surlignerVerset(menuSelection.num, c)}
                  style={{ width: 24, height: 24, borderRadius: '50%', background: c, border: '1px solid #ddd', cursor: 'pointer' }}
                />
              ))}
            </div>

            {/* Bouton Copier */}
            <button onClick={() => copierVerset(menuSelection.text)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer' }} title="Copier">
              📋
            </button>
            
            {/* Fermer */}
            <button onClick={() => setMenuSelection(null)} style={{ background: 'none', border: 'none', color: '#999', fontSize: 20, cursor: 'pointer' }}>
              ✕
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="bible-page">
      <h2>📖 Bible</h2>

      <div className="bible-versions">
        {VERSIONS.map((v, i) => (
          <button key={v.slug} className={i === versionIdx ? 'bible-version active' : 'bible-version'} onClick={() => changeVersion(i)}>
            {v.label}
          </button>
        ))}
      </div>

      <div className="bible-subtabs">
        {SOUS_ONGLETS.map((s) => (
          <button key={s.key} className={sousOnglet === s.key ? 'bible-subtab active' : 'bible-subtab'} onClick={() => setSousOnglet(s.key)}>
            {s.label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading && <p>Chargement...</p>}

      {sousOnglet === 'quotidien' && (
        <BibleDailyPlan
          books={[...getBooksByTestament('OT', langue), ...getBooksByTestament('NT', langue)]}
          onOpenChapter={(book, chapitre) => {
            openBook(book.code).then(() => setTimeout(() => goToChapter(chapitre), 100))
          }}
        />
      )}

      {sousOnglet !== 'quotidien' && (
        <div className="bible-books">
          {booksOfTab.map((b) => (
            <button key={b.code} className="bible-book" onClick={() => openBook(b.code)}>
              {b.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}