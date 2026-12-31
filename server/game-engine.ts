export interface MoveInput {
  from: string;
  to: string;
  promotion?: string;
}

export interface GameEngine {
  fen(): string;
  turn(): "w" | "b";
  history(): string[];
  move(input: MoveInput): void;
  isGameOver(): boolean;
  isCheckmate(): boolean;
  isDraw(): boolean;
  isStalemate(): boolean;
  isThreefoldRepetition(): boolean;
  isInsufficientMaterial(): boolean;
  isCheck(): boolean;
}

export type GameEngineFactory = (initialFen?: string) => GameEngine;
