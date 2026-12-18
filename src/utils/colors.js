export function normalizeColors(colors) {
  if (!colors) return []
  if (Array.isArray(colors)) {
    return colors
      .filter((c) => typeof c === 'string' && c.trim())
      .map((c) => c.trim())
  }
  if (typeof colors === 'object') {
    return Object.values(colors)
      .filter((c) => typeof c === 'string' && c.trim())
      .map((c) => c.trim())
  }
  if (typeof colors === 'string' && colors.trim()) {
    return [colors.trim()]
  }
  return []
}

export function getRoomGradient(colors, fallback = 'var(--color-teal-dark)') {
  const valid = normalizeColors(colors)
  if (valid.length === 0) return fallback
  if (valid.length === 1) return valid[0]
  return `linear-gradient(120deg, ${valid[0]}, ${valid[1]})`
}

export function getRoomTextColor(colors) {
  const valid = normalizeColors(colors)
  if (valid.length === 0) return '#ffffff'
  const c = valid[0]
  if (!c.startsWith('#')) return '#ffffff'

  let hex = c.slice(1)
  if (hex.length === 3) {
    hex = hex.split('').map((x) => x + x).join('')
  }
  if (hex.length !== 6) return '#ffffff'

  const r = parseInt(hex.slice(0, 2), 16)
  const g = parseInt(hex.slice(2, 4), 16)
  const b = parseInt(hex.slice(4, 6), 16)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000

  return yiq > 180 ? '#1a1a1a' : '#ffffff'
}