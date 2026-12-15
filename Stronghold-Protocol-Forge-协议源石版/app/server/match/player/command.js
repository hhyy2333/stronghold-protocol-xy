// server/match/player/command.js — PlayerState side of the strategy commands (策略指令).
//
// Installed on PlayerState.prototype by server/match/PlayerState.js like every other concern. The rules themselves live
// in server/match/regimenCommands.js (current / commandView / useRegimenCommand / hooks); this file only puts the two
// things PlayerState has to expose in front of them:
//   * useCommand(msg)    the g.command intent body
//   * commandView()      what m.private.command shows (null when the strategy has no usable command)
//
// Both are thin on purpose: a strategy without a skillInfo (every act2 strategy) keeps `regimenCommand` undefined and
// every path here returns null, so its frames and behaviour stay byte-identical to before the command system existed.

import { commandView as viewOf, useRegimenCommand } from '../regimenCommands.js';

export class PlayerCommand {
  /**
   * C2S 'g.command' — 使用当前策略的指令。
   * @param {{ uid?: string, slot?: number, row?: number, col?: number }} msg
   */
  useCommand(msg = {}) {
    return useRegimenCommand(this, msg);
  }

  /** m.private.command: the command's live state, or null when this strategy has none to use right now. */
  commandView() {
    return viewOf(this);
  }
}
