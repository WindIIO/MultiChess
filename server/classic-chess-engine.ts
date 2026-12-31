import { Chess, type PieceSymbol, type Square } from "chess.js";
import type { EngineMoveResult, EnginePiece, GameEngine, SpecialMoveInput } from "./game-engine.js";

export class ClassicChessEngine implements GameEngine {
  private game: Chess;
  private readonly moves: string[] = [];
  private readonly positions = new Map<string, number>();

  constructor(initialFen?: string) {
    this.game = new Chess(initialFen);
    this.recordPosition();
  }

  fen() { return this.game.fen(); }
  turn() { return this.game.turn(); }
  history() { return [...this.moves]; }

  pieceAt(square: string): EnginePiece | null {
    const piece = this.game.get(square as Square);
    return piece ? { type: piece.type, color: piece.color } : null;
  }

  move(input: { from: string; to: string; promotion?: string }): EngineMoveResult {
    const color = this.game.turn();
    const move = this.game.move({
      from: input.from as Square,
      to: input.to as Square,
      ...(input.promotion ? { promotion: input.promotion as PieceSymbol } : {}),
    });
    this.moves.push(move.san);
    this.recordPosition();
    return {
      notation: move.san,
      captures: move.captured ? [{
        piece: { type: move.captured, color: color === "w" ? "b" : "w" },
        square: move.flags.includes("e")
          ? `${move.to[0]}${Number(move.to[1]) + (color === "w" ? -1 : 1)}`
          : move.to,
      }] : [],
    };
  }

  doubleMove(from: string, firstTo: string, secondTo: string, forbidSecondCapture: boolean): EngineMoveResult[] {
    const color = this.game.turn();
    const candidate = new Chess(this.game.fen());
    const first = candidate.move({ from: from as Square, to: firstTo as Square });
    candidate.setTurn(color);
    if (forbidSecondCapture && candidate.get(secondTo as Square)) {
      throw new Error("The second move cannot capture.");
    }
    const second = candidate.move({ from: firstTo as Square, to: secondTo as Square });
    let fen = candidate.fen();
    if (color === "b") {
      const fields = fen.split(" ");
      fields[5] = String(Math.max(1, Number(fields[5]) - 1));
      fen = fields.join(" ");
    }
    this.game = new Chess(fen);
    this.moves.push(`${first.san} · ${second.san}`);
    this.recordPosition();
    return [first, second].map((move) => ({
      notation: move.san,
      captures: move.captured ? [{
        piece: { type: move.captured, color: color === "w" ? "b" : "w" },
        square: move.flags.includes("e")
          ? `${move.to[0]}${Number(move.to[1]) + (color === "w" ? -1 : 1)}`
          : move.to,
      }] : [],
    }));
  }

  specialMove(input: SpecialMoveInput): EngineMoveResult {
    const color = this.game.turn();
    const opponent = color === "w" ? "b" : "w";
    const piece = this.game.get(input.from as Square);
    if (!piece || piece.color !== color || input.from === input.to) throw new Error("Invalid special move.");

    const captures = new Set(input.captures ?? []);
    const target = this.game.get(input.to as Square);
    if (target?.color === color || (target && !captures.has(input.to))) throw new Error("Invalid capture target.");
    const capturedPieces: { piece: EnginePiece; square: string }[] = [];
    for (const square of captures) {
      const captured = this.game.get(square as Square);
      if (!captured || captured.color === color || captured.type === "k") throw new Error("Invalid captured piece.");
      capturedPieces.push({ piece: { type: captured.type, color: captured.color }, square });
    }

    const candidate = new Chess(this.game.fen());
    for (const square of captures) candidate.remove(square as Square);
    candidate.remove(input.from as Square);
    if (!input.removeMover) {
      const promoted = input.promotion as PieceSymbol | undefined;
      if (piece.type === "p" && (input.to[1] === "8" || input.to[1] === "1") && !promoted) {
        throw new Error("A promotion choice is required.");
      }
      if (!candidate.put({ color, type: promoted ?? piece.type }, input.to as Square)) {
        throw new Error("Invalid destination.");
      }
    }

    const king = candidate.findPiece({ color, type: "k" })[0];
    if (king === undefined || candidate.isAttacked(king, opponent)) {
      throw new Error("The move leaves the king in check.");
    }

    const before = this.game.fen().split(" ");
    const after = candidate.fen().split(" ");
    after[1] = opponent;
    after[3] = "-";
    after[4] = piece.type === "p" || captures.size > 0 ? "0" : String(Number(before[4]) + 1);
    after[5] = String(Number(before[5]) + (color === "b" ? 1 : 0));
    const rights = new Set(before[2] === "-" ? [] : before[2]);
    const revokeRookRight = (pieceColor: "w" | "b", square: string) => {
      const right = square === (pieceColor === "w" ? "h1" : "h8")
        ? (pieceColor === "w" ? "K" : "k")
        : square === (pieceColor === "w" ? "a1" : "a8")
          ? (pieceColor === "w" ? "Q" : "q")
          : null;
      if (right) rights.delete(right);
    };
    if (piece.type === "k") {
      rights.delete(color === "w" ? "K" : "k");
      rights.delete(color === "w" ? "Q" : "q");
    } else if (piece.type === "r") {
      revokeRookRight(color, input.from);
    }
    for (const captured of capturedPieces) {
      if (captured.piece.type === "r") {
        revokeRookRight(captured.piece.color, captured.square);
      }
    }
    after[2] = ["K", "Q", "k", "q"].filter((right) => rights.has(right)).join("") || "-";
    this.game = new Chess(after.join(" "));
    this.moves.push(input.notation);
    this.recordPosition();
    return { notation: input.notation, captures: capturedPieces };
  }

  resurrectPawn(square: string): EngineMoveResult {
    const color = this.game.turn();
    const opponent = color === "w" ? "b" : "w";
    if (this.game.get(square as Square) || !/^[a-h][2-7]$/.test(square)) {
      throw new Error("A pawn can only return on an empty square between the back ranks.");
    }
    const candidate = new Chess(this.game.fen());
    if (!candidate.put({ color, type: "p" }, square as Square)) throw new Error("Invalid square.");
    const king = candidate.findPiece({ color, type: "k" })[0];
    if (king === undefined || candidate.isAttacked(king, opponent)) {
      throw new Error("The move leaves the king in check.");
    }

    const fields = candidate.fen().split(" ");
    fields[1] = opponent;
    fields[3] = "-";
    fields[4] = "0";
    if (color === "b") fields[5] = String(Number(fields[5]) + 1);
    this.game = new Chess(fields.join(" "));
    const notation = `P@${square}`;
    this.moves.push(notation);
    this.recordPosition();
    return { notation, captures: [] };
  }

  isThreefoldRepetition() { return [...this.positions.values()].some((count) => count >= 3); }
  isDraw() { return this.game.isDraw() || this.isThreefoldRepetition(); }
  isGameOver() { return this.game.isGameOver() || this.isThreefoldRepetition(); }
  isCheckmate() { return this.game.isCheckmate(); }
  isStalemate() { return this.game.isStalemate(); }
  isInsufficientMaterial() { return this.game.isInsufficientMaterial(); }
  isCheck() { return this.game.isCheck(); }

  private recordPosition() {
    const key = this.game.fen().split(" ").slice(0, 4).join(" ");
    this.positions.set(key, (this.positions.get(key) ?? 0) + 1);
  }
}
