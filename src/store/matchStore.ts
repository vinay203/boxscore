import { create } from 'zustand'
import {
  deriveForInnings,
  getCurrentOverBouncers,
  getBowlerQuotas,
  getBowlingCapacityError,
  validateBallInput,
  formatScore,
  getInningsSummary,
  getMatchResultFromState,
  getPlayerOfTheMatch,
  isPlayerInvolved,
  syncInnings,
  RULE_PRESETS,
  isTiedMatch,
  buildSuperOverDraft,
} from '../engine'
import type { BallInput, BallValidationContext } from '../engine/validation'
import type { DeliveryKind, InningsEvent, Wicket } from '../engine/types'
import type {
  CompletedMatchSummary,
  ExtraType,
  Innings,
  Match,
  MatchState,
  MatchStatus,
  PoolPlayer,
  PlayerRole,
  SavedTeam,
  Screen,
  Team,
  WicketType,
} from '../types'
import {
  clearCurrentMatch,
  clearMatchHistory,
  deleteFromHistory,
  hasResumableMatch,
  loadCurrentMatch,
  loadMatchHistory,
  saveCurrentMatch,
  saveMatchHistory,
  saveToHistory,
  loadPlayerPool,
  savePlayerPool,
  loadSavedTeams,
  saveSavedTeams,
} from './persistence'
import { generateId } from '../utils/cricket'
import { buildBackup, mergeBackup, parseBackup } from './backup'
import { DEFAULT_APP_SETTINGS, loadSettings, normalizeSettings, saveSettings, setHapticsEnabled, type AppSettings } from '../settings/settings'
import { applyTheme, resolveTheme, type ThemeDocument } from '../settings/theme'
import { buildLiveSnapshot } from '../live/snapshot'
import { publishSnapshot, deleteLive } from '../live/client'
import { buildLiveUrl, generateToken } from '../live/link'

export interface SetupDraft {
  title: string
  overs: number
  wicketLimit: number
  playersPerTeam: number
  team1Name: string
  team1Players: string[]
  team1Roles: (PlayerRole | null)[]
  team2Name: string
  team2Players: string[]
  team2Roles: (PlayerRole | null)[]
  team1CaptainIndex: number | null
  team2CaptainIndex: number | null
  tossWinnerTeam: 1 | 2 | null
  tossChoice: 'bat' | 'field'
  jokerName: string
  jokerCanBat: boolean
  jokerCanBowl: boolean
  freeHitAfterNoBall: boolean
  freeHitAfterWide: boolean
  wideRuns: number
  noBallRuns: number
  lastManStands: boolean
  bouncersPerOver: number
  bouncerOverLimitIsNoBall: boolean
  maxOversPerBowler: number
  superOverOf?: string
  venue: string
  umpire: string
  scorer: string
  playedAt: string
}

type DeliveryInput = BallInput
type BallEvent = Extract<InningsEvent, { type: 'ball' }>
type NewBallEvent = Omit<BallEvent, 'id' | 'type'>

interface EventActionResult {
  ok: boolean
  error?: string
  notice?: string
}

function sparseBallInput(ball: Omit<BallEvent, 'type'>): BallInput {
  return {
    delivery: ball.delivery,
    ...(ball.bouncer ? { bouncer: true } : {}),
    ...(ball.batRuns !== 0 ? { batRuns: ball.batRuns } : {}),
    ...(ball.byeRuns !== 0 ? { byeRuns: ball.byeRuns } : {}),
    ...(ball.legByeRuns !== 0 ? { legByeRuns: ball.legByeRuns } : {}),
    ...(ball.wideExtraRuns !== 0 ? { wideExtraRuns: ball.wideExtraRuns } : {}),
    ...(ball.wicket ? { wicket: ball.wicket } : {}),
  }
}

interface AppStore extends MatchState {
  redoStack: InningsEvent[]
  screen: Screen
  setupStep: 1 | 2 | 3
  setupInitialStep: 1 | 2 | 3
  setupDraft: SetupDraft
  showScorecard: boolean
  showResumePrompt: boolean
  matchHistory: CompletedMatchSummary[]
  playerPool: PoolPlayer[]
  savedTeams: SavedTeam[]
  selectedHistoryMatchId: string | null
  liveShare: { id: string; token: string; startedAt: string; matchId: string } | null
  liveShareExpired: boolean
  livePublishStatus: { lastOkAt?: string; lastError?: string }
  settings: AppSettings

  setScreen: (screen: Screen) => void
  setSelectedHistoryMatchId: (id: string | null) => void
  deleteMatchFromHistory: (id: string) => void
  clearAllMatchHistory: () => void
  setSetupStep: (step: 1 | 2 | 3) => void
  setShowScorecard: (show: boolean) => void
  initApp: () => void
  updateSettings: (partial: Partial<AppSettings>) => void
  markBackupDone: () => void
  snoozeBackupReminder: (days?: number) => void
  startLiveShare: () => Promise<{ ok: boolean; url?: string; error?: string }>
  stopLiveShare: () => Promise<void>
  publishLive: () => Promise<void>
  exportHistoryBackup: () => string
  importHistoryBackup: (text: string) => { ok: boolean; added?: number; skipped?: number; playersAdded?: number; teamsAdded?: number; error?: string }
  addPoolPlayer: (name: string, role?: PlayerRole) => EventActionResult
  updatePoolPlayer: (id: string, changes: { name?: string; role?: PlayerRole }) => EventActionResult
  removePoolPlayer: (id: string) => EventActionResult
  saveTeamFromDraft: (teamNo: 1 | 2) => { ok: boolean; error?: string; updated?: boolean }
  applySavedTeamToDraft: (teamNo: 1 | 2, teamId: string) => void
  deleteSavedTeam: (teamId: string) => void
  createSavedTeam: (name: string, playerIds: string[], captainId?: string) => EventActionResult
  updateSavedTeam: (id: string, changes: { name?: string; playerIds?: string[]; captainId?: string | null }) => EventActionResult
  addPlayersFromHistory: () => { added: number }
  dismissResumePrompt: () => void
  resumeMatch: () => void
  resetToHome: () => void
  discardCurrentMatch: () => void
  hasResumableMatch: () => boolean
  updateSetupDraft: (partial: Partial<SetupDraft>) => void
  applyPresetToDraft: (name: 'standard' | 'gully') => void
  startNewMatch: () => void
  startSuperOver: (historyId: string) => EventActionResult
  startMatch: () => void
  recordRun: (runs: number) => void
  recordExtra: (type: ExtraType, runs?: number) => void
  recordDelivery: (input: {
    delivery: DeliveryKind
    bouncer?: boolean
    batRuns?: number
    byeRuns?: number
    legByeRuns?: number
    wideExtraRuns?: number
  }) => EventActionResult
  recordWicket: (
    wicketType: WicketType,
    outBatsmanId: string,
    newBatsmanId: string,
    opts?: {
      fielderId?: string
      delivery?: DeliveryKind
      batRuns?: number
      byeRuns?: number
      legByeRuns?: number
      wideExtraRuns?: number
      bouncer?: boolean
      outEnd?: Wicket['outEnd']
    },
  ) => EventActionResult
  recordPenalty: (runs: number) => EventActionResult
  recordDismissal: (kind: 'retiredOut' | 'timedOut', outBatsmanId: string, newBatsmanId: string) => EventActionResult
  selectBowler: (bowlerId: string) => EventActionResult
  cancelBowlerSelection: () => void
  selectOpeningBatsmen: (strikerId: string, nonStrikerId: string) => EventActionResult
  cancelBatsmanSelection: () => void
  retireBatsman: (isStriker: boolean, newBatsmanId: string) => EventActionResult
  updateLiveMatchNames: (
    team1Name: string,
    team1Players: string[],
    team2Name: string,
    team2Players: string[],
  ) => void
  undoLastBall: () => void
  redoLastBall: () => void
  deleteEvent: (eventId: string) => { ok: boolean; error?: string }
  reopenFinishedMatch: (historyId: string) => EventActionResult
  editEvent: (eventId: string, replacement: Omit<BallEvent, 'type'>) => EventActionResult
  insertEvent: (afterEventId: string | null, ball: NewBallEvent) => EventActionResult
  editOpeners: (strikerId: string, nonStrikerId: string) => EventActionResult
  startSecondInnings: () => void
  finishMatch: () => void
  swapBatsmen: () => EventActionResult
  endInningsEarly: () => void
  changeBowlerRequest: () => void
  addPlayer: (teamId: string, name: string) => EventActionResult
  removePlayer: (teamId: string, playerId: string) => EventActionResult
  updateMatchSettings: (settings: { overs?: number; wicketLimit?: number }) => EventActionResult
  updateJokerSettings: (settings: { canBat?: boolean; canBowl?: boolean }) => EventActionResult
  updateMatchRules: (settings: { freeHitAfterNoBall?: boolean; freeHitAfterWide?: boolean; wideRuns?: number; noBallRuns?: number; lastManStands?: boolean; bouncersPerOver?: number; bouncerOverLimitIsNoBall?: boolean; maxOversPerBowler?: number }) => EventActionResult
  updateMatchDetails: (details: { venue?: string; umpire?: string; scorer?: string; playedAt?: string }) => EventActionResult
  applyPresetToMatch: (name: 'standard' | 'gully') => EventActionResult
  setJoker: (name: string, canBat: boolean, canBowl: boolean) => EventActionResult
  removeJoker: () => EventActionResult
}

const defaultDraft = (): SetupDraft => ({
  title: '',
  overs: 6,
  wicketLimit: 3,
  playersPerTeam: 6,
  team1Name: '',
  team1Players: Array(6).fill(''),
  team1Roles: Array(6).fill(null),
  team2Name: '',
  team2Players: Array(6).fill(''),
  team2Roles: Array(6).fill(null),
  team1CaptainIndex: null,
  team2CaptainIndex: null,
  tossWinnerTeam: null,
  tossChoice: 'bat',
  jokerName: '',
  jokerCanBat: true,
  jokerCanBowl: true,
  freeHitAfterNoBall: true,
  freeHitAfterWide: false,
  wideRuns: 1,
  noBallRuns: 1,
  lastManStands: false,
  bouncersPerOver: 2,
  bouncerOverLimitIsNoBall: false,
  maxOversPerBowler: 0,
  venue: '', umpire: '', scorer: '', playedAt: new Date().toISOString(),
})

const LIVE_SHARE_KEY = 'boxscore_live_share'

function loadLiveShare(): AppStore['liveShare'] {
  try {
    const text = localStorage.getItem(LIVE_SHARE_KEY)
    if (!text) return null
    const value = JSON.parse(text) as { id?: unknown; token?: unknown; startedAt?: unknown; matchId?: unknown }
    return typeof value.id === 'string' && typeof value.token === 'string' && typeof value.matchId === 'string'
      ? { id: value.id, token: value.token, matchId: value.matchId, startedAt: typeof value.startedAt === 'string' ? value.startedAt : new Date().toISOString() }
      : null
  } catch { return null }
}

