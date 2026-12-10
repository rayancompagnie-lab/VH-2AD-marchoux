import { useAuth } from '../context/AuthContext'
import PostComposer from './PostComposer'
import PostFeed from './PostFeed'

export default function GroupBoard({ groupPath, title }) {
  const basePath = `groupes/${groupPath}`
  const isBadgeGroup = groupPath.startsWith('badge-')

  return (
    <div className="group-board">
      <h2>{title}</h2>
      <p className="muted-small" style={{ marginBottom: 12 }}>
        {isBadgeGroup 
          ? "Espace de discussion privé du badge. Seuls les membres ayant ce badge et les admins peuvent le voir." 
          : "Visible uniquement par les membres de ce groupe et les admins."}
      </p>

      <PostComposer 
        basePath={basePath} 
        defaultDurationHours={168} 
      />
      
      <PostFeed 
        basePath={basePath} 
        isBadgeGroup={isBadgeGroup} 
      />
    </div>
  )
}