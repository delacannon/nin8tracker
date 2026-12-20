import { useCallback, useSyncExternalStore } from 'react'
import { getPlayer, type PlayerState, type Position } from './player'

export function usePlayerState(): PlayerState {
  const player = getPlayer()
  return useSyncExternalStore(player.subscribe, player.getState)
}

/** subscribes to a primitive derived from the playback position (re-renders only when it changes) */
export function usePosition<T extends number | string>(select: (pos: Position) => T): T {
  const player = getPlayer()
  const subscribe = useCallback((cb: () => void) => player.onPosition(cb), [player])
  return useSyncExternalStore(subscribe, () => select(player.position))
}
