/** 83 seconds as "1:23". */
export function clock(seconds: number): string {
  const s = Math.floor(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** A playing speed as the change from the original tempo: 1.032 is "+3.2%". */
export function percent(rate: number): string {
  const change = Math.round((rate - 1) * 1000) / 10
  return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`
}
