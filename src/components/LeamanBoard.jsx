import PostComposer from './PostComposer'
import PostFeed from './PostFeed'

export default function LeamanBoard() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', flex: 1 }}>
      <div style={{ padding: '16px 16px 0' }}>
        <h2 style={{ color: '#b3123a', fontSize: 18, marginBottom: 4 }}>🌸 Leaman</h2>
        <p className="muted-small" style={{ marginBottom: 12 }}>L'espace des femmes de Vases d'Honneur</p>
      </div>
      
      {/* Le chat utilise maintenant exactement la même structure que les autres */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <PostFeed basePath="groupes/leaman" isBadgeGroup={false} />
      </div>
      
      <PostComposer basePath="groupes/leaman" defaultDurationHours={168} />
    </div>
  )
}