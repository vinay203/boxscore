export interface PlayerStats {
  key: string
  name: string
  poolId?: string
  matches: number
  batting: {
    innings: number
    notOuts: number
    runs: number
    balls: number
    fours: number
    sixes: number
    highScore: number
    highScoreNotOut: boolean
    fifties: number
    hundreds: number
    average: number | null
    strikeRate: number | null
  }
  bowling: {
    innings: number
    legalBalls: number
    oversDisplay: string
    runs: number
    wickets: number
    maidens: number
    wides: number
    noBalls: number
    bouncers: number
    best: { wickets: number; runs: number } | null
    economy: number | null
    average: number | null
    strikeRate: number | null
    threeWickets: number
  }
  fielding: { catches: number; stumpings: number; runOuts: number }
  potm: number
}

export interface CapEntry {
  key: string
  name: string
  value: number
  detail: string
}

export interface StatsResult {
  players: PlayerStats[]
  orange: CapEntry | null
  purple: CapEntry | null
  days: string[]
}
