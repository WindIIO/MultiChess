import { Chess, type PieceSymbol, type Square } from "chess.js";
import type { GameEngine, MoveInput } from "./game-engine.js";

export class ClassicChessEngine implements GameEngine {
  private readonly game: Chess;

  constructor(initialFen?: string) {
    this.game = new Chess(initialFen);
  }

  fen() { return this.game.fen(); }
  turn() { return this.game.turn(); }
  history() { return this.game.history(); }
  isGameOver() { return this.game.isGameOver(); }
  isCheckmate() { return this.game.isCheckmate(); }
  isDraw() { return this.game.isDraw(); }
  isStalemate() { return this.game.isStalemate(); }
  isThreefoldRepetition() { return this.game.isThreefoldRepetition(); }
  isInsufficientMaterial() { return this.game.isInsufficientMaterial(); }
  isCheck() { return this.game.isCheck(); }

  move(input: MoveInput) {
    this.game.move({
      from: input.from as Square,
      to: input.to as Square,
      ...(input.promotion ? { promotion: input.promotion as PieceSymbol } : {}),
    });
  }
}
