export function compactPesos(value) {
  if (value == null) return '—'
  const absolute = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (absolute >= 1e9) return sign + '₱' + (absolute / 1e9).toLocaleString('en-PH', { maximumFractionDigits: 2 }) + 'B'
  if (absolute >= 1e6) return sign + '₱' + (absolute / 1e6).toLocaleString('en-PH', { maximumFractionDigits: 1 }) + 'M'
  return value.toLocaleString('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 })
}
