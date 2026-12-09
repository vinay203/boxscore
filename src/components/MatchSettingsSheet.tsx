import { useState } from 'react'
import { Button } from './ui/Button'
import { BottomSheet } from './ui/BottomSheet'
import { Card } from './ui/Card'
import { Input } from './ui/Input'
import { Stepper } from './ui/Stepper'
import { detectPreset, isPlayerInvolved } from '../engine'
import type { Innings, Match, Team } from '../types'
import { useMatchStore } from '../store/matchStore'

interface Props {
  open: boolean
  match: Match
  innings: Innings[]
  onClose: () => void
}

export function MatchSettingsSheet({ open, match, innings, onClose }: Props) {
  const updateLiveMatchNames = useMatchStore((state) => state.updateLiveMatchNames)
  const addPlayer = useMatchStore((state) => state.addPlayer)
  const removePlayer = useMatchStore((state) => state.removePlayer)
  const updateMatchSettings = useMatchStore((state) => state.updateMatchSettings)
  const updateJokerSettings = useMatchStore((state) => state.updateJokerSettings)
  const updateMatchRules = useMatchStore((state) => state.updateMatchRules)
  const updateMatchDetails = useMatchStore((state) => state.updateMatchDetails)
  const applyPresetToMatch = useMatchStore((state) => state.applyPresetToMatch)
  const addJoker = useMatchStore((state) => state.setJoker)
  const removeJoker = useMatchStore((state) => state.removeJoker)
  const playerPool = useMatchStore((state) => state.playerPool)
  const [team1Name, setTeam1Name] = useState(match.team1.name)
  const [team1Players, setTeam1Players] = useState(match.team1.players.map((player) => player.name))
  const [team2Name, setTeam2Name] = useState(match.team2.name)
  const [team2Players, setTeam2Players] = useState(match.team2.players.map((player) => player.name))
  const [overs, setOvers] = useState(match.overs)
  const [wicketLimit, setWicketLimit] = useState(match.wicketLimit)
  const [bouncersPerOver, setBouncersPerOver] = useState(match.rules?.bouncersPerOver ?? 2)
  const [bouncerOverLimitIsNoBall, setBouncerOverLimitIsNoBall] = useState(match.rules?.bouncerOverLimitIsNoBall ?? false)
  const [maxOversPerBowler, setMaxOversPerBowler] = useState(match.rules?.maxOversPerBowler ?? 0)
  const [freeHitAfterNoBall, setFreeHitAfterNoBall] = useState(match.rules?.freeHitAfterNoBall ?? true)
  const [freeHitAfterWide, setFreeHitAfterWide] = useState(match.rules?.freeHitAfterWide ?? false)
  const [wideRuns, setWideRuns] = useState(match.rules?.wideRuns ?? 1)
  const [noBallRuns, setNoBallRuns] = useState(match.rules?.noBallRuns ?? 1)
  const [lastManStands, setLastManStands] = useState(match.rules?.lastManStands ?? false)
  const [jokerName, setJokerName] = useState('')
  const [jokerCanBat, setJokerCanBat] = useState(match.joker?.canBat ?? true)
  const [jokerCanBowl, setJokerCanBowl] = useState(match.joker?.canBowl ?? true)
  const [addTeam1Name, setAddTeam1Name] = useState('')
  const [addTeam2Name, setAddTeam2Name] = useState('')
  const [error, setError] = useState('')
  const [venue, setVenue] = useState(match.details?.venue ?? '')
  const [umpire, setUmpire] = useState(match.details?.umpire ?? '')
  const [scorer, setScorer] = useState(match.details?.scorer ?? '')
  const [playedAt, setPlayedAt] = useState(match.details?.playedAt ?? new Date().toISOString())

  const applyNames = () => updateLiveMatchNames(team1Name, team1Players, team2Name, team2Players)
  const reloadFromMatch = () => {
    const updated = useMatchStore.getState().match
    if (!updated) return
    setTeam1Name(updated.team1.name)
    setTeam1Players(updated.team1.players.map((player) => player.name))
    setTeam2Name(updated.team2.name)
    setTeam2Players(updated.team2.players.map((player) => player.name))
    setOvers(updated.overs)
    setWicketLimit(updated.wicketLimit)
    setBouncersPerOver(updated.rules?.bouncersPerOver ?? 2)
    setBouncerOverLimitIsNoBall(updated.rules?.bouncerOverLimitIsNoBall ?? false)
    setMaxOversPerBowler(updated.rules?.maxOversPerBowler ?? 0)
    setFreeHitAfterNoBall(updated.rules?.freeHitAfterNoBall ?? true)
    setFreeHitAfterWide(updated.rules?.freeHitAfterWide ?? false)
    setWideRuns(updated.rules?.wideRuns ?? 1)
    setNoBallRuns(updated.rules?.noBallRuns ?? 1)
    setLastManStands(updated.rules?.lastManStands ?? false)
    setVenue(updated.details?.venue ?? '')
    setUmpire(updated.details?.umpire ?? '')
    setScorer(updated.details?.scorer ?? '')
    setPlayedAt(updated.details?.playedAt ?? new Date().toISOString())
    setJokerName(updated.joker?.playerId
      ? updated.team1.players.find((player) => player.id === updated.joker?.playerId)?.name ?? ''
      : '')
    setJokerCanBat(updated.joker?.canBat ?? true)
    setJokerCanBowl(updated.joker?.canBowl ?? true)
  }

  const changePlayerName = (team: 1 | 2, index: number, name: string) => {
    const players = team === 1 ? [...team1Players] : [...team2Players]
    players[index] = name
    if (team === 1) setTeam1Players(players)
    else setTeam2Players(players)
  }

  const handleAdd = (team: Team) => {
    applyNames()
    const name = team.id === match.team1.id ? addTeam1Name : addTeam2Name
    const result = addPlayer(team.id, name)
    reloadFromMatch()
    if (result.ok) {
      if (team.id === match.team1.id) setAddTeam1Name('')
      else setAddTeam2Name('')
    }
    setError(result.ok ? '' : result.error ?? 'Could not add player')
  }

  const handleRemove = (team: Team, playerId: string) => {
    applyNames()
    const result = removePlayer(team.id, playerId)
    reloadFromMatch()
    setError(result.ok ? '' : result.error ?? 'Could not remove player')
  }

  const save = () => {
    applyNames()
    const detailResult = updateMatchDetails({ venue, umpire, scorer, playedAt })
    if (!detailResult.ok) { setError(detailResult.error ?? 'Could not update match details'); return }
    const rules = { freeHitAfterNoBall, freeHitAfterWide, wideRuns, noBallRuns, bouncersPerOver, bouncerOverLimitIsNoBall, maxOversPerBowler, lastManStands }
    const preset = detectPreset(rules)
    const rulesResult = preset === 'custom' ? updateMatchRules(rules) : applyPresetToMatch(preset)
    if (!rulesResult.ok) {
      setError(rulesResult.error ?? 'Could not update bowling rules')
      return
    }
    const result = updateMatchSettings({ overs, wicketLimit })
    if (!result.ok) {
      setError(result.error ?? 'Could not update match settings')
      return
    }
    if (useMatchStore.getState().match?.joker) {
      const jokerResult = updateJokerSettings({ canBat: jokerCanBat, canBowl: jokerCanBowl })
      if (!jokerResult.ok) {
        setError(jokerResult.error ?? 'Could not update joker settings')
        return
      }
    }
    setError('')
    onClose()
  }

  const handleAddJoker = () => {
    applyNames()
    const result = addJoker(jokerName, jokerCanBat, jokerCanBowl)
    if (!result.ok) {
      setError(result.error ?? 'Could not add joker')
      return
    }
    setError('')
    reloadFromMatch()
  }

  const handleRemoveJoker = () => {
    const result = removeJoker()
    if (!result.ok) {
      setError(result.error ?? 'Could not remove joker')
      return
    }
    setError('')
    reloadFromMatch()
  }

  const renderTeam = (
    team: Team,
    label: string,
    name: string,
    setName: (value: string) => void,
    playerNames: string[],
    teamIndex: 1 | 2,
    addName: string,
    setAddName: (value: string) => void,
  ) => <section className="space-y-2">
    <h4 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>{label}</h4>
    <Input label="Team name" value={name} onChange={(event) => setName(event.target.value)} />
    <div className="space-y-2">
      {team.players.map((player, index) => {
        const involved = isPlayerInvolved(innings, player.id)
        const isJoker = player.id === match.joker?.playerId
        return <div key={player.id} className="flex items-center gap-2">
          <Input placeholder={`Player ${index + 1}`} value={playerNames[index] ?? player.name} onChange={(event) => changePlayerName(teamIndex, index, event.target.value)} />
          <button type="button" disabled={involved || isJoker} onClick={() => handleRemove(team, player.id)} className="shrink-0 rounded-full w-8 h-8 text-sm font-semibold" style={{ color: involved || isJoker ? 'var(--text-disabled)' : 'var(--text-6)', background: involved || isJoker ? 'var(--soft)' : 'var(--soft-strong)' }} aria-label={`Remove ${player.name}`}>x</button>
        </div>
      })}
    </div>
    <div className="flex items-end gap-2">
      <Input label="Add player" value={addName} onChange={(event) => setAddName(event.target.value)} />
      <Button onClick={() => handleAdd(team)}>Add</Button>
    </div>
  </section>

  return <BottomSheet open={open} onClose={onClose} title="Edit Match">
    <div className="space-y-4 max-h-[75dvh] overflow-y-auto pr-1">
      <div>
        <Stepper label="Total overs" value={overs} onChange={(value) => { setOvers(value); setMaxOversPerBowler((current) => Math.min(current, value)) }} min={1} max={20} step={1} />
        <Stepper label="Wickets per innings" value={wicketLimit} onChange={setWicketLimit} min={1} max={10} />
      </div>
      <Card>
        <p className="text-sm font-semibold mb-2">Match details (optional)</p>
        <div className="grid grid-cols-2 gap-2">
          <Input label="Venue" value={venue} onChange={(e) => setVenue(e.target.value)} />
          <Input label="Umpire" value={umpire} onChange={(e) => setUmpire(e.target.value)} />
          <Input label="Scorer" value={scorer} onChange={(e) => setScorer(e.target.value)} />
          <Input label="Date" type="date" value={new Date(playedAt).toLocaleDateString('en-CA')} onChange={(e) => { if (e.target.value) { const [y, m, d] = e.target.value.split('-').map(Number); setPlayedAt(new Date(y!, m! - 1, d!, 12).toISOString()) } }} />
        </div>
      </Card>
      <Card>
        <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--ink)' }}>Match rules</h4>
        <div className="flex flex-wrap gap-2 mb-2">
          {(['standard', 'gully', 'custom'] as const).map((preset) => <button key={preset} type="button" onClick={() => {
            if (preset === 'custom') return
            const values = preset === 'standard'
              ? { freeHitAfterNoBall: true, freeHitAfterWide: false, wideRuns: 1, noBallRuns: 1, bouncersPerOver: 2, bouncerOverLimitIsNoBall: false, maxOversPerBowler: 0 }
              : { freeHitAfterNoBall: false, freeHitAfterWide: false, wideRuns: 1, noBallRuns: 1, bouncersPerOver: 0, bouncerOverLimitIsNoBall: false, maxOversPerBowler: 0 }
            setFreeHitAfterNoBall(values.freeHitAfterNoBall); setFreeHitAfterWide(values.freeHitAfterWide); setWideRuns(values.wideRuns); setNoBallRuns(values.noBallRuns); setBouncersPerOver(values.bouncersPerOver); setBouncerOverLimitIsNoBall(values.bouncerOverLimitIsNoBall); setMaxOversPerBowler(Math.min(values.maxOversPerBowler, overs))
            setLastManStands(false)
          }} className={`toss-btn ${detectPreset({ freeHitAfterNoBall, freeHitAfterWide, wideRuns, noBallRuns, bouncersPerOver, bouncerOverLimitIsNoBall, maxOversPerBowler, lastManStands }) === preset ? 'selected' : ''}`}>{preset[0]!.toUpperCase() + preset.slice(1)}</button>)}
        </div>
        <p className="text-xs text-gray-400 mb-3">Standard = free hit after no-ball, 2 bouncers per over. Gully = relaxed: no free hit, no bouncer limit.</p>
        <Stepper label="Bouncers per over" value={bouncersPerOver} onChange={setBouncersPerOver} min={0} max={6} step={1} />
        <button type="button" onClick={() => setBouncerOverLimitIsNoBall((value) => !value)} className={`toss-btn mt-2 ${bouncerOverLimitIsNoBall ? 'selected-fill' : ''}`}>Extra bouncer is a no-ball</button>
        <Stepper label="Max overs per bowler (0 = no limit)" value={maxOversPerBowler} onChange={setMaxOversPerBowler} min={0} max={overs} step={1} />
        <div className="flex flex-wrap gap-2 mt-3 mb-2">
          <button type="button" onClick={() => setFreeHitAfterNoBall((value) => !value)} className={`toss-btn ${freeHitAfterNoBall ? 'selected-fill' : ''}`}>Free hit after no-ball</button>
          <button type="button" onClick={() => setFreeHitAfterWide((value) => !value)} className={`toss-btn ${freeHitAfterWide ? 'selected-fill' : ''}`}>Free hit after wide</button>
        </div>
        <Stepper label="Runs for a wide" value={wideRuns} onChange={setWideRuns} min={0} max={2} step={1} />
        <Stepper label="Runs for a no-ball" value={noBallRuns} onChange={setNoBallRuns} min={0} max={2} step={1} />
        <button type="button" onClick={() => setLastManStands((value) => !value)} className={`toss-btn mt-3 ${lastManStands ? 'selected-fill' : ''}`}>Last man stands</button>
        <p className="text-xs text-gray-400 mt-1">The last batter keeps batting alone; the innings ends when everyone is out (set Wickets to the number of players)</p>
      </Card>
      {renderTeam(match.team1, 'Team 1', team1Name, setTeam1Name, team1Players, 1, addTeam1Name, setAddTeam1Name)}
      {renderTeam(match.team2, 'Team 2', team2Name, setTeam2Name, team2Players, 2, addTeam2Name, setAddTeam2Name)}
      <section className="space-y-3">
        <h4 className="text-sm font-semibold" style={{ color: 'var(--ink)' }}>Joker</h4>
        {!match.joker ? (
          <>
            <Input label="Joker plays for both teams" value={jokerName} onChange={(event) => setJokerName(event.target.value)} />
            {playerPool.length > 0 && (
              <div>
                <p className="text-xs text-gray-500 mb-1.5">Saved players</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {playerPool.filter((player) => ![...match.team1.players, ...match.team2.players]
                    .some((member) => member.name.trim().toLocaleLowerCase() === player.name.trim().toLocaleLowerCase()))
                    .map((player) => <button key={player.id} type="button" onClick={() => setJokerName(player.name)} className="toss-btn whitespace-nowrap" style={{ padding: '7px 10px', fontSize: '11px' }}>{player.name}</button>)}
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setJokerCanBat((value) => !value)} className={`toss-btn ${jokerCanBat ? 'selected-fill' : ''}`}>Can bat</button>
              <button type="button" onClick={() => setJokerCanBowl((value) => !value)} className={`toss-btn ${jokerCanBowl ? 'selected-fill' : ''}`}>Can bowl</button>
            </div>
            <Button onClick={handleAddJoker}>Add joker</Button>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-700">{match.team1.players.find((player) => player.id === match.joker?.playerId)?.name} (J)</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setJokerCanBat((value) => !value)} className={`toss-btn ${jokerCanBat ? 'selected-fill' : ''}`}>Can bat</button>
              <button type="button" onClick={() => setJokerCanBowl((value) => !value)} className={`toss-btn ${jokerCanBowl ? 'selected-fill' : ''}`}>Can bowl</button>
            </div>
            {isPlayerInvolved(innings, match.joker.playerId) && <p className="text-xs text-gray-400">Already played - turn off Can bat and Can bowl instead</p>}
            <button type="button" disabled={isPlayerInvolved(innings, match.joker.playerId)} onClick={handleRemoveJoker} className="toss-btn" style={{ color: isPlayerInvolved(innings, match.joker.playerId) ? 'var(--text-4)' : 'var(--text-5)', background: isPlayerInvolved(innings, match.joker.playerId) ? 'var(--soft)' : undefined }}>Remove joker</button>
          </>
        )}
      </section>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button fullWidth onClick={save}>Save</Button>
    </div>
  </BottomSheet>
}
