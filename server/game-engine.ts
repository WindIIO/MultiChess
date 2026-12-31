export interface EnginePiece {
  type: string;
  color: "w" | "b";
}

export interface MoveInput {
  from: string;
  to: string;
  promotion?: string;
}

export interface SpecialMoveInput {
  from: string;
  to: string;
  captures?: string[];
  removeMover?: boolean;
  promotion?: string;
  notation: string;
}

export interface EngineMoveResult {
  notation: string;
  captures: { piece: EnginePiece; square: string }[];
}

export interface GameEngine {
  fen(): string;
  turn(): "w" | "b";
  history(): string[];
  pieceAt(square: string): EnginePiece | null;
  move(input: MoveInput): EngineMoveResult;
  doubleMove(from: string, firstTo: string, secondTo: string, forbidSecondCapture: boolean): EngineMoveResult[];
  specialMove(input: SpecialMoveInput): EngineMoveResult;
  resurrectPawn(square: string): EngineMoveResult;
  isGameOver(): boolean;
  isCheckmate(): boolean;
  isDraw(): boolean;
  isStalemate(): boolean;
  isThreefoldRepetition(): boolean;
  isInsufficientMaterial(): boolean;
  isCheck(): boolean;
}

export type GameEngineFactory = (initialFen?: string) => GameEngine;