function saveLiveShare(value: AppStore['liveShare']): void {
  try {
    if (value) localStorage.setItem(LIVE_SHARE_KEY, JSON.stringify(value))
    else localStorage.removeItem(LIVE_SHARE_KEY)
  } catch { /* Live sharing should not prevent scoring. */ }
}

function getMatchId(match: Match | null): string | undefined {
  return match ? (match as Match & { id?: string }).id : undefined
}

function createTeam(name: string, playerNames: string[]): Team {
  return {
    id: generateId(),
    name: name.trim() || 'Team',
    players: playerNames.map((n, i) => ({
      id: generateId(),
      name: n.trim() || `Player ${i + 1}`,
    })),
  }
}

function sortPlayerPool(pool: PoolPlayer[]): PoolPlayer[] {
  return [...pool].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function findDuplicateTypedName(names: string[]): string | null {
  const seen = new Map<string, string>()
  for (const name of names) {
    const trimmed = name.trim()
    if (!trimmed) continue
    const key = trimmed.toLocaleLowerCase()
    const previous = seen.get(key)
    if (previous) return previous
    seen.set(key, trimmed)
  }
  return null
}

export function getNewHistoryPlayerNames(history: CompletedMatchSummary[], pool: PoolPlayer[]): string[] {
  const known = new Set(pool.map((player) => player.name.trim().toLocaleLowerCase()))
  const names: string[] = []
  for (const entry of history) {
    for (const team of [entry.match?.team1, entry.match?.team2]) {
      for (const player of team?.players ?? []) {
        const name = player.name.trim()
        const normalized = name.toLocaleLowerCase()
        if (!name || /^Player \d+$/i.test(name) || known.has(normalized)) continue
        known.add(normalized)
        names.push(name)
      }
    }
  }
  return names
}

function validateSavedTeam(
  name: string,
  playerIds: string[],
  captainId: string | undefined,
  pool: PoolPlayer[],
  teams: SavedTeam[],
  excludeId?: string,
): string | undefined {
  if (!name.trim()) return 'Team name cannot be empty'
  if (teams.some((team) => team.id !== excludeId && team.name.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase())) {
    return 'A team with that name already exists'
  }
  if (playerIds.length < 2) return 'A team needs at least 2 players'
  if (new Set(playerIds).size !== playerIds.length) return 'A team cannot contain duplicate players'
  if (playerIds.some((id) => !pool.some((player) => player.id === id))) return 'Every player must be in the saved player pool'
  if (captainId !== undefined && !playerIds.includes(captainId)) return 'Captain must be a player on this team'
  return undefined
}

function addOrFindPoolPlayer(name: string, pool: PoolPlayer[]): { player: PoolPlayer; pool: PoolPlayer[]; added: boolean } {
  const normalized = name.trim().toLocaleLowerCase()
  const existing = pool.find((player) => player.name.trim().toLocaleLowerCase() === normalized)
  if (existing) return { player: existing, pool, added: false }
  const player: PoolPlayer = { id: generateId(), name: name.trim(), createdAt: new Date().toISOString() }
  return { player, pool: sortPlayerPool([...pool, player]), added: true }
}

function attachPoolPlayers(team: Team, typedNames: string[], roles: (PlayerRole | null)[], pool: PoolPlayer[]) {
  let nextPool = pool
  let changed = false
  const linkedTeam: Team = {
    ...team,
    players: team.players.map((player, index) => {
      const typedName = typedNames[index]?.trim()
      if (!typedName) return player
      const linked = addOrFindPoolPlayer(typedName, nextPool)
      nextPool = linked.pool
      changed ||= linked.added
      let poolPlayer = linked.player
      const selectedRole = roles[index]
      if (selectedRole && selectedRole !== poolPlayer.role) {
        poolPlayer = { ...poolPlayer, role: selectedRole }
        nextPool = nextPool.map((candidate) => candidate.id === poolPlayer.id ? poolPlayer : candidate)
        changed = true
      }
      return { ...player, poolId: poolPlayer.id, ...(poolPlayer.role ? { role: poolPlayer.role } : {}) }
    }),
  }
  return { team: linkedTeam, pool: nextPool, changed }
}

function createInitialInnings(
  battingTeamId: string,
  bowlingTeamId: string,
  battingTeam: Team,
): Innings {
  return {
    battingTeamId,
    bowlingTeamId,
    currentBatsmanIds: [
      battingTeam.players[0]?.id || '',
      battingTeam.players[1]?.id || '',
    ],
    currentBowlerId: '',
    status: 'live',
    pendingBowlerSelection: true,
    pendingBatsmanSelection: true,
    events: [],
  }
}

function persist(state: MatchState): void {
  saveCurrentMatch(state)
}

function recomputeEventChange(
  match: Match,
  innings: Innings[],
  currentInningsIndex: number,
  events: InningsEvent[],
  restoreBowlerFromLastBall = true,
): { innings: Innings[]; matchStatus: MatchStatus } {
  const current = innings[currentInningsIndex]
  const interim: Innings = { ...current, events, status: 'live' }
  const synced = syncInnings(interim, match, innings, currentInningsIndex)
  const nextInnings = [...innings]
  nextInnings[currentInningsIndex] = synced
  const derived = deriveForInnings(match, nextInnings, currentInningsIndex)
  const lastBall = derived.balls.at(-1)
  nextInnings[currentInningsIndex] = restoreBowlerFromLastBall
    ? {
        ...synced,
        currentBowlerId: lastBall?.bowlerId ?? '',
        pendingBowlerSelection: derived.needsNewBowler || derived.balls.length === 0,
        status: derived.isComplete ? 'complete' : 'live',
      }
    : synced
  return {
    innings: nextInnings,
    matchStatus: derived.isComplete
      ? currentInningsIndex === 0 ? 'innings_break' : 'complete'
      : 'live',
  }
}

function firstNewEngineError(
  match: Match,
  innings: Innings[],
  currentInningsIndex: number,
  candidateEvents: InningsEvent[],
): string | undefined {
  const currentErrors = deriveForInnings(match, innings, currentInningsIndex).errors
  const candidateInnings = [...innings]
  candidateInnings[currentInningsIndex] = {
    ...candidateInnings[currentInningsIndex],
    events: candidateEvents,
  }
  const candidateErrors = deriveForInnings(match, candidateInnings, currentInningsIndex).errors
  if (candidateErrors.length <= currentErrors.length) return undefined
  return candidateErrors.find((message, index) => !currentErrors.includes(message) || index >= currentErrors.length)
    ?? candidateErrors[currentErrors.length]
    ?? 'This edit makes the innings invalid'
}

function getBallContextBefore(
  match: Match,
  innings: Innings[],
  currentInningsIndex: number,
  eventsBefore: InningsEvent[],
): BallValidationContext {
  const prefixInnings = [...innings]
  prefixInnings[currentInningsIndex] = {
    ...prefixInnings[currentInningsIndex],
    events: eventsBefore,
  }
  const derived = deriveForInnings(match, prefixInnings, currentInningsIndex)
  return {
    strikerId: derived.strikerId,
    nonStrikerId: derived.nonStrikerId,
    isFreeHit: derived.isFreeHitNext,
  }
}

function validateMatchChange(
  match: Match,
  candidate: Match,
  innings: Innings[],
  currentInningsIndex: number,
): string | undefined {
  for (let index = 0; index < innings.length; index++) {
    const inn = innings[index]
    const before = deriveForInnings(match, innings, index)
    const after = deriveForInnings(candidate, innings, index)
    const isFinished = index < currentInningsIndex || inn.status === 'complete'
    if (isFinished && (after.score.runs !== before.score.runs || after.score.wickets !== before.score.wickets)) {
      return 'That would change an innings that is already finished'
    }
    if (after.errors.length > before.errors.length) return 'That setting would make an innings invalid'
    if (isFinished && (!before.isComplete || !after.isComplete || after.completeReason !== before.completeReason)) {
      return 'That would change an innings that is already finished'
    }
  }
  return undefined
}

function syncChangedMatch(
  match: Match,
  innings: Innings[],
  currentInningsIndex: number,
  matchStatus: MatchStatus,
): MatchState {
  const nextInnings = [...innings]
  if (nextInnings[currentInningsIndex]) {
    nextInnings[currentInningsIndex] = syncInnings(nextInnings[currentInningsIndex], match, nextInnings, currentInningsIndex)
  }
  const derived = nextInnings[currentInningsIndex]
    ? deriveForInnings(match, nextInnings, currentInningsIndex)
    : null
  return {
    match,
    innings: nextInnings,
    currentInningsIndex,
    matchStatus: derived?.isComplete
      ? currentInningsIndex === 0 ? 'innings_break' : 'complete'
      : matchStatus,
  }
}

export const useMatchStore = create<AppStore>((set, get) => ({
  redoStack: [],
  match: null,
  innings: [],
  currentInningsIndex: 0,
  matchStatus: 'setup',
  screen: 'home',
  setupStep: 1,
  setupInitialStep: 1,
  setupDraft: defaultDraft(),
  showScorecard: false,
  showResumePrompt: false,
  matchHistory: [],
  playerPool: [],
  savedTeams: [],
  selectedHistoryMatchId: null,
  liveShare: null,
  liveShareExpired: false,
  livePublishStatus: {},
  settings: { ...DEFAULT_APP_SETTINGS },

  setScreen: (screen) => set((state) => ({ screen, ...(state.screen === 'setup' && screen !== 'setup' ? { setupInitialStep: 1 } : {}) })),
  setSelectedHistoryMatchId: (id) => set({ selectedHistoryMatchId: id }),

  deleteMatchFromHistory: (id) => {
    deleteFromHistory(id)
    set({ matchHistory: loadMatchHistory() })
  },

  clearAllMatchHistory: () => {
    clearMatchHistory()
    set({ matchHistory: [] })
  },

  addPoolPlayer: (name, role) => {
    const state = get()
    const trimmedName = name.trim()
    if (!trimmedName) return { ok: false, error: 'Player name cannot be empty' }
    if (state.playerPool.some((player) => player.name.trim().toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
      return { ok: false, error: 'A player with that name is already in the pool' }
    }
    const pool = sortPlayerPool([...state.playerPool, {
      id: generateId(), name: trimmedName, ...(role ? { role } : {}), createdAt: new Date().toISOString(),
    }])
    savePlayerPool(pool)
    set({ playerPool: pool })
    return { ok: true }
  },

  updatePoolPlayer: (id, changes) => {
    const state = get()
    const current = state.playerPool.find((player) => player.id === id)
    if (!current) return { ok: false, error: 'Player not found' }
    const trimmedName = changes.name === undefined ? current.name : changes.name.trim()
    if (!trimmedName) return { ok: false, error: 'Player name cannot be empty' }
    if (state.playerPool.some((player) => player.id !== id && player.name.trim().toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
      return { ok: false, error: 'A player with that name is already in the pool' }
    }
    const updated = state.playerPool.map((player) => player.id !== id ? player : {
      ...player,
      name: trimmedName,
      ...(Object.prototype.hasOwnProperty.call(changes, 'role') ? { role: changes.role } : {}),
    })
    const pool = sortPlayerPool(updated)
    savePlayerPool(pool)
    set({ playerPool: pool })
    return { ok: true }
  },

  removePoolPlayer: (id) => {
    const state = get()
    if (!state.playerPool.some((player) => player.id === id)) return { ok: false, error: 'Player not found' }
    const pool = state.playerPool.filter((player) => player.id !== id)
    const savedTeams = state.savedTeams.map((team) => ({
      ...team,
      playerIds: team.playerIds.filter((playerId) => playerId !== id),
      ...(team.captainId === id ? { captainId: undefined } : {}),
    }))
    savePlayerPool(pool)
    saveSavedTeams(savedTeams)
    set({ playerPool: pool, savedTeams })
    return { ok: true }
  },

  saveTeamFromDraft: (teamNo) => {
    const state = get()
    const draft = state.setupDraft
    const teamName = (teamNo === 1 ? draft.team1Name : draft.team2Name).trim()
    const typedNames = teamNo === 1 ? draft.team1Players : draft.team2Players
    const roles = teamNo === 1 ? draft.team1Roles : draft.team2Roles
    const captainIndex = teamNo === 1 ? draft.team1CaptainIndex : draft.team2CaptainIndex
    if (!teamName) return { ok: false, error: 'Team name cannot be empty' }
    if (typedNames.filter((name) => name.trim()).length < 2) {
      return { ok: false, error: 'Add at least 2 players to save this team' }
    }
    const duplicate = findDuplicateTypedName(typedNames)
    if (duplicate) return { ok: false, error: `Two players are named ${duplicate}. Use different names, for example ${duplicate} K and ${duplicate} S.` }

    let pool = state.playerPool
    const playerIds = typedNames.flatMap((name, index) => {
      const trimmed = name.trim()
      if (!trimmed) return []
      const linked = addOrFindPoolPlayer(trimmed, pool)
      pool = linked.pool
      const role = roles[index]
      if (role && role !== linked.player.role) {
        pool = pool.map((player) => player.id === linked.player.id ? { ...player, role } : player)
      }
      return [linked.player.id]
    })
    const captainPoolIndex = captainIndex === null || !typedNames[captainIndex]?.trim()
      ? -1
      : typedNames.slice(0, captainIndex + 1).filter((name) => name.trim()).length - 1
    const captainId = captainPoolIndex >= 0 ? playerIds[captainPoolIndex] : undefined
    const existing = state.savedTeams.find((team) => team.name.trim().toLocaleLowerCase() === teamName.toLocaleLowerCase())
    const savedTeam: SavedTeam = {
      id: existing?.id ?? generateId(),
      name: teamName,
      playerIds,
      ...(captainId ? { captainId } : {}),
    }
    const savedTeams = existing
      ? state.savedTeams.map((team) => team.id === existing.id ? savedTeam : team)
      : [...state.savedTeams, savedTeam]
    const poolSaved = savePlayerPool(pool)
    const teamsSaved = saveSavedTeams(savedTeams)
    set({ playerPool: pool, savedTeams })
    if (!poolSaved || !teamsSaved) return { ok: false, error: 'Could not save team' }
    return { ok: true, updated: !!existing }
  },

  applySavedTeamToDraft: (teamNo, teamId) => {
    const state = get()
    const team = state.savedTeams.find((savedTeam) => savedTeam.id === teamId)
    if (!team) return
    const players = team.playerIds
      .map((id) => state.playerPool.find((player) => player.id === id))
      .filter((player): player is PoolPlayer => !!player)
      .slice(0, 11)
    const size = Math.min(11, Math.max(state.setupDraft.playersPerTeam, players.length))
    const resize = (current: string[]) => [...current, ...Array(Math.max(0, size - current.length)).fill('')].slice(0, size)
    const resizeRoles = (current: (PlayerRole | null)[]) => [...current, ...Array(Math.max(0, size - current.length)).fill(null)].slice(0, size)
    const teamPlayers = Array(size).fill('') as string[]
    const teamRoles = Array(size).fill(null) as (PlayerRole | null)[]
    players.forEach((player, index) => { teamPlayers[index] = player.name; teamRoles[index] = player.role ?? null })
    const captainIndex = team.captainId ? players.findIndex((player) => player.id === team.captainId) : -1
    set({ setupDraft: {
      ...state.setupDraft,
      playersPerTeam: size,
      team1Players: resize(state.setupDraft.team1Players),
      team1Roles: resizeRoles(state.setupDraft.team1Roles),
      team2Players: resize(state.setupDraft.team2Players),
      team2Roles: resizeRoles(state.setupDraft.team2Roles),
      ...(teamNo === 1 ? {
        team1Name: team.name, team1Players: teamPlayers, team1Roles: teamRoles, team1CaptainIndex: captainIndex >= 0 ? captainIndex : null,
      } : {
        team2Name: team.name, team2Players: teamPlayers, team2Roles: teamRoles, team2CaptainIndex: captainIndex >= 0 ? captainIndex : null,
      }),
    } })
  },

  deleteSavedTeam: (teamId) => {
    const savedTeams = get().savedTeams.filter((team) => team.id !== teamId)
    saveSavedTeams(savedTeams)
    set({ savedTeams })
  },

  createSavedTeam: (name, playerIds, captainId) => {
    const state = get()
    const trimmedName = name.trim()
    const error = validateSavedTeam(trimmedName, playerIds, captainId, state.playerPool, state.savedTeams)
    if (error) return { ok: false, error }
    const savedTeams = [...state.savedTeams, {
      id: generateId(), name: trimmedName, playerIds: [...playerIds], ...(captainId ? { captainId } : {}),
    }]
    const saved = saveSavedTeams(savedTeams)
    set({ savedTeams })
    return saved ? { ok: true } : { ok: false, error: 'Could not save team' }
  },

  updateSavedTeam: (id, changes) => {
    const state = get()
    const existing = state.savedTeams.find((team) => team.id === id)
    if (!existing) return { ok: false, error: 'Team not found' }
    const name = changes.name === undefined ? existing.name : changes.name.trim()
    const playerIds = changes.playerIds ?? existing.playerIds
    const captainId = Object.prototype.hasOwnProperty.call(changes, 'captainId')
      ? changes.captainId ?? undefined
      : existing.captainId
    const error = validateSavedTeam(name, playerIds, captainId, state.playerPool, state.savedTeams, id)
    if (error) return { ok: false, error }
    const savedTeams = state.savedTeams.map((team) => team.id === id ? {
      ...team, name, playerIds: [...playerIds], ...(captainId ? { captainId } : { captainId: undefined }),
    } : team)
    const saved = saveSavedTeams(savedTeams)
    set({ savedTeams })
    return saved ? { ok: true } : { ok: false, error: 'Could not save team' }
  },

  addPlayersFromHistory: () => {
    const state = get()
    const names = getNewHistoryPlayerNames(state.matchHistory, state.playerPool)
    let pool = state.playerPool
    for (const name of names) pool = addOrFindPoolPlayer(name, pool).pool
    pool = sortPlayerPool(pool)
    if (names.length > 0) savePlayerPool(pool)
    set({ playerPool: pool })
    return { added: names.length }
  },

  setSetupStep: (step) => set({ setupStep: step }),
  setShowScorecard: (show) => set({ showScorecard: show }),

  updateSettings: (partial) => {
    const settings = normalizeSettings({ ...get().settings, ...partial })
    saveSettings(settings)
    setHapticsEnabled(settings.haptics)
    if (partial.theme !== undefined && typeof document !== 'undefined') {
      const prefersDark = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches
      applyTheme(document as unknown as ThemeDocument, resolveTheme(settings.theme, prefersDark))
    }
    set({ settings })
  },

  markBackupDone: () => {
    const updated = { ...get().settings, lastBackupAt: new Date().toISOString() }
    delete updated.backupSnoozedUntil
    saveSettings(updated)
    set({ settings: updated })
  },

  snoozeBackupReminder: (days = 3) => {
    const settings = { ...get().settings, backupSnoozedUntil: new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString() }
    saveSettings(settings)
    set({ settings })
  },

  initApp: () => {
    try {
      void navigator.storage?.persist?.().catch(() => undefined)
    } catch {
      // Persistent storage is a best-effort browser request.
    }
    const history = loadMatchHistory()
    const playerPool = sortPlayerPool(loadPlayerPool())
    const savedTeams = loadSavedTeams()
    const current = loadCurrentMatch()
    const currentMatch = current?.match && !getMatchId(current.match)
      ? { ...current.match, id: generateId() } as Match
      : current?.match
    if (current && currentMatch && currentMatch !== current.match) persist({ ...current, match: currentMatch })
    const liveShare = loadLiveShare()
    const settings = loadSettings()
    setHapticsEnabled(settings.haptics)
    const canResume = hasResumableMatch()

    if (current && canResume) {
      set({
        match: currentMatch,
        innings: current.innings,
        currentInningsIndex: current.currentInningsIndex,
        matchStatus: current.matchStatus,
        redoStack: [],
        showResumePrompt: true,
        matchHistory: history,
        playerPool,
        savedTeams,
        liveShare,
        livePublishStatus: {},
        settings,
      })
    } else {
      set({ matchHistory: history, playerPool, savedTeams, redoStack: [], liveShare, livePublishStatus: {}, settings })
    }
  },

  startLiveShare: async () => {
    const state = get()
    const fail = (error: string) => {
      set({ livePublishStatus: { ...get().livePublishStatus, lastError: error } })
      return { ok: false, error }
    }
    const matchId = getMatchId(state.match)
    if (!state.match || !matchId || !state.innings[state.currentInningsIndex] || (state.matchStatus !== 'live' && state.matchStatus !== 'innings_break')) {
      return fail('Start a match before sharing live')
    }
    const token = generateToken()
    if (!token) return fail('Could not create a secure live link')
    const snapshot = buildLiveSnapshot(state.match, state.innings, state.currentInningsIndex, state.matchStatus)
    const published = await publishSnapshot(globalThis.fetch.bind(globalThis), { token, snapshot })
    if (!published.ok) return fail(published.error)
    if (getMatchId(get().match) !== matchId) return fail('The match changed before sharing started')
    const startedAt = new Date().toISOString()
    const liveShare = { id: published.id, token, matchId, startedAt }
    saveLiveShare(liveShare)
    set({ liveShare, liveShareExpired: false, livePublishStatus: { lastOkAt: startedAt } })
    const origin = typeof location !== 'undefined' ? location.origin : ''
    return { ok: true, url: buildLiveUrl(origin, published.id) }
  },

  stopLiveShare: async () => {
    const liveShare = get().liveShare
    if (liveShare) await deleteLive(globalThis.fetch.bind(globalThis), liveShare)
    saveLiveShare(null)
    set({ liveShare: null, liveShareExpired: false, livePublishStatus: {} })
  },

  publishLive: async () => {
    const state = get()
    if (!state.liveShare || !state.match || getMatchId(state.match) !== state.liveShare.matchId || !state.innings[state.currentInningsIndex]) return
    const snapshot = buildLiveSnapshot(state.match, state.innings, state.currentInningsIndex, state.matchStatus)
    const result = await publishSnapshot(globalThis.fetch.bind(globalThis), { ...state.liveShare, snapshot })
    if (result.ok) {
      set({ livePublishStatus: { lastOkAt: new Date().toISOString() } })
      return
    }
    set({ livePublishStatus: { ...state.livePublishStatus, lastError: result.error } })
    if (result.notFound || result.forbidden) {
      saveLiveShare(null)
      set({ liveShare: null, liveShareExpired: true })
    }
  },

  exportHistoryBackup: () => buildBackup(get().matchHistory, get().playerPool, get().savedTeams),

  importHistoryBackup: (text) => {
    const state = get()
    const parsed = parseBackup(text, state.matchHistory, state.playerPool)
    if (!parsed.ok) return { ok: false, error: parsed.error }
    const merged = mergeBackup(parsed, state.playerPool, state.savedTeams)
    const history = [...merged.matches, ...state.matchHistory]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    const playerPool = sortPlayerPool(merged.pool)
    const historySaved = saveMatchHistory(history)
    const playersSaved = savePlayerPool(playerPool)
    const teamsSaved = saveSavedTeams(merged.teams)
    set({ matchHistory: history, playerPool, savedTeams: merged.teams })
    if (!historySaved || !playersSaved || !teamsSaved) {
      return {
        ok: false, added: merged.counts.matches, skipped: parsed.skipped,
        playersAdded: merged.counts.players, teamsAdded: merged.counts.teams, error: 'Could not save imported data',
      }
    }
    return {
      ok: true, added: merged.counts.matches, skipped: parsed.skipped,
      playersAdded: merged.counts.players, teamsAdded: merged.counts.teams,
    }
  },

  dismissResumePrompt: () => set({ showResumePrompt: false }),

  resumeMatch: () => {
    const state = get()
    if (state.match) {
      set({ screen: 'live', showResumePrompt: false })
    }
  },

  resetToHome: () => {
    set({
      screen: 'home',
      setupStep: 1,
      setupInitialStep: 1,
      setupDraft: defaultDraft(),
      showScorecard: false,
      showResumePrompt: hasResumableMatch(),
    })
  },

  discardCurrentMatch: () => {
    clearCurrentMatch()
    set({
      match: null,
      innings: [],
      currentInningsIndex: 0,
      matchStatus: 'setup',
      redoStack: [],
      showResumePrompt: false,
      screen: 'home',
      setupStep: 1,
      setupInitialStep: 1,
      setupDraft: defaultDraft(),
      showScorecard: false,
    })
  },

  hasResumableMatch: () => hasResumableMatch(),

  updateSetupDraft: (partial) => {
    set((state) => {
      const next = { ...state.setupDraft, ...partial }
      const diff = next.playersPerTeam - state.setupDraft.playersPerTeam
      if (diff !== 0) {
        const resize = (arr: string[]) => {
          if (arr.length < next.playersPerTeam) {
            return [
              ...arr,
              ...Array(next.playersPerTeam - arr.length).fill(''),
            ]
          }
          return arr.slice(0, next.playersPerTeam)
        }
        const resizeRoles = (arr: (PlayerRole | null)[]) => [
          ...arr,
          ...Array(Math.max(0, next.playersPerTeam - arr.length)).fill(null),
        ].slice(0, next.playersPerTeam)
        next.team1Players = resize(next.team1Players)
        next.team1Roles = resizeRoles(next.team1Roles)
        next.team2Players = resize(next.team2Players)
        next.team2Roles = resizeRoles(next.team2Roles)
      }
      return { setupDraft: next }
    })
  },

  applyPresetToDraft: (name) => {
    const preset = RULE_PRESETS[name]
    const draft = get().setupDraft
    get().updateSetupDraft({ ...preset, maxOversPerBowler: Math.min(preset.maxOversPerBowler, draft.overs) })
  },

  startNewMatch: () => {
    set({
      setupDraft: defaultDraft(),
      setupStep: 1,
      setupInitialStep: 1,
      screen: 'setup',
      showResumePrompt: false,
      redoStack: [],
    })
  },

  startSuperOver: (historyId) => {
    const state = get()
    const entry = loadMatchHistory().find((item) => item.id === historyId)
    if (!entry) return { ok: false, error: 'Match not found in History' }
    if (!isTiedMatch(entry)) return { ok: false, error: 'This match is not tied' }
    if (hasResumableMatch() || (state.match && state.matchStatus !== 'complete' && state.matchStatus !== 'setup')) {
      return { ok: false, error: 'Finish or discard the match in progress first' }
    }
    const draft = defaultDraft()
    set({
      setupDraft: { ...draft, ...buildSuperOverDraft(entry, state.playerPool), superOverOf: historyId },
      setupStep: 3,
      setupInitialStep: 3,
      screen: 'setup',
      showResumePrompt: false,
      redoStack: [],
    })
    return { ok: true }
  },

  startMatch: () => {
    const { setupDraft } = get()
    const jokerName = setupDraft.jokerName.trim()
    const teamNames = [...setupDraft.team1Players, ...setupDraft.team2Players]
      .map((name) => name.trim().toLocaleLowerCase()).filter(Boolean)
    if (jokerName && teamNames.includes(jokerName.toLocaleLowerCase())) return

    const superOverPlayers = (names: string[], roles: (PlayerRole | null)[]) => setupDraft.superOverOf
      ? names.map((name, index) => ({ name, role: roles[index] })).filter((player) => player.name.trim())
      : names.map((name, index) => ({ name, role: roles[index] }))
    const team1DraftPlayers = superOverPlayers(setupDraft.team1Players, setupDraft.team1Roles)
    const team2DraftPlayers = superOverPlayers(setupDraft.team2Players, setupDraft.team2Roles)
    if (setupDraft.superOverOf && (team1DraftPlayers.length < 2 || team2DraftPlayers.length < 2)) return
    const team1Names = team1DraftPlayers.map((player) => player.name)
    const team2Names = team2DraftPlayers.map((player) => player.name)
    const team1Roles = team1DraftPlayers.map((player) => player.role ?? null)
    const team2Roles = team2DraftPlayers.map((player) => player.role ?? null)
    const firstTeam = attachPoolPlayers(createTeam(setupDraft.team1Name, team1Names), team1Names, team1Roles, get().playerPool)
    const secondTeam = attachPoolPlayers(createTeam(setupDraft.team2Name, team2Names), team2Names, team2Roles, firstTeam.pool)
    const draftCaptain1 = setupDraft.team1CaptainIndex
    const draftCaptain2 = setupDraft.team2CaptainIndex
    const team1: Team = {
      ...firstTeam.team,
      ...(draftCaptain1 !== null && setupDraft.team1Players[draftCaptain1]?.trim()
        ? { captainId: firstTeam.team.players[draftCaptain1]?.id }
        : {}),
    }
    const team2: Team = {
      ...secondTeam.team,
      ...(draftCaptain2 !== null && setupDraft.team2Players[draftCaptain2]?.trim()
        ? { captainId: secondTeam.team.players[draftCaptain2]?.id }
        : {}),
    }
    let playerPool = secondTeam.pool
    let joker: Match['joker']
    let jokerPoolChanged = false
    if (jokerName) {
      const linkedJoker = addOrFindPoolPlayer(jokerName, playerPool)
      jokerPoolChanged = linkedJoker.added
      playerPool = linkedJoker.pool
      const jokerPlayer = {
        id: generateId(),
        name: linkedJoker.player.name,
        poolId: linkedJoker.player.id,
        ...(linkedJoker.player.role ? { role: linkedJoker.player.role } : {}),
      }
      team1.players = [...team1.players, jokerPlayer]
      team2.players = [...team2.players, jokerPlayer]
      joker = { playerId: jokerPlayer.id, canBat: setupDraft.jokerCanBat, canBowl: setupDraft.jokerCanBowl }
    }
    const tossWinnerId =
      setupDraft.tossWinnerTeam === 1 ? team1.id : team2.id
    const otherTeamId = tossWinnerId === team1.id ? team2.id : team1.id
    const battingFirstId =
      setupDraft.tossChoice === 'bat' ? tossWinnerId : otherTeamId

    const match: Match & { id: string } = {
      id: generateId(),
      title: setupDraft.title || undefined,
      overs: setupDraft.overs,
      wicketLimit: setupDraft.wicketLimit,
      playersPerTeam: setupDraft.playersPerTeam,
      team1,
      team2,
      tossWinnerId,
      battingFirstId,
      rules: {
        freeHitAfterNoBall: setupDraft.freeHitAfterNoBall,
        freeHitAfterWide: setupDraft.freeHitAfterWide,
        wideRuns: setupDraft.wideRuns,
        noBallRuns: setupDraft.noBallRuns,
        lastManStands: setupDraft.lastManStands,
        bouncersPerOver: setupDraft.bouncersPerOver,
        bouncerOverLimitIsNoBall: setupDraft.bouncerOverLimitIsNoBall,
        maxOversPerBowler: setupDraft.maxOversPerBowler,
      },
      ...(setupDraft.superOverOf ? { superOverOf: setupDraft.superOverOf } : {}),
      details: {
        ...(setupDraft.venue.trim() ? { venue: setupDraft.venue.trim() } : {}),
        ...(setupDraft.umpire.trim() ? { umpire: setupDraft.umpire.trim() } : {}),
        ...(setupDraft.scorer.trim() ? { scorer: setupDraft.scorer.trim() } : {}),
        playedAt: setupDraft.playedAt,
      },
      ...(joker ? { joker } : {}),
    }
    if (getBowlingCapacityError(match)) return
    if (firstTeam.changed || secondTeam.changed || jokerPoolChanged) savePlayerPool(playerPool)

    const battingTeam =
      battingFirstId === team1.id ? team1 : team2
    const bowlingTeam =
      battingFirstId === team1.id ? team2 : team1

    const initialInnings = createInitialInnings(
      battingTeam.id,
      bowlingTeam.id,
      battingTeam,
    )

    const syncedInnings = syncInnings(initialInnings, match, [initialInnings], 0)

    const newState: MatchState = {
      match,
      innings: [syncedInnings],
      currentInningsIndex: 0,
      matchStatus: 'live',
    }

    persist(newState)
    saveLiveShare(null)
    set({ ...newState, screen: 'live', redoStack: [], playerPool, liveShare: null, liveShareExpired: false, livePublishStatus: {} })
    set({ setupInitialStep: 1 })
  },

  recordRun: (runs) => get().recordDelivery({ delivery: 'legal', batRuns: runs }),

  recordExtra: (type, runs = 0) => {
    if (type === 'wide') get().recordDelivery({ delivery: 'wide', wideExtraRuns: runs })
    else if (type === 'noBall') get().recordDelivery({ delivery: 'noBall', batRuns: runs })
    else if (type === 'bye') get().recordDelivery({ delivery: 'legal', byeRuns: runs })
    else get().recordDelivery({ delivery: 'legal', legByeRuns: runs })
  },

  recordDelivery: (input) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }

    const current = innings[currentInningsIndex]
    if (
      current.pendingBowlerSelection ||
      current.pendingBatsmanSelection ||
      !current.currentBowlerId
    )
      return { ok: false, error: 'Select a bowler and batter first' }
    if (current.status === 'complete') return { ok: false, error: 'Innings is complete' }

    const limit = match.rules?.bouncersPerOver ?? 2
    if (input.delivery === 'wide' && input.bouncer) return { ok: false, error: 'A wide cannot be a bouncer' }
    const bouncer = !!input.bouncer && limit > 0
    const overLimit = bouncer && getCurrentOverBouncers(match, innings, currentInningsIndex).limitReached
    let delivery = input.delivery
    let notice: string | undefined
    if (overLimit) {
      if (match.rules?.bouncerOverLimitIsNoBall && delivery === 'legal') {
        delivery = 'noBall'
        notice = 'Bouncer limit reached - recorded as a no-ball'
      } else {
        notice = `Bouncer limit (${limit}) exceeded this over`
      }
    }
    const deliveryInput: DeliveryInput = { ...input, delivery, bouncer }

    const before = deriveForInnings(match, innings, currentInningsIndex)
    const validationError = validateBallInput(deliveryInput, {
      strikerId: before.strikerId,
      nonStrikerId: before.nonStrikerId,
      isFreeHit: before.isFreeHitNext,
    })
    if (validationError) return { ok: false, error: validationError }

    const ballEvent: InningsEvent = {
      id: generateId(),
      type: 'ball',
      bowlerId: current.currentBowlerId,
      delivery: deliveryInput.delivery,
      ...(bouncer ? { bouncer: true } : {}),
      batRuns: input.batRuns ?? 0,
      byeRuns: input.byeRuns ?? 0,
      legByeRuns: input.legByeRuns ?? 0,
      wideExtraRuns: input.wideExtraRuns ?? 0,
    }

    const updatedCurrent: Innings = {
      ...current,
      events: [...(current.events ?? []), ballEvent],
    }

    const synced = syncInnings(
      updatedCurrent,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const derived = deriveForInnings(match, newInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0
        ? 'innings_break'
        : 'complete'
      : 'live'

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
    return { ok: true, ...(notice ? { notice } : {}) }
  },

  recordWicket: (wicketType, outBatsmanId, newBatsmanId, opts = {}) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }
    if (newBatsmanId && newBatsmanId === match.joker?.playerId && !match.joker.canBat) {
      return { ok: false, error: 'Joker is not allowed to bat' }
    }

    const current = innings[currentInningsIndex]
    if (
      current.pendingBowlerSelection ||
      current.pendingBatsmanSelection ||
      !current.currentBowlerId
    )
      return { ok: false, error: 'Select a bowler and batter first' }
    if (current.status === 'complete') return { ok: false, error: 'Innings is complete' }

    const limit = match.rules?.bouncersPerOver ?? 2
    if ((opts.delivery ?? 'legal') === 'wide' && opts.bouncer) return { ok: false, error: 'A wide cannot be a bouncer' }
    const bouncer = !!opts.bouncer && limit > 0
    const overLimit = bouncer && getCurrentOverBouncers(match, innings, currentInningsIndex).limitReached
    let notice: string | undefined

    const deliveryInput: DeliveryInput = {
      delivery: opts.delivery ?? 'legal',
      bouncer,
      ...(opts.batRuns !== undefined ? { batRuns: opts.batRuns } : {}),
      ...(opts.byeRuns !== undefined ? { byeRuns: opts.byeRuns } : {}),
      ...(opts.legByeRuns !== undefined ? { legByeRuns: opts.legByeRuns } : {}),
      ...(opts.wideExtraRuns !== undefined ? { wideExtraRuns: opts.wideExtraRuns } : {}),
    }
    if (overLimit) {
      if (match.rules?.bouncerOverLimitIsNoBall && deliveryInput.delivery === 'legal') {
        deliveryInput.delivery = 'noBall'
        notice = 'Bouncer limit reached - recorded as a no-ball'
      } else notice = `Bouncer limit (${limit}) exceeded this over`
    }
    const currentDerived = deriveForInnings(match, innings, currentInningsIndex)
    const wicket = {
      kind: wicketType,
      outId: outBatsmanId,
      newBatterId: newBatsmanId || undefined,
      fielderId: opts.fielderId,
      outEnd: opts.outEnd,
    }
    const validationError = validateBallInput({ ...deliveryInput, wicket }, {
      strikerId: currentDerived.strikerId,
      nonStrikerId: currentDerived.nonStrikerId,
      isFreeHit: currentDerived.isFreeHitNext,
    })
    if (validationError) return { ok: false, error: validationError }

    const ballEvent: InningsEvent = {
      id: generateId(),
      type: 'ball',
      bowlerId: current.currentBowlerId,
      delivery: deliveryInput.delivery,
      ...(bouncer ? { bouncer: true } : {}),
      batRuns: deliveryInput.batRuns ?? 0,
      byeRuns: deliveryInput.byeRuns ?? 0,
      legByeRuns: deliveryInput.legByeRuns ?? 0,
      wideExtraRuns: deliveryInput.wideExtraRuns ?? 0,
      wicket,
    }

    const updatedCurrent: Innings = {
      ...current,
      events: [...(current.events ?? []), ballEvent],
    }

    const synced = syncInnings(
      updatedCurrent,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const derived = deriveForInnings(match, newInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0
        ? 'innings_break'
        : 'complete'
      : 'live'

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
    return { ok: true, ...(notice ? { notice } : {}) }
  },

  recordPenalty: (runs) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }
    if (!Number.isInteger(runs) || runs < 1 || runs > 20) return { ok: false, error: 'Penalty runs must be between 1 and 20' }
    const current = innings[currentInningsIndex]
    if (!current || current.status === 'complete') return { ok: false, error: 'Innings is complete' }
    const event: InningsEvent = { id: generateId(), type: 'penalty', runs }
    const updatedCurrent = { ...current, events: [...(current.events ?? []), event] }
    const nextInnings = [...innings]
    nextInnings[currentInningsIndex] = syncInnings(updatedCurrent, match, innings, currentInningsIndex)
    const derived = deriveForInnings(match, nextInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0 ? 'innings_break' : 'complete'
      : 'live'
    const newState: MatchState = { match, innings: nextInnings, currentInningsIndex, matchStatus }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  recordDismissal: (kind, outBatsmanId, newBatsmanId) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }
    const current = innings[currentInningsIndex]
    if (!current || current.status === 'complete') return { ok: false, error: 'Innings is complete' }
    const before = deriveForInnings(match, innings, currentInningsIndex)
    if (outBatsmanId !== before.strikerId && outBatsmanId !== before.nonStrikerId) return { ok: false, error: 'Dismissed batter must be at the crease' }
    const event: InningsEvent = { id: generateId(), type: 'dismissal', kind, outId: outBatsmanId, ...(newBatsmanId ? { newBatterId: newBatsmanId } : {}) }
    const candidateEvents = [...(current.events ?? []), event]
    const candidateInnings = [...innings]
    candidateInnings[currentInningsIndex] = { ...current, events: candidateEvents }
    const after = deriveForInnings(match, candidateInnings, currentInningsIndex)
    if (after.errors.length > before.errors.length) return { ok: false, error: after.errors.find((error) => !before.errors.includes(error)) ?? 'Invalid dismissal' }
    const synced = syncInnings(candidateInnings[currentInningsIndex]!, match, innings, currentInningsIndex)
    candidateInnings[currentInningsIndex] = synced
    const derived = deriveForInnings(match, candidateInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0 ? 'innings_break' : 'complete'
      : 'live'
    const newState: MatchState = { match, innings: candidateInnings, currentInningsIndex, matchStatus }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  selectBowler: (bowlerId) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return { ok: false, error: 'No active match' }
    if (bowlerId === match.joker?.playerId && !match.joker.canBowl) return { ok: false, error: 'Joker is not allowed to bowl' }
    if (getBowlerQuotas(match, innings, currentInningsIndex)[bowlerId]?.atLimit) {
      return { ok: false, error: 'Bowler has bowled the maximum overs' }
    }

    const current = innings[currentInningsIndex]
    if (!current) return { ok: false, error: 'No active innings' }
    const updated: Innings = {
      ...current,
      currentBowlerId: bowlerId,
      pendingBowlerSelection: false,
    }

    const newInnings = [...innings]
    newInnings[currentInningsIndex] = updated

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus: state.matchStatus,
    }

    persist(newState)
    set(newState)
    return { ok: true }
  },

  cancelBowlerSelection: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return
    const current = innings[currentInningsIndex]
    if (!current) return
    const updated: Innings = {
      ...current,
      pendingBowlerSelection: false,
    }
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = updated
    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus: state.matchStatus,
    }
    persist(newState)
    set(newState)
  },

  selectOpeningBatsmen: (strikerId, nonStrikerId) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return { ok: false, error: 'No active match' }
    if (!match.joker?.canBat && (strikerId === match.joker?.playerId || nonStrikerId === match.joker?.playerId)) {
      return { ok: false, error: 'Joker is not allowed to bat' }
    }

    const current = innings[currentInningsIndex]
    const events = [...(current.events ?? [])]
    const hasBalls = events.some((e) => e.type === 'ball')
    const openersIdx = events.findIndex((e) => e.type === 'openers')

    const openerEvent: InningsEvent = {
      id: generateId(),
      type: 'openers',
      strikerId,
      nonStrikerId,
    }

    if (!hasBalls && openersIdx >= 0) {
      events[openersIdx] = openerEvent
    } else {
      events.push(openerEvent)
    }

    const updatedInnings: Innings = {
      ...current,
      events,
    }

    const synced = syncInnings(
      updatedInnings,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const derived = deriveForInnings(match, newInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0
        ? 'innings_break'
        : 'complete'
      : state.matchStatus

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
    return { ok: true }
  },

  cancelBatsmanSelection: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return
    const current = innings[currentInningsIndex]
    if (!current) return
    const updated: Innings = {
      ...current,
      pendingBatsmanSelection: false,
    }
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = updated
    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus: state.matchStatus,
    }
    persist(newState)
    set(newState)
  },

  retireBatsman: (isStriker, newBatsmanId) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }
    const current = innings[currentInningsIndex]
    const currentDerived = deriveForInnings(match, innings, currentInningsIndex)
    if (match.rules?.lastManStands && !currentDerived.nonStrikerId && !currentDerived.needsNewBatter) {
      return { ok: false, error: 'The last batter cannot retire' }
    }
    if (newBatsmanId && newBatsmanId === match.joker?.playerId && !match.joker.canBat) {
      return { ok: false, error: 'Joker is not allowed to bat' }
    }
    const batterId = isStriker
      ? current.currentBatsmanIds[0]
      : current.currentBatsmanIds[1]

    const retireEvent: InningsEvent = {
      id: generateId(),
      type: 'retiredHurt',
      batterId,
      replacementId: newBatsmanId || undefined,
    }

    const updatedCurrent: Innings = {
      ...current,
      events: [...(current.events ?? []), retireEvent],
    }

    const synced = syncInnings(
      updatedCurrent,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const derived = deriveForInnings(match, newInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0
        ? 'innings_break'
        : 'complete'
      : state.matchStatus

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
    return { ok: true }
  },

  updateLiveMatchNames: (t1Name, t1Players, t2Name, t2Players) => {
    const state = get()
    const { match } = state
    if (!match) return

    const jokerId = match.joker?.playerId
    const jokerTeam1Index = match.team1.players.findIndex((player) => player.id === jokerId)
    const jokerTeam2Index = match.team2.players.findIndex((player) => player.id === jokerId)
    const jokerName1 = jokerTeam1Index >= 0 ? t1Players[jokerTeam1Index]?.trim() : ''
    const jokerName2 = jokerTeam2Index >= 0 ? t2Players[jokerTeam2Index]?.trim() : ''
    const oldJokerName = jokerId ? match.team1.players.find((player) => player.id === jokerId)?.name : undefined
    const jokerName = jokerName1 && jokerName1 !== oldJokerName ? jokerName1
      : jokerName2 && jokerName2 !== oldJokerName ? jokerName2 : oldJokerName
    const newTeam1: Team = {
      ...match.team1,
      name: t1Name.trim() || match.team1.name,
      players: match.team1.players.map((p, i) => ({
        ...p,
        name: p.id === jokerId ? jokerName ?? p.name : t1Players[i]?.trim() || p.name,
      })),
    }

    const newTeam2: Team = {
      ...match.team2,
      name: t2Name.trim() || match.team2.name,
      players: match.team2.players.map((p, i) => ({
        ...p,
        name: p.id === jokerId ? jokerName ?? p.name : t2Players[i]?.trim() || p.name,
      })),
    }

    const updatedMatch: Match = {
      ...match,
      team1: newTeam1,
      team2: newTeam2,
    }

    const newState: MatchState = {
      match: updatedMatch,
      innings: state.innings,
      currentInningsIndex: state.currentInningsIndex,
      matchStatus: state.matchStatus,
    }

    persist(newState)
    set({ ...newState, screen: 'live', redoStack: [] })
  },

  addPlayer: (teamId, name) => {
    const state = get()
    const { match } = state
    if (!match) return { ok: false, error: 'No active match' }
    const trimmedName = name.trim()
    if (!trimmedName) return { ok: false, error: 'Player name cannot be empty' }
    const team = match.team1.id === teamId ? match.team1 : match.team2.id === teamId ? match.team2 : null
    if (!team) return { ok: false, error: 'Team not found' }
    if (team.players.some((player) => player.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      return { ok: false, error: 'A player with that name is already on the team' }
    }
    const linkedPoolPlayer = addOrFindPoolPlayer(trimmedName, state.playerPool)
    const addedPlayer = {
      id: generateId(), name: trimmedName, poolId: linkedPoolPlayer.player.id,
      ...(linkedPoolPlayer.player.role ? { role: linkedPoolPlayer.player.role } : {}),
    }
    const updatedTeam: Team = { ...team, players: [...team.players, addedPlayer] }
    const team1 = teamId === match.team1.id ? updatedTeam : match.team1
    const team2 = teamId === match.team2.id ? updatedTeam : match.team2
    const updatedMatch: Match = {
      ...match,
      team1,
      team2,
      playersPerTeam: Math.max(team1.players.length, team2.players.length),
    }
    const newState: MatchState = {
      match: updatedMatch,
      innings: state.innings,
      currentInningsIndex: state.currentInningsIndex,
      matchStatus: state.matchStatus,
    }
    persist(newState)
    savePlayerPool(linkedPoolPlayer.pool)
    set({ ...newState, redoStack: [], playerPool: linkedPoolPlayer.pool })
    return { ok: true }
  },

  removePlayer: (teamId, playerId) => {
    const state = get()
    const { match, innings } = state
    if (!match) return { ok: false, error: 'No active match' }
    const team = match.team1.id === teamId ? match.team1 : match.team2.id === teamId ? match.team2 : null
    if (!team) return { ok: false, error: 'Team not found' }
    if (!team.players.some((player) => player.id === playerId)) return { ok: false, error: 'Player not found' }
    if (playerId === match.joker?.playerId) return { ok: false, error: 'Use the joker settings to remove the joker' }
    if (isPlayerInvolved(innings, playerId)) return { ok: false, error: 'Already batted, bowled or fielded' }
    if (team.players.length <= 2) return { ok: false, error: 'Each team must have at least 2 players' }
    const updatedTeam: Team = {
      ...team,
      players: team.players.filter((player) => player.id !== playerId),
      ...(team.captainId === playerId ? { captainId: undefined } : {}),
    }
    const team1 = teamId === match.team1.id ? updatedTeam : match.team1
    const team2 = teamId === match.team2.id ? updatedTeam : match.team2
    const updatedMatch: Match = {
      ...match,
      team1,
      team2,
      playersPerTeam: Math.max(team1.players.length, team2.players.length),
    }
    const capacityError = getBowlingCapacityError(updatedMatch)
    if (capacityError) return { ok: false, error: capacityError }
    const newState: MatchState = {
      match: updatedMatch,
      innings: state.innings,
      currentInningsIndex: state.currentInningsIndex,
      matchStatus: state.matchStatus,
    }
    persist(newState)
    set({ ...newState, redoStack: [] })
    return { ok: true }
  },

  updateMatchSettings: ({ overs, wicketLimit }) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return { ok: false, error: 'No active match' }
    if (overs !== undefined && (!Number.isInteger(overs) || overs < 1 || overs > 20)) {
      return { ok: false, error: 'Overs must be between 1 and 20' }
    }
    if (wicketLimit !== undefined && (!Number.isInteger(wicketLimit) || wicketLimit < 1 || wicketLimit > 10)) {
      return { ok: false, error: 'Wickets must be between 1 and 10' }
    }
    const candidateMatch: Match = {
      ...match,
      ...(overs !== undefined ? { overs } : {}),
      ...(wicketLimit !== undefined ? { wicketLimit } : {}),
      ...(overs !== undefined && match.rules ? {
        rules: { ...match.rules, maxOversPerBowler: Math.min(match.rules.maxOversPerBowler ?? 0, overs) },
      } : {}),
    }
    const capacityError = getBowlingCapacityError(candidateMatch)
    if (capacityError) return { ok: false, error: capacityError }
    for (let index = 0; index < innings.length; index++) {
      const inn = innings[index]
      if (!(inn.events?.length)) continue
      const currentDerived = deriveForInnings(match, innings, index)
      const candidateDerived = deriveForInnings(candidateMatch, innings, index)
      if (candidateDerived.errors.length > currentDerived.errors.length) {
        return { ok: false, error: 'That setting would make an innings invalid' }
      }
      const isFinished = index < currentInningsIndex || inn.status === 'complete'
      if (isFinished && (!currentDerived.isComplete || !candidateDerived.isComplete ||
        candidateDerived.completeReason !== currentDerived.completeReason)) {
        return { ok: false, error: 'That would change an innings that is already finished' }
      }
    }

    const nextInnings = [...innings]
    if (nextInnings[currentInningsIndex]) {
      nextInnings[currentInningsIndex] = syncInnings(
        nextInnings[currentInningsIndex], candidateMatch, nextInnings, currentInningsIndex,
      )
    }
    const liveDerived = deriveForInnings(candidateMatch, nextInnings, currentInningsIndex)
    const nextMatchStatus: MatchStatus = liveDerived.isComplete
      ? currentInningsIndex === 0 ? 'innings_break' : 'complete'
      : state.matchStatus
    const newState: MatchState = {
      match: candidateMatch,
      innings: nextInnings,
      currentInningsIndex,
      matchStatus: nextMatchStatus,
    }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (state.matchStatus === 'live' && nextMatchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  updateJokerSettings: (settings) => {
    const state = get()
    const { match } = state
    if (!match?.joker) return { ok: false, error: 'There is no joker in this match' }
    const candidate: Match = {
      ...match,
      joker: {
        ...match.joker,
        ...(settings.canBat !== undefined ? { canBat: settings.canBat } : {}),
        ...(settings.canBowl !== undefined ? { canBowl: settings.canBowl } : {}),
      },
    }
    const capacityError = getBowlingCapacityError(candidate)
    if (capacityError) return { ok: false, error: capacityError }
    const error = validateMatchChange(match, candidate, state.innings, state.currentInningsIndex)
    if (error) return { ok: false, error }
    const nextState = syncChangedMatch(candidate, state.innings, state.currentInningsIndex, state.matchStatus)
    const currentInnings = nextState.innings[state.currentInningsIndex]
    if (settings.canBowl === false && currentInnings?.currentBowlerId === match.joker.playerId) {
      nextState.innings[state.currentInningsIndex] = {
        ...currentInnings,
        currentBowlerId: '',
        pendingBowlerSelection: true,
      }
    }
    persist(nextState)
    set({ ...nextState, redoStack: [] })
    if (state.matchStatus === 'live' && nextState.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  updateMatchRules: (settings) => {
    const state = get()
    if (!state.match) return { ok: false, error: 'No active match' }
    if (settings.bouncersPerOver !== undefined &&
      (!Number.isInteger(settings.bouncersPerOver) || settings.bouncersPerOver < 0 || settings.bouncersPerOver > 6)) {
      return { ok: false, error: 'Bouncers per over must be an integer from 0 to 6' }
    }
    if (settings.wideRuns !== undefined && (!Number.isInteger(settings.wideRuns) || settings.wideRuns < 0 || settings.wideRuns > 2)) {
      return { ok: false, error: 'Runs for a wide must be an integer from 0 to 2' }
    }
    if (settings.noBallRuns !== undefined && (!Number.isInteger(settings.noBallRuns) || settings.noBallRuns < 0 || settings.noBallRuns > 2)) {
      return { ok: false, error: 'Runs for a no-ball must be an integer from 0 to 2' }
    }
    if (settings.maxOversPerBowler !== undefined &&
      (!Number.isInteger(settings.maxOversPerBowler) || settings.maxOversPerBowler < 0 || settings.maxOversPerBowler > state.match.overs)) {
      return { ok: false, error: `Max overs per bowler must be an integer from 0 to ${state.match.overs}` }
    }
    const candidate: Match = {
      ...state.match,
      rules: {
        ...state.match.rules,
        freeHitAfterNoBall: settings.freeHitAfterNoBall ?? state.match.rules?.freeHitAfterNoBall ?? true,
        freeHitAfterWide: settings.freeHitAfterWide ?? state.match.rules?.freeHitAfterWide ?? false,
        wideRuns: settings.wideRuns ?? state.match.rules?.wideRuns ?? 1,
        noBallRuns: settings.noBallRuns ?? state.match.rules?.noBallRuns ?? 1,
        lastManStands: settings.lastManStands ?? state.match.rules?.lastManStands ?? false,
        bouncersPerOver: settings.bouncersPerOver ?? state.match.rules?.bouncersPerOver ?? 2,
        bouncerOverLimitIsNoBall: settings.bouncerOverLimitIsNoBall ?? state.match.rules?.bouncerOverLimitIsNoBall ?? false,
        maxOversPerBowler: settings.maxOversPerBowler ?? state.match.rules?.maxOversPerBowler ?? 0,
      },
    }
    const validationError = validateMatchChange(state.match, candidate, state.innings, state.currentInningsIndex)
    if (validationError) return { ok: false, error: validationError }
    const capacityError = getBowlingCapacityError(candidate)
    if (capacityError) return { ok: false, error: capacityError }
    const nextState = syncChangedMatch(candidate, state.innings, state.currentInningsIndex, state.matchStatus)
    persist(nextState)
    set({ ...nextState, redoStack: [] })
    if (state.matchStatus === 'live' && nextState.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  updateMatchDetails: (details) => {
    const state = get()
    if (!state.match) return { ok: false, error: 'No active match' }
    if (details.playedAt !== undefined && !Number.isFinite(Date.parse(details.playedAt))) return { ok: false, error: 'Enter a valid date' }
    const next = { ...state.match.details }
    for (const key of ['venue', 'umpire', 'scorer'] as const) {
      if (details[key] === undefined) continue
      const value = details[key]!.trim()
      if (value) next[key] = value
      else delete next[key]
    }
    if (details.playedAt !== undefined) next.playedAt = details.playedAt
    const match = { ...state.match, details: next }
    persist({ match, innings: state.innings, currentInningsIndex: state.currentInningsIndex, matchStatus: state.matchStatus })
    set({ match, redoStack: [] })
    return { ok: true }
  },

  applyPresetToMatch: (name) => get().updateMatchRules(RULE_PRESETS[name]),

  setJoker: (name, canBat, canBowl) => {
    const state = get()
    const { match } = state
    if (!match) return { ok: false, error: 'No active match' }
    if (match.joker) return { ok: false, error: 'This match already has a joker' }
    const trimmedName = name.trim()
    if (!trimmedName) return { ok: false, error: 'Joker name cannot be empty' }
    if ([...match.team1.players, ...match.team2.players].some((player) =>
      player.name.trim().toLocaleLowerCase() === trimmedName.toLocaleLowerCase())) {
      return { ok: false, error: 'The joker has the same name as a team player' }
    }

    const linked = addOrFindPoolPlayer(trimmedName, state.playerPool)
    const jokerPlayer = {
      id: generateId(),
      name: linked.player.name,
      poolId: linked.player.id,
      ...(linked.player.role ? { role: linked.player.role } : {}),
    }
    const candidate: Match = {
      ...match,
      team1: { ...match.team1, players: [...match.team1.players, jokerPlayer] },
      team2: { ...match.team2, players: [...match.team2.players, jokerPlayer] },
      joker: { playerId: jokerPlayer.id, canBat, canBowl },
    }
    const capacityError = getBowlingCapacityError(candidate)
    if (capacityError) return { ok: false, error: capacityError }
    const error = validateMatchChange(match, candidate, state.innings, state.currentInningsIndex)
    if (error) return { ok: false, error }
    if (linked.added) savePlayerPool(linked.pool)
    const nextState = syncChangedMatch(candidate, state.innings, state.currentInningsIndex, state.matchStatus)
    persist(nextState)
    set({ ...nextState, playerPool: linked.pool, redoStack: [] })
    if (state.matchStatus === 'live' && nextState.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  removeJoker: () => {
    const state = get()
    const { match } = state
    if (!match?.joker) return { ok: false, error: 'There is no joker in this match' }
    const jokerId = match.joker.playerId
    if (isPlayerInvolved(state.innings, jokerId)) {
      return { ok: false, error: 'The joker already played. Turn off Can bat and Can bowl instead.' }
    }
    const candidate: Match = {
      ...match,
      team1: {
        ...match.team1,
        players: match.team1.players.filter((player) => player.id !== jokerId),
        ...(match.team1.captainId === jokerId ? { captainId: undefined } : {}),
      },
      team2: {
        ...match.team2,
        players: match.team2.players.filter((player) => player.id !== jokerId),
        ...(match.team2.captainId === jokerId ? { captainId: undefined } : {}),
      },
      joker: undefined,
    }
    const error = validateMatchChange(match, candidate, state.innings, state.currentInningsIndex)
    if (error) return { ok: false, error }
    const nextState = syncChangedMatch(candidate, state.innings, state.currentInningsIndex, state.matchStatus)
    persist(nextState)
    set({ ...nextState, redoStack: [] })
    if (state.matchStatus === 'live' && nextState.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  undoLastBall: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return

    if (state.matchStatus === 'innings_break') {
      const firstInnings = innings[0]
      const events = firstInnings?.events ?? []
      let lastIndex = -1
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].type !== 'openers') {
          lastIndex = i
          break
        }
      }
      if (lastIndex < 0) return
      const removedEvent = events[lastIndex]
      const recomputed = recomputeEventChange(match, innings, 0, events.filter((_, index) => index !== lastIndex))
      const newState: MatchState = {
        match,
        innings: recomputed.innings,
        currentInningsIndex: 0,
        matchStatus: 'live',
      }
      persist(newState)
      set({ ...newState, screen: 'live', redoStack: [...state.redoStack, removedEvent] })
      return
    }

    if (currentInningsIndex === 1 && !(innings[1]?.events ?? []).some((event) => event.type === 'ball')) {
      const newState: MatchState = {
        match,
        innings: innings.slice(0, 1),
        currentInningsIndex: 0,
        matchStatus: 'innings_break',
      }
      persist(newState)
      set({ ...newState, screen: 'live' })
      return
    }

    const current = innings[currentInningsIndex]
    const events = current.events ?? []

    let lastIndex = -1
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i].type !== 'openers') {
        lastIndex = i
        break
      }
    }
    if (lastIndex === -1) {
      return
    }
    const removedEvent = events[lastIndex]
    const eventsWithoutLast = events.filter((_, index) => index !== lastIndex)
    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, eventsWithoutLast)
    const newState: MatchState = {
      match,
      innings: recomputed.innings,
      currentInningsIndex,
      matchStatus: recomputed.matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [...state.redoStack, removedEvent] })
  },

  redoLastBall: () => {
    const state = get()
    const { match, innings, currentInningsIndex, redoStack } = state
    const event = redoStack.at(-1)
    if (!match || !event) return
    const current = innings[currentInningsIndex]
    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, [...(current.events ?? []), event], false)
    if (event.type === 'ball') {
      const derived = deriveForInnings(match, recomputed.innings, currentInningsIndex)
      if (!derived.needsNewBowler && !derived.isComplete) {
        const updatedInnings = [...recomputed.innings]
        const updatedCurrent = updatedInnings[currentInningsIndex]!
        updatedInnings[currentInningsIndex] = {
          ...updatedCurrent,
          currentBowlerId: event.bowlerId,
          pendingBowlerSelection: false,
        }
        recomputed.innings = updatedInnings
      }
    }
    const newState: MatchState = {
      match,
      innings: recomputed.innings,
      currentInningsIndex,
      matchStatus: recomputed.matchStatus,
    }
    persist(newState)
    set({ ...newState, redoStack: redoStack.slice(0, -1) })
    if (recomputed.matchStatus === 'complete') get().finishMatch()
  },

  deleteEvent: (eventId) => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match) return { ok: false, error: 'No active match' }
    const current = innings[currentInningsIndex]
    const events = current.events ?? []
    const eventIndex = events.findIndex((event) => event.id === eventId)
    if (eventIndex < 0) return { ok: false, error: 'Event not found in this innings' }
    const event = events[eventIndex]
    if (event.type === 'openers') return { ok: false, error: 'Openers cannot be deleted' }
    if (event.type === 'endInnings') return { ok: false, error: 'Innings end cannot be deleted' }
    if (event.type !== 'ball' && event.type !== 'swapEnds' && event.type !== 'retiredHurt' && event.type !== 'penalty' && event.type !== 'dismissal') {
      return { ok: false, error: 'This event cannot be deleted' }
    }

    const currentErrors = deriveForInnings(match, innings, currentInningsIndex).errors
    const eventsAfterDelete = events.filter((_, index) => index !== eventIndex)
    const candidateInnings = [...innings]
    candidateInnings[currentInningsIndex] = { ...current, events: eventsAfterDelete }
    const candidateErrors = deriveForInnings(match, candidateInnings, currentInningsIndex).errors
    if (candidateErrors.length > currentErrors.length) {
      const error = candidateErrors.find((message, index) => !currentErrors.includes(message) || index >= currentErrors.length)
      return { ok: false, error: error ?? candidateErrors[currentErrors.length] ?? 'Deleting this event makes the innings invalid' }
    }

    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, eventsAfterDelete)
    const newState: MatchState = {
      match,
      innings: recomputed.innings,
      currentInningsIndex,
      matchStatus: recomputed.matchStatus,
    }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (recomputed.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  reopenFinishedMatch: (historyId) => {
    const state = get()
    const historyEntry = loadMatchHistory().find((entry) => entry.id === historyId)
    if (!historyEntry) return { ok: false, error: 'Match not found in History' }
    if (hasResumableMatch() || (state.match && state.matchStatus !== 'complete' && state.matchStatus !== 'setup')) {
      return { ok: false, error: 'Finish or discard the match in progress first' }
    }
    if (!historyEntry.match || !historyEntry.innings || historyEntry.innings.length < 2 ||
      !Array.isArray(historyEntry.innings[0]?.events) || !Array.isArray(historyEntry.innings[1]?.events)) {
      return { ok: false, error: 'This History entry cannot be reopened' }
    }

    const match = JSON.parse(JSON.stringify(historyEntry.match)) as Match
    if (!getMatchId(match)) (match as Match & { id: string }).id = generateId()
    const innings = JSON.parse(JSON.stringify(historyEntry.innings)) as Innings[]
    const secondEvents = innings[1]!.events ?? []
    let lastIndex = -1
    for (let i = secondEvents.length - 1; i >= 0; i--) {
      if (secondEvents[i].type !== 'openers') {
        lastIndex = i
        break
      }
    }
    if (lastIndex < 0) return { ok: false, error: 'There is no second-innings ball to undo' }

    const removedEvent = secondEvents[lastIndex]!
    innings[1] = { ...innings[1]!, events: secondEvents.filter((_, index) => index !== lastIndex) }
    const recomputed = recomputeEventChange(match, innings, 1, innings[1]!.events ?? [])
    const newState: MatchState = {
      match,
      innings: recomputed.innings,
      currentInningsIndex: 1,
      matchStatus: 'live',
    }

    deleteFromHistory(historyId)
    persist(newState)
    set({
      ...newState,
      screen: 'live',
      showScorecard: false,
      selectedHistoryMatchId: null,
      matchHistory: loadMatchHistory(),
      redoStack: [...state.redoStack, removedEvent],
    })
    return { ok: true }
  },

  editEvent: (eventId, replacement) => {
    const { match, innings, currentInningsIndex } = get()
    if (!match) return { ok: false, error: 'No active match' }
    const current = innings[currentInningsIndex]
    const events = current.events ?? []
    const index = events.findIndex((event) => event.id === eventId)
    if (index < 0 || events[index].type !== 'ball') {
      return { ok: false, error: 'Ball not found in this innings' }
    }
    const bowlingTeam = current.bowlingTeamId === match.team1.id ? match.team1 : match.team2
    if (!bowlingTeam.players.some((player) => player.id === replacement.bowlerId)) {
      return { ok: false, error: 'Bowler must be from the bowling team' }
    }
    const context = getBallContextBefore(match, innings, currentInningsIndex, events.slice(0, index))
    const validationError = validateBallInput(sparseBallInput(replacement), context)
    if (validationError) return { ok: false, error: validationError }
    const updatedEvents = [...events]
    updatedEvents[index] = { ...replacement, type: 'ball', id: eventId }
    const engineError = firstNewEngineError(match, innings, currentInningsIndex, updatedEvents)
    if (engineError) return { ok: false, error: engineError }
    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, updatedEvents)
    const newState: MatchState = { match, innings: recomputed.innings, currentInningsIndex, matchStatus: recomputed.matchStatus }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (recomputed.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  insertEvent: (afterEventId, ball) => {
    const { match, innings, currentInningsIndex } = get()
    if (!match) return { ok: false, error: 'No active match' }
    const current = innings[currentInningsIndex]
    const events = current.events ?? []
    const bowlingTeam = current.bowlingTeamId === match.team1.id ? match.team1 : match.team2
    if (!bowlingTeam.players.some((player) => player.id === ball.bowlerId)) {
      return { ok: false, error: 'Bowler must be from the bowling team' }
    }
    const openerIndex = events.findIndex((event) => event.type === 'openers')
    const anchorIndex = afterEventId === null
      ? openerIndex
      : events.findIndex((event) => event.id === afterEventId)
    if (anchorIndex < 0) return { ok: false, error: 'Insertion point not found in this innings' }
    const index = anchorIndex + 1
    const inserted: BallEvent = { ...ball, type: 'ball', id: generateId() }
    const context = getBallContextBefore(match, innings, currentInningsIndex, events.slice(0, index))
    const validationError = validateBallInput(sparseBallInput(inserted), context)
    if (validationError) return { ok: false, error: validationError }
    const updatedEvents = [...events]
    updatedEvents.splice(index, 0, inserted)
    const engineError = firstNewEngineError(match, innings, currentInningsIndex, updatedEvents)
    if (engineError) return { ok: false, error: engineError }
    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, updatedEvents)
    const newState: MatchState = { match, innings: recomputed.innings, currentInningsIndex, matchStatus: recomputed.matchStatus }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (recomputed.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  editOpeners: (strikerId, nonStrikerId) => {
    const { match, innings, currentInningsIndex } = get()
    if (!match) return { ok: false, error: 'No active match' }
    if (!strikerId || !nonStrikerId || strikerId === nonStrikerId) {
      return { ok: false, error: 'Choose two different opening batters' }
    }
    const current = innings[currentInningsIndex]
    const events = current.events ?? []
    const index = events.findIndex((event) => event.type === 'openers')
    if (index < 0) return { ok: false, error: 'Opening batters have not been selected' }
    const updatedEvents = [...events]
    const opener = events[index]
    if (opener.type !== 'openers') return { ok: false, error: 'Opening batters have not been selected' }
    updatedEvents[index] = { ...opener, strikerId, nonStrikerId }
    const engineError = firstNewEngineError(match, innings, currentInningsIndex, updatedEvents)
    if (engineError) return { ok: false, error: engineError }
    const recomputed = recomputeEventChange(match, innings, currentInningsIndex, updatedEvents)
    const newState: MatchState = { match, innings: recomputed.innings, currentInningsIndex, matchStatus: recomputed.matchStatus }
    persist(newState)
    set({ ...newState, redoStack: [] })
    if (recomputed.matchStatus === 'complete') get().finishMatch()
    return { ok: true }
  },

  startSecondInnings: () => {
    const state = get()
    const { match, innings } = state
    if (!match || state.matchStatus !== 'innings_break') return

    const firstInnings = innings[0]
    const battingTeamId = firstInnings.bowlingTeamId
    const bowlingTeamId = firstInnings.battingTeamId
    const battingTeam =
      battingTeamId === match.team1.id ? match.team1 : match.team2

    const secondInnings = createInitialInnings(
      battingTeamId,
      bowlingTeamId,
      battingTeam,
    )
    secondInnings.events = []

    const synced = syncInnings(
      secondInnings,
      match,
      [...innings, secondInnings],
      1,
    )

    const newState: MatchState = {
      match,
      innings: [...innings, synced],
      currentInningsIndex: 1,
      matchStatus: 'live',
    }

    persist(newState)
    set({ ...newState, screen: 'live' })
  },

  finishMatch: () => {
    const state = get()
    const { match, innings } = state
    if (!match) return

    const result = getMatchResultFromState(match, innings)
    const team1Idx = innings.findIndex((i) => i.battingTeamId === match.team1.id)
    const team2Idx = innings.findIndex((i) => i.battingTeamId === match.team2.id)
    const team1Summary =
      team1Idx >= 0 ? getInningsSummary(match, innings, team1Idx) : null
    const team2Summary =
      team2Idx >= 0 ? getInningsSummary(match, innings, team2Idx) : null
    const potm = getPlayerOfTheMatch(match, innings)

    const summary: CompletedMatchSummary = {
      id: generateId(),
      date: match.details?.playedAt ?? new Date().toISOString(),
      title: match.title,
      winnerName: result.winnerName ?? 'Tie',
      resultText: result.text,
      team1Name: match.team1.name,
      team1Score: team1Summary
        ? formatScore(team1Summary.runs, team1Summary.wickets)
        : '-',
      team2Name: match.team2.name,
      team2Score: team2Summary
        ? formatScore(team2Summary.runs, team2Summary.wickets)
        : '-',
      match: JSON.parse(JSON.stringify(match)),
      innings: JSON.parse(JSON.stringify(innings)),
      potm,
      ...(match.superOverOf ? { isSuperOver: true, superOverOf: match.superOverOf } : {}),
    }

    saveToHistory(summary)
    clearCurrentMatch()

    set({
      matchStatus: 'complete',
      screen: 'summary',
      matchHistory: [summary, ...state.matchHistory.filter((entry) => entry.id !== summary.id)],
      redoStack: [],
    })
  },

  swapBatsmen: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return { ok: false, error: 'No live match' }

    const current = innings[currentInningsIndex]
    const currentDerived = deriveForInnings(match, innings, currentInningsIndex)
    if (match.rules?.lastManStands && !currentDerived.nonStrikerId && !currentDerived.needsNewBatter) {
      return { ok: false, error: 'No partner to swap with' }
    }
    const swapEvent: InningsEvent = {
      id: generateId(),
      type: 'swapEnds',
    }

    const updatedCurrent: Innings = {
      ...current,
      events: [...(current.events ?? []), swapEvent],
    }

    const synced = syncInnings(
      updatedCurrent,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const derived = deriveForInnings(match, newInnings, currentInningsIndex)
    const matchStatus: MatchStatus = derived.isComplete
      ? currentInningsIndex === 0
        ? 'innings_break'
        : 'complete'
      : state.matchStatus

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
    return { ok: true }
  },

  endInningsEarly: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return

    const current = innings[currentInningsIndex]
    const endEvent: InningsEvent = {
      id: generateId(),
      type: 'endInnings',
    }

    const updatedCurrent: Innings = {
      ...current,
      events: [...(current.events ?? []), endEvent],
    }

    const synced = syncInnings(
      updatedCurrent,
      match,
      innings,
      currentInningsIndex,
    )
    const newInnings = [...innings]
    newInnings[currentInningsIndex] = synced

    const matchStatus: MatchStatus =
      currentInningsIndex === 0 ? 'innings_break' : 'complete'

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus,
    }

    persist(newState)
    set({ ...newState, redoStack: [] })
    if (matchStatus === 'complete') {
      get().finishMatch()
    }
  },

  changeBowlerRequest: () => {
    const state = get()
    const { match, innings, currentInningsIndex } = state
    if (!match || state.matchStatus !== 'live') return

    const current = innings[currentInningsIndex]
    const updated: Innings = {
      ...current,
      pendingBowlerSelection: true,
    }

    const newInnings = [...innings]
    newInnings[currentInningsIndex] = updated

    const newState: MatchState = {
      match,
      innings: newInnings,
      currentInningsIndex,
      matchStatus: state.matchStatus,
    }

    persist(newState)
    set(newState)
  },
}))
