import { PREMIUM_WHATSAPP, toWhatsappLink } from '../utils/whatsapp'

export default function PremiumBadge({ show, canRequest, name, roleTitre }) {
  if (show) return <span className="premium-badge">⭐ Premium</span>
  if (canRequest) {
    return (
      <a
        className="premium-request-badge"
        href={toWhatsappLink(
          PREMIUM_WHATSAPP,
          `Bonjour, je souhaite passer au mode Premium sur Vases d'Honneur (compte : ${name || ''}).`
        )}
        target="_blank"
        rel="noreferrer"
        title="Devenir Premium"
      >
        ● Devenir Premium
      </a>
    )
  }
  // Juste le texte, sans emoji
  if (roleTitre) {
    return (
      <span className="badge-pill" style={{ background: roleTitre.color, color: 'white' }}>
        {roleTitre.label}
      </span>
    )
  }
  return null
}