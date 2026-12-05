import { defaultRules } from './types'

export type RulePresetName = 'standard' | 'gully' | 'custom'

export interface RulePreset {
  freeHitAfterNoBall: boolean
  freeHitAfterWide: boolean
  wideRuns: number
  noBallRuns: number
  bouncersPerOver: number
  bouncerOverLimitIsNoBall: boolean
  maxOversPerBowler: number
  lastManStands: boolean
}

export const RULE_PRESETS: Record<Exclude<RulePresetName, 'custom'>, RulePreset> = {
  standard: {
    freeHitAfterNoBall: true,
    freeHitAfterWide: false,
    wideRuns: 1,
    noBallRuns: 1,
    bouncersPerOver: 2,
    bouncerOverLimitIsNoBall: false,
    maxOversPerBowler: 0,
    lastManStands: false,
  },
  gully: {
    freeHitAfterNoBall: false,
    freeHitAfterWide: false,
    wideRuns: 1,
    noBallRuns: 1,
    bouncersPerOver: 0,
    bouncerOverLimitIsNoBall: false,
    maxOversPerBowler: 0,
    lastManStands: false,
  },
}

type PresetValues = Partial<RulePreset>

function matchesPreset(rules: PresetValues, preset: RulePreset): boolean {
  return (Object.keys(preset) as (keyof RulePreset)[]).every((key) =>
    (rules[key] ?? defaultRules[key]) === preset[key],
  )
}

export function detectPreset(rules: PresetValues): RulePresetName {
  if (matchesPreset(rules, RULE_PRESETS.standard)) return 'standard'
  if (matchesPreset(rules, RULE_PRESETS.gully)) return 'gully'
  return 'custom'
}
