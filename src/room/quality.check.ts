import { createQuality, TIERS } from './quality'

type Machine = { full: number; period: number; floor?: number }

// full: GPU ms for a lite frame at full scale
function play(q: ReturnType<typeof createQuality>, m: Machine, seconds: number, climbEvery = 0) {
  let left = seconds * 1000
  let next = climbEvery * 1000
  const tiers = [q.tier()]
  const recent: number[] = []
  let debt = 0
  while (left > 0) {
    const work = Math.max(m.full * TIERS[q.tier()].cost, m.floor ?? 0)
    debt += work
    let ms = 0
    do ms += m.period
    while (ms < debt - 0.01 || ms < q.interval())
    debt = Math.max(0, debt - ms)
    left -= ms
    next -= ms
    recent.push(ms)
    if (climbEvery && next <= 0) {
      next = climbEvery * 1000
      q.climb()
    }
    q.record(ms)
    if (q.tier() !== tiers.at(-1)) tiers.push(q.tier())
  }
  const tail = recent.slice(-60)
  return { tiers, ms: tail.reduce((a, b) => a + b) / tail.length }
}

const begin = (m: Machine, trial = m.full) => {
  const q = createQuality()
  q.start(Array.from({ length: 20 }, () => m.period), trial / 4, 0.5, 2)
  return q
}
function check(ok: boolean, what: string, got: unknown) {
  if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`)
}

let m: Machine = { full: 2, period: 1000 / 60 }
let q = begin(m)
let r = play(q, m, 60, 10)
check(r.tiers.join() === '0', 'a strong machine stays at the top', r)

m = { full: 26, period: 1000 / 60 }
q = begin(m)
check(q.tier() === 3, 'the trial picks a tier that fits', q.tier())
r = play(q, m, 120, 6)
check(r.ms < 18 && r.tiers.join() === '3', 'a weak laptop holds 60 and is left alone', r)

m = { full: 13, period: 1000 / 60 }
q = begin(m)
r = play(q, m, 120, 6)
check(r.ms < 18 && r.tiers.length <= 5, 'a middling one tries one tier up and settles', r)

m = { full: 40, period: 1000 / 60 }
q = begin(m, 4)
r = play(q, m, 4)
check(r.ms < 18 && r.tiers.length <= 3, 'a wrong trial is corrected in a few steps', r)

m = { full: 100, period: 1000 / 60 }
q = begin(m)
r = play(q, m, 10)
check(Math.abs(r.ms - 33.3) < 1, 'too slow for 60: a steady 30', r)

for (const period of [20, 1000 / 75, 1000 / 90, 1000 / 144]) {
  m = { full: 3, period }
  q = begin(m)
  r = play(q, m, 20, 5)
  check(r.tiers.join() === '0', `${(1000 / period).toFixed()} Hz is not slow`, r)
}
m = { full: 26, period: 1000 / 120 }
q = begin(m)
r = play(q, m, 20)
check(Math.abs(r.ms - 16.7) < 1, 'lite tiers run at an even 60 on a 120 Hz screen', r)

q = begin({ full: 3, period: 1000 / 60 })
r = play(q, { full: 3, period: 1000 / 30 }, 20)
check(r.tiers.at(-1) === 0 && r.tiers.length <= 4, 'a display throttled later is recognised, quality comes back', r)
r = play(q, { full: 3, period: 1000 / 60 }, 5)
check(r.tiers.at(-1) === 0 && r.ms < 17, 'and so is its return to 60', r)

q = begin({ full: 900, period: 1000 / 60 })
check(q.hopeless(), 'software rendering is given up on at once', q.tier())

m = { full: 26, period: 1000 / 60 }
q = begin(m)
play(q, { ...m, floor: 120 }, 3)
check(!q.hopeless(), 'a busy spell does not cost the hall', q.tier())
r = play(q, m, 60, 6)
check(r.ms < 18 && !q.hopeless(), 'and 60 comes back after it', r)
play(q, { ...m, floor: 120 }, 15)
check(q.hopeless(), 'a lasting slideshow is given up on', q.tier())

q = createQuality(1)
r = play(q, { full: 90, period: 1000 / 60 }, 5, 1)
check(r.tiers.join() === '1', '?q pins the tier', r)

console.log('quality: ok')
