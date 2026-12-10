import { PREMIUM_WHATSAPP, toWhatsappLink } from '../utils/whatsapp'

export default function PremiumBadge({ show, canRequest, name, isPatriarche }) {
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
  // Si ce n'est pas premium, on peut quand même afficher le badge patriarche si demandé
  if (isPatriarche) {
    return <span className="badge-pill" style={{ background: 'var(--color-gold)', color: 'var(--color-teal-dark)' }}>👑 Patriarche</span>
  }
  return null
}