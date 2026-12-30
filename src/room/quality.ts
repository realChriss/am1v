// scale: hall vs canvas size. pixels: canvas cap. cost: measured GPU frame time vs the lite shader at full scale
export const TIERS = [
  { scale: 1, pixels: 2_100_000, lite: false, cost: 1.15 },
  { scale: 0.8, pixels: 2_100_000, lite: false, cost: 0.8 },
  { scale: 0.75, pixels: 2_100_000, lite: true, cost: 0.65 },
  { scale: 0.6, pixels: 1_500_000, lite: true, cost: 0.35 },
  { scale: 0.48, pixels: 1_500_000, lite: true, cost: 0.27 },
]
const BOTTOM = TIERS.length - 1

const FRAME_60 = 1000 / 60
const FRAME_30 = 1000 / 30
const WINDOW_FRAMES = 24
const WINDOW_MS = 500
const SETTLE_FRAMES = 8
const SLOW = 1.15
const SEVERE = 1.5
const REST = 12
const HEADROOM = 0.6
const HOPELESS_MS = 66
const DOOMED = 6

export function createQuality(fixed: number | null = null) {
  let tier = fixed ?? 2
  let period = FRAME_60
  let full = 0
  let capped = false
  let hopeless = false
  let doomed = 0
  let uncapped = 0
  let blamed = false
  let climbed = false
  let fell: { tier: number; mean: number } | null = null
  const failures = TIERS.map(() => 0)

  let sum = 0
  let worst = 0
  let frames = 0
  let settle = SETTLE_FRAMES
  let strikes = 0
  let good = 0

  const restart = (skip: number) => {
    sum = 0
    worst = 0
    frames = 0
    settle = skip
  }
  const move = (to: number) => {
    climbed = to < tier
    tier = to
    strikes = 0
    good = 0
    restart(SETTLE_FRAMES)
    return true
  }

  return {
    tier: () => tier,
    hopeless: () => hopeless,

    interval() {
      const goal = capped ? FRAME_30 : fixed === null && TIERS[tier].lite ? FRAME_60 : 0
      return period * (Math.floor((goal * 1.02) / period) - 0.5)
    },

    // trial: ms for one lite frame of `megapixels`
    start(idle: number[], trial: number, megapixels: number, canvasMegapixels: number) {
      const seen = idle.filter((ms) => ms > 3).sort((a, b) => a - b)
      if (seen.length >= 8) period = Math.min(FRAME_30, seen[seen.length >> 2])
      if (fixed !== null) return
      full = (trial / megapixels) * canvasMegapixels
      const fits = TIERS.findIndex((t) => full * t.cost <= Math.max(period, FRAME_60) * HEADROOM)
      tier = fits < 0 ? BOTTOM : fits
      hopeless = full * TIERS[BOTTOM].cost > HOPELESS_MS * 3
      restart(SETTLE_FRAMES)
    },

    record(ms: number) {
      if (fixed !== null) return false
      if (ms > 1000) restart(SETTLE_FRAMES)
      else if (settle > 0) settle -= 1
      else {
        sum += ms
        worst = Math.max(worst, ms)
        frames += 1
      }
      if (frames < 4 || (frames < WINDOW_FRAMES && sum < WINDOW_MS)) return false

      const mean = (sum - worst) / (frames - 1)
      restart(0)
      if (!capped && mean < period * 0.8) period = mean
      const goal = capped ? FRAME_30 : Math.max(period, FRAME_60)
      if (mean <= goal * SLOW) {
        good += 1
        strikes = 0
        doomed = 0
        return false
      }
      good = 0
      strikes += 1
      if (mean < goal * SEVERE && strikes < 2) return false
      strikes = 0

      if (tier < BOTTOM) {
        fell ??= { tier, mean }
        failures[tier] += climbed ? 2 : 1
        const afford = (TIERS[tier].cost * goal) / mean
        let to = tier + 1
        while (to < BOTTOM && TIERS[to].cost > afford) to += 1
        return move(to)
      }
      if (fell && !blamed && mean > fell.mean * 0.9) {
        // less work changed nothing: the GPU is not the limit (throttled display or busy CPU)
        blamed = true
        period = Math.min(mean, 50)
        return move(fell.tier)
      }
      doomed = capped && mean > HOPELESS_MS ? doomed + 1 : 0
      hopeless = doomed >= DOOMED
      if (!capped) restart(SETTLE_FRAMES)
      capped = true
      return false
    },

    climb() {
      if (capped && good >= REST && uncapped < 2) {
        uncapped += 1
        capped = false
        good = 0
        restart(SETTLE_FRAMES)
        return false
      }
      if (fixed !== null || capped || tier === 0 || good < REST || failures[tier - 1] > 1) return false
      if (full * TIERS[tier - 1].cost > Math.max(period, FRAME_60)) return false
      return move(tier - 1)
    },
  }
}
