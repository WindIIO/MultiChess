import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { ClassicChessEngine } from "./classic-chess-engine.js";
import type { GameEngine, GameEngineFactory } from "./game-engine.js";
import { CLASSIC_BACK_RANK, fenForBackRanks, isValidBackRank, randomBackRank, type BackRank } from "../shared/chess-setup.js";

export type PlayerColor = "white" | "black";
export type GameMode = "classic" | "random" | "custom";
export type GameStatus = "waiting" | "setup" | "active" | "checkmate" | "draw";

export interface PlayerView {
  color: PlayerColor;
  connected: boolean;
}

export interface GameView {
  id: string;
  mode: GameMode;
  fen: string;
  turn: PlayerColor;
  status: GameStatus;
  result: string | null;
  players: Record<PlayerColor, PlayerView | null>;
  history: string[];
  check: PlayerColor | null;
  setup: Record<PlayerColor, { backRank: BackRank; ready: boolean }> | null;
}

interface Seat {
  token: string;
  connected: boolean;
  socketId: string | null;
}

interface GameRecord {
  id: string;
  mode: GameMode;
  engine: GameEngine;
  players: Record<PlayerColor, Seat | null>;
  setup: Record<PlayerColor, { backRank: BackRank; ready: boolean }>;
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: string };

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export class GameService {
  private readonly games = new Map<string, GameRecord>();

  constructor(private readonly createEngine: GameEngineFactory = (fen) => new ClassicChessEngine(fen)) {}

  create(socketId: string, mode: GameMode = "classic"): { game: GameView; token: string; color: PlayerColor } {
    let id = randomBytes(9).toString("base64url");
    while (this.games.has(id)) id = randomBytes(9).toString("base64url");
    const token = randomBytes(32).toString("base64url");
    const rank = mode === "random" ? randomBackRank(() => randomInt(0, 1_000_000) / 1_000_000) : CLASSIC_BACK_RANK;
    const fen = mode === "random"
      ? fenForBackRanks(rank, rank)
      : undefined;
    const record: GameRecord = {
      id,
      mode,
      engine: this.createEngine(fen),
      players: {
        white: { token, connected: true, socketId },
        black: null,
      },
      setup: {
        white: { backRank: [...CLASSIC_BACK_RANK] as BackRank, ready: false },
        black: { backRank: [...CLASSIC_BACK_RANK] as BackRank, ready: false },
      },
    };
    this.games.set(id, record);
    return { game: this.view(record), token, color: "white" };
  }

  join(id: string, socketId: string, existingToken?: string): ServiceResult<{ game: GameView; token: string; color: PlayerColor }> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Cette partie n’existe pas ou a expiré." };

    for (const color of ["white", "black"] as const) {
      const seat = record.players[color];
      if (seat && existingToken && sameToken(seat.token, existingToken)) {
        seat.connected = true;
        seat.socketId = socketId;
        return { ok: true, value: { game: this.view(record), token: seat.token, color } };
      }
    }

    if (!record.players.black) {
      const token = randomBytes(32).toString("base64url");
      record.players.black = { token, connected: true, socketId };
      return { ok: true, value: { game: this.view(record), token, color: "black" } };
    }

    return { ok: false, error: "Cette partie a déjà ses deux joueurs." };
  }

  submitSetup(id: string, token: string, rank: readonly string[]): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    if (record.mode !== "custom") return { ok: false, error: "Cette partie n’utilise pas de composition personnalisée." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    if (!isValidBackRank(rank)) return { ok: false, error: "Composition invalide : roi entre les tours et fous sur des couleurs opposées requis." };
    if (record.setup[color].ready) return { ok: false, error: "Votre composition est déjà confirmée." };

    record.setup[color] = { backRank: [...rank] as BackRank, ready: true };
    if (record.setup.white.ready && record.setup.black.ready) {
      record.engine = this.createEngine(fenForBackRanks(record.setup.white.backRank, record.setup.black.backRank));
    }
    return { ok: true, value: this.view(record) };
  }

  move(id: string, token: string, from: string, to: string, promotion?: string): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    if (!record.players.black) return { ok: false, error: "En attente de votre adversaire." };
    if (record.mode === "custom" && !(record.setup.white.ready && record.setup.black.ready)) {
      return { ok: false, error: "Les deux joueurs doivent confirmer leur composition avant de jouer." };
    }
    if (record.engine.isGameOver()) return { ok: false, error: "La partie est terminée." };
    const expectedColor = record.engine.turn() === "w" ? "white" : "black";
    if (color !== expectedColor) return { ok: false, error: "Ce n’est pas votre tour." };

    try {
      record.engine.move({ from, to, ...(promotion ? { promotion } : {}) });
    } catch {
      return { ok: false, error: "Déplacement illégal." };
    }
    return { ok: true, value: this.view(record) };
  }

  disconnect(socketId: string): { id: string; game: GameView }[] {
    const changed: { id: string; game: GameView }[] = [];
    for (const record of this.games.values()) {
      let updated = false;
      for (const seat of [record.players.white, record.players.black]) {
        if (seat?.socketId === socketId) {
          seat.connected = false;
          seat.socketId = null;
          updated = true;
        }
      }
      if (updated) changed.push({ id: record.id, game: this.view(record) });
    }
    return changed;
  }

  private colorForToken(record: GameRecord, token: string): PlayerColor | null {
    if (record.players.white && sameToken(record.players.white.token, token)) return "white";
    if (record.players.black && sameToken(record.players.black.token, token)) return "black";
    return null;
  }

  private view(record: GameRecord): GameView {
    const { engine } = record;
    const status: GameStatus = !record.players.black
      ? "waiting"
      : record.mode === "custom" && !(record.setup.white.ready && record.setup.black.ready)
        ? "setup"
      : engine.isCheckmate()
        ? "checkmate"
        : engine.isDraw()
          ? "draw"
          : "active";
    let result: string | null = null;
    if (engine.isCheckmate()) result = engine.turn() === "w" ? "Les Noirs gagnent par échec et mat" : "Les Blancs gagnent par échec et mat";
    else if (engine.isStalemate()) result = "Partie nulle par pat";
    else if (engine.isThreefoldRepetition()) result = "Partie nulle par répétition";
    else if (engine.isInsufficientMaterial()) result = "Partie nulle par matériel insuffisant";
    else if (engine.isDraw()) result = "Partie nulle";

    return {
      id: record.id,
      mode: record.mode,
      fen: engine.fen(),
      turn: engine.turn() === "w" ? "white" : "black",
      status,
      result,
      players: {
        white: record.players.white ? { color: "white", connected: record.players.white.connected } : null,
        black: record.players.black ? { color: "black", connected: record.players.black.connected } : null,
      },
      history: engine.history(),
      check: engine.isCheck() ? (engine.turn() === "w" ? "white" : "black") : null,
      setup: record.mode === "custom" ? record.setup : null,
    };
  }
}
