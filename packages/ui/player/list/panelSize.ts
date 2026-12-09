// How wide the side panel may be: at least 260 px, at most half of the player and never more than 560 px.
import {PANEL_MAX, PANEL_MIN} from '../videoPrefs'

export function maxPanelWidth(playerWidth: number): number {
  return Math.max(PANEL_MIN, Math.min(PANEL_MAX, Math.floor(playerWidth / 2)))
}

export function clampPanelWidth(width: number, playerWidth: number): number {
  const wanted = Number.isFinite(width) ? width : PANEL_MIN
  return Math.round(Math.min(maxPanelWidth(playerWidth), Math.max(PANEL_MIN, wanted)))
}
