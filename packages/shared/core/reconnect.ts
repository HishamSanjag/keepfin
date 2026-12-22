// Adapter for the shared core's reconnect rule (core net/Reconnect.kt). This is the only file that imports it.
import {netReconnectMaxWaitMs} from '../../../build/core-js/keepfin-core.mjs'

/** The longest wait between two tries to reach a paired device. `refused`: it answered but would not talk. A PC always counts as in use. */
export const reconnectMaxWaitMs = (refused: boolean): number => netReconnectMaxWaitMs(refused, true)
