/**
 * The colours teams are drawn in, everywhere a match or its set-up is shown: the outlines
 * and figures in the world (GameOutlines, MatchWorld, WatchWorld) and the HUD over them
 * (MatchHud, WatchChip, WatchLayer). In a file with nothing else in it, so the HUD pieces
 * don't pull the 3D drawing code along with them.
 */
export const TEAM_COLORS = ['#ff5a5a', '#5aa0ff', '#5ad08a', '#ffc94a', '#b98cff', '#4ad0c8', '#ff9a4a', '#ff8ad0']
const UNKNOWN = '#cfd3e6'
/** A slot's team colour; grey for no team (or not known yet). */
export const teamColor = (team: number | undefined) => (team && team > 0 ? TEAM_COLORS[(team - 1) % TEAM_COLORS.length] : UNKNOWN)
