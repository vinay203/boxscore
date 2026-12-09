import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import toast from 'react-hot-toast'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Input } from './ui/Input'
import { PageTransition } from './ui/PageTransition'
import { StepIndicator } from './ui/StepIndicator'
import { Stepper } from './ui/Stepper'
import { findDuplicateTypedName, useMatchStore } from '../store/matchStore'
import { detectPreset } from '../engine'
import type { PlayerRole } from '../types'

const roleChoices: (PlayerRole | null)[] = [null, 'batsman', 'bowler', 'allrounder', 'wicketkeeper']
const roleShort: Record<PlayerRole, string> = {
  batsman: 'Bat', bowler: 'Bowl', allrounder: 'AR', wicketkeeper: 'WK',
}

export function MatchSetupScreen() {
  const {
    setupStep,
    setupInitialStep,
    setupDraft,
    updateSetupDraft,
    applyPresetToDraft,
    setSetupStep,
    startMatch,
    resetToHome,
    savedTeams,
    playerPool,
    applySavedTeamToDraft,
    saveTeamFromDraft,
  } = useMatchStore()

  const [coinFlipped, setCoinFlipped] = useState(false)
  const [coinResult, setCoinResult] = useState<1 | 2 | null>(null)
  const [flipping, setFlipping] = useState(false)
  const [teamSaveError, setTeamSaveError] = useState('')

  useEffect(() => { setSetupStep(setupInitialStep) }, [setSetupStep, setupInitialStep])

  const handlePlayersChange = (count: number) => {
    const resize = (arr: string[]) => {
      const next = [...arr]
      while (next.length < count) next.push('')
      return next.slice(0, count)
    }
    updateSetupDraft({
      playersPerTeam: count,
      team1Players: resize(setupDraft.team1Players),
      team2Players: resize(setupDraft.team2Players),
    })
  }

  const flipCoin = () => {
    if (flipping) return
    setFlipping(true)
    setCoinFlipped(false)
    setCoinResult(null)
    setTimeout(() => {
      const winner: 1 | 2 = Math.random() < 0.5 ? 1 : 2
      setCoinResult(winner)
      setCoinFlipped(true)
      setFlipping(false)
      updateSetupDraft({ tossWinnerTeam: winner })
    }, 2000)
  }

  const coveredOvers = setupDraft.maxOversPerBowler * setupDraft.playersPerTeam
  const bowlingCapacityError = setupDraft.maxOversPerBowler > 0 && coveredOvers < setupDraft.overs
    ? `With ${setupDraft.playersPerTeam} possible bowlers, a maximum of ${setupDraft.maxOversPerBowler} ${setupDraft.maxOversPerBowler === 1 ? 'over' : 'overs'} each only covers ${coveredOvers} overs.`
    : ''
  const canProceedStep1 = setupDraft.overs > 0 && setupDraft.wicketLimit > 0 && !bowlingCapacityError
  const duplicateTeam1Name = findDuplicateTypedName(setupDraft.team1Players)
  const duplicateTeam2Name = findDuplicateTypedName(setupDraft.team2Players)
  const canProceedStep2 = setupDraft.team1Name.trim().length > 0 && !duplicateTeam1Name
  const canProceedStep3 = setupDraft.team2Name.trim().length > 0 && !duplicateTeam2Name
  const jokerNameKey = setupDraft.jokerName.trim().toLocaleLowerCase()
  const jokerNameMatchesTeamPlayer = !!jokerNameKey && [...setupDraft.team1Players, ...setupDraft.team2Players]
    .some((name) => name.trim().toLocaleLowerCase() === jokerNameKey)
  const canStart =
    setupDraft.tossWinnerTeam !== null &&
    (setupDraft.tossChoice === 'bat' || setupDraft.tossChoice === 'field') &&
    !jokerNameMatchesTeamPlayer

  const saveTeam = (teamNo: 1 | 2) => {
    const result = saveTeamFromDraft(teamNo)
    if (result.ok) {
      setTeamSaveError('')
      toast.success(result.updated ? 'Team updated' : 'Team saved')
    } else {
      setTeamSaveError(result.error ?? 'Could not save team')
    }
  }

  const renderPlayerSetup = (teamNo: 1 | 2) => {
    const isTeam1 = teamNo === 1
    const teamPlayers = isTeam1 ? setupDraft.team1Players : setupDraft.team2Players
    const teamRoles = isTeam1 ? setupDraft.team1Roles : setupDraft.team2Roles
    const captainIndex = isTeam1 ? setupDraft.team1CaptainIndex : setupDraft.team2CaptainIndex
    const duplicateName = isTeam1 ? duplicateTeam1Name : duplicateTeam2Name
    const namesAlreadyTyped = new Set([...setupDraft.team1Players, ...setupDraft.team2Players]
      .map((player) => player.trim().toLocaleLowerCase()).filter(Boolean))
    if (jokerNameKey) namesAlreadyTyped.add(jokerNameKey)
    const availablePlayers = [...playerPool]
      .filter((player) => !namesAlreadyTyped.has(player.name.trim().toLocaleLowerCase()))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
    const updateTeamSlots = (players: string[], roles: (PlayerRole | null)[]) => updateSetupDraft(isTeam1
      ? { team1Players: players, team1Roles: roles }
      : { team2Players: players, team2Roles: roles })
    const setRole = (index: number, role: PlayerRole | null) => {
      const roles = [...teamRoles]
      roles[index] = role
      updateSetupDraft(isTeam1 ? { team1Roles: roles } : { team2Roles: roles })
    }
    const setCaptain = (index: number) => updateSetupDraft(isTeam1
      ? { team1CaptainIndex: captainIndex === index ? null : index }
      : { team2CaptainIndex: captainIndex === index ? null : index })
    const addSavedPlayer = (player: (typeof playerPool)[number]) => {
      const emptyIndex = teamPlayers.findIndex((player) => !player.trim())
      if (emptyIndex < 0) return
      const next = [...teamPlayers]
      next[emptyIndex] = player.name
      const nextRoles = [...teamRoles]
      nextRoles[emptyIndex] = player.role ?? null
      updateTeamSlots(next, nextRoles)
    }

    return (
      <>
        {savedTeams.length > 0 && (
          <div className="mt-4">
            <p className="text-xs text-gray-500 mb-1.5">Saved teams</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {savedTeams.map((team) => (
                <button key={team.id} type="button" onClick={() => applySavedTeamToDraft(teamNo, team.id)} className="toss-btn whitespace-nowrap" style={{ padding: '7px 10px', fontSize: '11px' }}>
                  {team.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {playerPool.length > 0 && (
          <div className="mt-3">
            <p className="text-xs text-gray-500 mb-1.5">Saved players</p>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {availablePlayers.map((player) => (
                <button key={player.id} type="button" onClick={() => addSavedPlayer(player)} className="toss-btn whitespace-nowrap" style={{ padding: '7px 10px', fontSize: '11px' }}>
                  {player.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="mt-4 space-y-2">
          {teamPlayers.map((player, index) => (
            <div key={index} className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <Input placeholder={`Player ${index + 1}`} value={player} onChange={(event) => {
                  const next = [...teamPlayers]
                  next[index] = event.target.value
                  const roles = [...teamRoles]
                  if (!event.target.value.trim()) roles[index] = null
                  updateSetupDraft(isTeam1
                    ? { team1Players: next, team1Roles: roles, ...(captainIndex === index && !event.target.value.trim() ? { team1CaptainIndex: null } : {}) }
                    : { team2Players: next, team2Roles: roles, ...(captainIndex === index && !event.target.value.trim() ? { team2CaptainIndex: null } : {}) })
                }} />
              </div>
              <button
                type="button"
                disabled={!player.trim()}
                onClick={() => {
                  const current = teamRoles[index] ?? null
                  setRole(index, roleChoices[(roleChoices.indexOf(current) + 1) % roleChoices.length]!)
                }}
                aria-label={`Role: ${teamRoles[index] ? roleShort[teamRoles[index]!] : 'none'}`}
                className="toss-btn flex-shrink-0"
                style={{ width: '48px', height: '32px', minWidth: '48px', padding: 0, fontSize: '10px', flex: '0 0 48px' }}
              >{teamRoles[index] ? roleShort[teamRoles[index]!] : 'Role'}</button>
              <button
                type="button"
                disabled={!player.trim()}
                onClick={() => setCaptain(index)}
                aria-label={`Set ${player || `Player ${index + 1}`} as captain`}
                className={`toss-btn ${captainIndex === index ? 'selected' : ''}`}
                style={{ width: '32px', height: '32px', minWidth: '32px', padding: 0, borderRadius: '50%', fontSize: '11px', flex: '0 0 32px' }}
              >C</button>
            </div>
          ))}
        </div>
        {duplicateName && (
          <p className="mt-2 text-xs text-red-600">Two players are named {duplicateName}. Use different names, for example {duplicateName} K and {duplicateName} S.</p>
        )}
        <button type="button" onClick={() => saveTeam(teamNo)} className="mt-3 text-xs font-medium text-gray-500 hover:text-gray-900 btn-press">
          Save this team
        </button>
        {teamSaveError && <p className="mt-1 text-xs text-red-600">{teamSaveError}</p>}
      </>
    )
  }

  return (
    <PageTransition>
      <button
        type="button"
        onClick={() => (setupStep === 1 ? resetToHome() : setSetupStep((setupStep - 1) as 1 | 2 | 3))}
        className="back-button mb-4 btn-press"
      >
        <ArrowLeft size={16} />
        Back
      </button>

      <StepIndicator current={setupStep} />
      {setupDraft.superOverOf && <p className="text-xs text-gray-500 mb-3">Super Over - 1 over, 2 wickets. Check the players and the toss, then start.</p>}

      {setupStep === 1 && (
        <Card>
          <h2 className="text-lg font-bold mb-4" style={{ color: 'var(--ink)' }}>Match Settings</h2>
          <Input
            label="Match title (optional)"
            placeholder="Sunday Box Cricket"
            value={setupDraft.title}
            onChange={(e) => updateSetupDraft({ title: e.target.value })}
          />
          <Card className="mt-3 p-3">
            <h3 className="text-sm font-semibold mb-2 text-gray-900">Match details (optional)</h3>
            <div className="grid grid-cols-2 gap-2">
              <Input label="Venue" value={setupDraft.venue} onChange={(e) => updateSetupDraft({ venue: e.target.value })} />
              <Input label="Umpire" value={setupDraft.umpire} onChange={(e) => updateSetupDraft({ umpire: e.target.value })} />
              <Input label="Scorer" value={setupDraft.scorer} onChange={(e) => updateSetupDraft({ scorer: e.target.value })} />
              <Input label="Date" type="date" value={new Date(setupDraft.playedAt).toLocaleDateString('en-CA')} onChange={(e) => { if (e.target.value) { const [year, month, day] = e.target.value.split('-').map(Number); updateSetupDraft({ playedAt: new Date(year!, month! - 1, day!, 12).toISOString() }) } }} />
            </div>
          </Card>
          <div className="mt-2">
            <Stepper label="Total overs" value={setupDraft.overs} onChange={(v) => updateSetupDraft({ overs: v, maxOversPerBowler: Math.min(setupDraft.maxOversPerBowler, v) })} min={1} max={20} step={1} />
            <Stepper label="Wickets per innings" value={setupDraft.wicketLimit} onChange={(v) => updateSetupDraft({ wicketLimit: v })} min={1} max={10} />
            <Stepper label="Players per team" value={setupDraft.playersPerTeam} onChange={handlePlayersChange} min={3} max={11} />
          </div>
          <Card className="mt-4">
            <h3 className="text-sm font-semibold mb-2" style={{ color: 'var(--ink)' }}>Match rules</h3>
            <div className="flex flex-wrap gap-2 mb-2">
              {(['standard', 'gully', 'custom'] as const).map((preset) => <button key={preset} type="button" onClick={() => { if (preset !== 'custom') applyPresetToDraft(preset) }} className={`toss-btn ${detectPreset(setupDraft) === preset ? 'selected' : ''}`}>{preset[0]!.toUpperCase() + preset.slice(1)}</button>)}
            </div>
            <p className="text-xs text-gray-400 mb-3">Standard = free hit after no-ball, 2 bouncers per over. Gully = relaxed: no free hit, no bouncer limit.</p>
            <Stepper label="Bouncers per over" value={setupDraft.bouncersPerOver} onChange={(v) => updateSetupDraft({ bouncersPerOver: v })} min={0} max={6} step={1} />
            <button type="button" onClick={() => updateSetupDraft({ bouncerOverLimitIsNoBall: !setupDraft.bouncerOverLimitIsNoBall })} className={`toss-btn mt-2 ${setupDraft.bouncerOverLimitIsNoBall ? 'selected-fill' : ''}`}>Extra bouncer is a no-ball</button>
            <Stepper label="Max overs per bowler (0 = no limit)" value={setupDraft.maxOversPerBowler} onChange={(v) => updateSetupDraft({ maxOversPerBowler: v })} min={0} max={setupDraft.overs} step={1} />
            <div className="flex flex-wrap gap-2 mt-3 mb-2">
              <button type="button" onClick={() => updateSetupDraft({ freeHitAfterNoBall: !setupDraft.freeHitAfterNoBall })} className={`toss-btn ${setupDraft.freeHitAfterNoBall ? 'selected-fill' : ''}`}>Free hit after no-ball</button>
              <button type="button" onClick={() => updateSetupDraft({ freeHitAfterWide: !setupDraft.freeHitAfterWide })} className={`toss-btn ${setupDraft.freeHitAfterWide ? 'selected-fill' : ''}`}>Free hit after wide</button>
            </div>
            <Stepper label="Runs for a wide" value={setupDraft.wideRuns} onChange={(v) => updateSetupDraft({ wideRuns: v })} min={0} max={2} step={1} />
            <Stepper label="Runs for a no-ball" value={setupDraft.noBallRuns} onChange={(v) => updateSetupDraft({ noBallRuns: v })} min={0} max={2} step={1} />
            <button type="button" onClick={() => updateSetupDraft({ lastManStands: !setupDraft.lastManStands })} className={`toss-btn mt-3 ${setupDraft.lastManStands ? 'selected-fill' : ''}`}>Last man stands</button>
            <p className="text-xs text-gray-400 mt-1">The last batter keeps batting alone; the innings ends when everyone is out (set Wickets to the number of players)</p>
            {bowlingCapacityError && <p className="mt-2 text-xs text-red-600">{bowlingCapacityError}</p>}
          </Card>
          <Button fullWidth className="mt-6 flex items-center justify-center gap-2" disabled={!canProceedStep1} onClick={() => setSetupStep(2)}>
            Next <ArrowRight size={18} />
          </Button>
        </Card>
      )}

      {setupStep === 2 && (
        <Card>
          <h2 className="text-lg font-bold mb-4" style={{ color: 'var(--ink)' }}>Team 1 Setup</h2>
          <Input label="Team name" placeholder="Team Alpha" value={setupDraft.team1Name} onChange={(e) => updateSetupDraft({ team1Name: e.target.value })} />
          {renderPlayerSetup(1)}
          <Button fullWidth className="mt-6 flex items-center justify-center gap-2" disabled={!canProceedStep2} onClick={() => setSetupStep(3)}>
            Next <ArrowRight size={18} />
          </Button>
        </Card>
      )}

      {setupStep === 3 && (
        <>
          <Card className="mb-4">
            <h2 className="text-lg font-bold mb-4" style={{ color: 'var(--ink)' }}>Team 2 Setup</h2>
            <Input label="Team name" placeholder="Team Beta" value={setupDraft.team2Name} onChange={(e) => updateSetupDraft({ team2Name: e.target.value })} />
            {renderPlayerSetup(2)}
          </Card>

          <Card className="mb-4">
            <h2 className="text-lg font-bold mb-3" style={{ color: 'var(--ink)' }}>Joker (optional)</h2>
            <Input label="Joker plays for both teams" placeholder="Player name" value={setupDraft.jokerName} onChange={(event) => updateSetupDraft({ jokerName: event.target.value })} />
            {playerPool.length > 0 && (
              <div className="mt-3">
                <p className="text-xs text-gray-500 mb-1.5">Saved players</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {playerPool.filter((player) => ![...setupDraft.team1Players, ...setupDraft.team2Players].some((name) => name.trim().toLocaleLowerCase() === player.name.trim().toLocaleLowerCase())).map((player) => (
                    <button key={player.id} type="button" onClick={() => updateSetupDraft({ jokerName: player.name })} className="toss-btn whitespace-nowrap" style={{ padding: '7px 10px', fontSize: '11px' }}>{player.name}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex gap-2 mt-3">
              <button type="button" onClick={() => updateSetupDraft({ jokerCanBat: !setupDraft.jokerCanBat })} className={`toss-btn ${setupDraft.jokerCanBat ? 'selected-fill' : ''}`}>Can bat</button>
              <button type="button" onClick={() => updateSetupDraft({ jokerCanBowl: !setupDraft.jokerCanBowl })} className={`toss-btn ${setupDraft.jokerCanBowl ? 'selected-fill' : ''}`}>Can bowl</button>
            </div>
            {jokerNameMatchesTeamPlayer && <p className="mt-2 text-xs text-red-600">The joker has the same name as a team player</p>}
          </Card>

          <Card>
            <h2 className="text-lg font-bold mb-4" style={{ color: 'var(--ink)' }}>Toss</h2>
            <div className="flex flex-col items-center gap-4 py-3">
              <button type="button" onClick={flipCoin} disabled={flipping} className={`coin-button btn-press ${flipping || coinFlipped ? 'coin-flip' : ''}`}>
                <span aria-hidden="true">🪙</span>
              </button>
              <p className="text-sm" style={{ color: 'var(--text-subtle)' }}>
                {flipping ? 'Flipping...' : coinResult ? `Team ${coinResult} won the toss` : 'Tap to flip coin'}
              </p>
            </div>

            {coinResult && (
              <div className="mt-2">
                <p className="text-sm font-medium mb-2" style={{ color: 'var(--ink)' }}>Who won the toss?</p>
                <div className="flex gap-2 mb-4">
                  <button type="button" onClick={() => updateSetupDraft({ tossWinnerTeam: 1 })} className={`toss-btn ${setupDraft.tossWinnerTeam === 1 ? 'selected' : ''}`}>
                    {setupDraft.team1Name || 'Team 1'}
                  </button>
                  <button type="button" onClick={() => updateSetupDraft({ tossWinnerTeam: 2 })} className={`toss-btn ${setupDraft.tossWinnerTeam === 2 ? 'selected' : ''}`}>
                    {setupDraft.team2Name || 'Team 2'}
                  </button>
                </div>
                <p className="text-sm font-medium mb-2" style={{ color: 'var(--ink)' }}>Elected to</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => updateSetupDraft({ tossChoice: 'bat' })} className={`toss-btn ${setupDraft.tossChoice === 'bat' ? 'selected-fill' : ''}`}>
                    Bat first
                  </button>
                  <button type="button" onClick={() => updateSetupDraft({ tossChoice: 'field' })} className={`toss-btn ${setupDraft.tossChoice === 'field' ? 'selected-fill' : ''}`}>
                    Field first
                  </button>
                </div>
              </div>
            )}

            <Button fullWidth className="mt-6" disabled={!canProceedStep3 || !canStart} onClick={() => startMatch()}>
              Start Match
            </Button>
          </Card>
        </>
      )}
    </PageTransition>
  )
}
