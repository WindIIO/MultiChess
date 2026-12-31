import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { ClassicChessEngine } from "./classic-chess-engine.js";
import type { EngineMoveResult, GameEngine, GameEngineFactory } from "./game-engine.js";
import { CLASSIC_BACK_RANK, fenForBackRanks, isValidBackRank, randomBackRank, type BackRank } from "../shared/chess-setup.js";
import {
  CHAOS_BUDGET,
  CHAOS_HAND_SIZE,
  CHAOS_SELECTION_SIZE,
  RARITIES,
  cardsForMode,
  getCard,
  type ChaosCard,
  type ChaosMode,
} from "../shared/card-catalog.js";

export type PlayerColor = "white" | "black";
export type GameMode = "classic" | "random" | "custom" | ChaosMode;
export type GameStatus = "waiting" | "setup" | "draft" | "active" | "checkmate" | "draw";

export interface PlayerView {
  color: PlayerColor;
  connected: boolean;
}

export interface TimedEffectView {
  color: PlayerColor;
  cardId: string;
  square: string;
  kind: "frozen" | "no_diagonal";
  remainingTurns: number;
}

export interface ChaosView {
  hand: ChaosCard[];
  selection: string[];
  ready: boolean;
  opponentReady: boolean;
  rerollsUsed: number;
  rerollPoints: number;
  draftBudget: number;
  rerollCost: number | null;
  revealed: Record<PlayerColor, ChaosCard[]> | null;
  used: Record<PlayerColor, string[]>;
  effects: TimedEffectView[];
  capturedPawnsAvailable: number;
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
  chaos: ChaosView | null;
}

interface Seat {
  token: string;
  connected: boolean;
  socketId: string | null;
}

interface SetupSeat {
  backRank: BackRank;
  ready: boolean;
}

interface CardSeat {
  hand: string[];
  selection: string[];
  ready: boolean;
  used: string[];
  rerollsUsed: number;
  rerollPoints: number;
}

interface TimedEffect extends TimedEffectView {}

interface GameRecord {
  id: string;
  mode: GameMode;
  engine: GameEngine;
  players: Record<PlayerColor, Seat | null>;
  setup: Record<PlayerColor, SetupSeat>;
  cards: Record<PlayerColor, CardSeat | null>;
  capturedPawns: Record<PlayerColor, number>;
  effects: TimedEffect[];
}

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; error: string };

function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function isChaosMode(mode: GameMode): mode is ChaosMode {
  return mode === "chaos_bonus" || mode === "chaos_risk";
}

function otherColor(color: PlayerColor): PlayerColor {
  return color === "white" ? "black" : "white";
}

function engineColor(color: PlayerColor): "w" | "b" {
  return color === "white" ? "w" : "b";
}

function squareCoordinates(square: string) {
  return { file: square.charCodeAt(0) - 97, rank: Number(square[1]) };
}

function squaresBetween(from: string, to: string): string[] {
  const start = squareCoordinates(from);
  const end = squareCoordinates(to);
  const fileDelta = end.file - start.file;
  const rankDelta = end.rank - start.rank;
  const fileStep = Math.sign(fileDelta);
  const rankStep = Math.sign(rankDelta);
  const length = Math.max(Math.abs(fileDelta), Math.abs(rankDelta));
  if (length === 0 || (fileDelta !== 0 && rankDelta !== 0 && Math.abs(fileDelta) !== Math.abs(rankDelta))) return [];
  return Array.from({ length: Math.max(0, length - 1) }, (_, index) =>
    `${String.fromCharCode(97 + start.file + fileStep * (index + 1))}${start.rank + rankStep * (index + 1)}`,
  );
}

function minimumSelectionCost(cards: readonly ChaosCard[]): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (let first = 0; first < cards.length; first++) {
    for (let second = first + 1; second < cards.length; second++) {
      const a = cards[first];
      const b = cards[second];
      if (a.rarity === b.rarity) continue;
      if (a.incompatibleWith.includes(b.id) || b.incompatibleWith.includes(a.id)) continue;
      minimum = Math.min(minimum, a.cost + b.cost);
    }
  }
  return minimum;
}

export class GameService {
  private readonly games = new Map<string, GameRecord>();

  constructor(private readonly createEngine: GameEngineFactory = (fen) => new ClassicChessEngine(fen)) {}

  create(socketId: string, mode: GameMode = "classic"): { game: GameView; token: string; color: PlayerColor } {
    let id = randomBytes(9).toString("base64url");
    while (this.games.has(id)) id = randomBytes(9).toString("base64url");
    const token = randomBytes(32).toString("base64url");
    const rank = mode === "random" ? randomBackRank(() => randomInt(0, 1_000_000) / 1_000_000) : CLASSIC_BACK_RANK;
    const fen = mode === "random" ? fenForBackRanks(rank, rank) : undefined;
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
      cards: {
        white: isChaosMode(mode) ? this.newCardSeat(mode) : null,
        black: null,
      },
      capturedPawns: { white: 0, black: 0 },
      effects: [],
    };
    this.games.set(id, record);
    return { game: this.view(record, "white"), token, color: "white" };
  }

  join(id: string, socketId: string, existingToken?: string): ServiceResult<{ game: GameView; token: string; color: PlayerColor }> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Cette partie n’existe pas ou a expiré." };

    for (const color of ["white", "black"] as const) {
      const seat = record.players[color];
      if (seat && existingToken && sameToken(seat.token, existingToken)) {
        seat.connected = true;
        seat.socketId = socketId;
        return { ok: true, value: { game: this.view(record, color), token: seat.token, color } };
      }
    }

    if (!record.players.black) {
      const token = randomBytes(32).toString("base64url");
      record.players.black = { token, connected: true, socketId };
      if (isChaosMode(record.mode)) record.cards.black = this.newCardSeat(record.mode);
      return { ok: true, value: { game: this.view(record, "black"), token, color: "black" } };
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
    return { ok: true, value: this.view(record, color) };
  }

  rerollCards(id: string, token: string): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    if (!isChaosMode(record.mode)) return { ok: false, error: "Cette partie n’utilise pas de cartes." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    const cards = record.cards[color];
    if (!cards) return { ok: false, error: "Votre tirage n’est pas disponible." };
    if (cards.ready) return { ok: false, error: "Votre sélection est déjà verrouillée." };

    const cost = cards.rerollsUsed === 0 ? 0 : 1;
    const remainingBudget = CHAOS_BUDGET - cards.rerollPoints;
    if (remainingBudget - cost < minimumSelectionCost(cardsForMode(record.mode))) {
      return { ok: false, error: "Il ne reste pas assez de points pour relancer et choisir deux cartes." };
    }

    cards.hand = this.drawHand(record.mode, cards.hand);
    cards.selection = [];
    cards.rerollsUsed++;
    cards.rerollPoints += cost;
    return { ok: true, value: this.view(record, color) };
  }

  saveCardDraft(id: string, token: string, selection: readonly string[]): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    if (!isChaosMode(record.mode)) return { ok: false, error: "Cette partie n’utilise pas de cartes." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    const cards = record.cards[color];
    if (!cards) return { ok: false, error: "Votre tirage n’est pas disponible." };
    if (cards.ready) return { ok: false, error: "Votre sélection est déjà verrouillée." };
    const error = this.cardSelectionError(cards, selection, null);
    if (error) return { ok: false, error };

    cards.selection = [...selection];
    return { ok: true, value: this.view(record, color) };
  }

  submitCards(id: string, token: string, selection: readonly string[]): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    if (!isChaosMode(record.mode)) return { ok: false, error: "Cette partie n’utilise pas de cartes." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    const cards = record.cards[color];
    if (!cards) return { ok: false, error: "Votre tirage n’est pas disponible." };
    if (cards.ready) return { ok: false, error: "Votre sélection est déjà verrouillée." };
    const error = this.cardSelectionError(cards, selection, CHAOS_SELECTION_SIZE);
    if (error) return { ok: false, error };

    cards.selection = [...selection];
    cards.ready = true;
    return { ok: true, value: this.view(record, color) };
  }

  private cardSelectionError(cards: CardSeat, selection: readonly string[], requiredLength: number | null): string | null {
    if (requiredLength === null ? selection.length > 1 : selection.length !== requiredLength) {
      return requiredLength === null
        ? "Enregistrez au maximum une carte avant de verrouiller votre sélection."
        : "Sélectionnez exactement deux cartes différentes.";
    }
    if (new Set(selection).size !== selection.length) return "Les cartes sélectionnées doivent être différentes.";
    if (selection.some((cardId) => !cards.hand.includes(cardId))) {
      return "Vous ne pouvez choisir que les cartes de votre tirage.";
    }

    const selectedCards = selection.map((cardId) => getCard(cardId)!);
    const budget = CHAOS_BUDGET - cards.rerollPoints;
    const cost = selectedCards.reduce((sum, card) => sum + card.cost, 0);
    if (cost > budget) return `Le budget de ${budget} points est dépassé.`;
    if (selectedCards.some((card) =>
      selectedCards.some((other) => card.id !== other.id && card.incompatibleWith.includes(other.id)),
    )) {
      return "Ces cartes sont incompatibles.";
    }
    return null;
  }

  move(
    id: string,
    token: string,
    from: string,
    to: string,
    promotion?: string,
    cardId?: string,
    secondTo?: string,
  ): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    const phaseError = this.canPlay(record);
    if (phaseError) return { ok: false, error: phaseError };
    const expectedColor = record.engine.turn() === "w" ? "white" : "black";
    if (color !== expectedColor) return { ok: false, error: "Ce n’est pas votre tour." };
    if (this.isPieceFrozen(record, color, from)) return { ok: false, error: "Cette pièce est immobilisée pour ce tour." };
    if (this.hasDiagonalRestriction(record, color, from, to)) {
      return { ok: false, error: "La dame ne peut pas se déplacer en diagonale pendant cet effet." };
    }

    const piece = record.engine.pieceAt(from);
    if (!piece || piece.color !== engineColor(color)) return { ok: false, error: "Vous ne pouvez déplacer que vos propres pièces." };
    const card = cardId ? this.usableCard(record, color, cardId) : null;
    if (cardId && !card) return { ok: false, error: "Cette carte n’est pas sélectionnée ou a déjà été utilisée." };
    if (!card && secondTo) return { ok: false, error: "Le second déplacement requiert une carte active." };

    let results: EngineMoveResult[];
    let newEffect: Omit<TimedEffect, "remainingTurns"> | null = null;
    try {
      if (card) {
        const applied = this.applyCardMove(record, color, card, from, to, promotion, secondTo);
        results = applied.results;
        newEffect = applied.effect;
        record.cards[color]!.used.push(card.id);
      } else {
        results = [record.engine.move({ from, to, ...(promotion ? { promotion } : {}) })];
      }
    } catch {
      return { ok: false, error: "Action illégale : le déplacement ou le pouvoir ne respecte pas les règles." };
    }

    this.recordCapturedPawns(record, results);
    record.effects = record.effects.map((effect) =>
      effect.color === color && effect.kind === "no_diagonal" && effect.square === from
        ? { ...effect, square: to }
        : effect,
    );
    this.removeEffectsForCapturedPieces(record, results);
    this.finishTurn(record, color);
    if (newEffect) record.effects.push({ ...newEffect, remainingTurns: this.durationForEffect(newEffect.kind, card!) });
    return { ok: true, value: this.view(record, color) };
  }

  useCardAction(id: string, token: string, cardId: string, square: string): ServiceResult<GameView> {
    const record = this.games.get(id);
    if (!record) return { ok: false, error: "Partie introuvable." };
    const color = this.colorForToken(record, token);
    if (!color) return { ok: false, error: "Vous ne participez pas à cette partie." };
    const phaseError = this.canPlay(record);
    if (phaseError) return { ok: false, error: phaseError };
    if (record.engine.turn() !== engineColor(color)) return { ok: false, error: "Ce n’est pas votre tour." };
    const card = this.usableCard(record, color, cardId);
    if (!card || card.effect !== "resurrect_pawn") return { ok: false, error: "Cette carte ne propose pas cette action." };
    if (record.capturedPawns[color] < 1) return { ok: false, error: "Aucun de vos pions capturés ne peut revenir." };

    try {
      record.engine.resurrectPawn(square);
    } catch {
      return { ok: false, error: "Case de renaissance illégale : elle doit être libre et ne pas laisser votre roi en échec." };
    }
    record.capturedPawns[color]--;
    record.cards[color]!.used.push(card.id);
    this.finishTurn(record, color);
    return { ok: true, value: this.view(record, color) };
  }

  disconnect(socketId: string): string[] {
    const changed: string[] = [];
    for (const record of this.games.values()) {
      let updated = false;
      for (const seat of [record.players.white, record.players.black]) {
        if (seat?.socketId === socketId) {
          seat.connected = false;
          seat.socketId = null;
          updated = true;
        }
      }
      if (updated) changed.push(record.id);
    }
    return changed;
  }

  clientUpdates(id: string): { socketId: string; game: GameView }[] {
    const record = this.games.get(id);
    if (!record) return [];
    const updates: { socketId: string; game: GameView }[] = [];
    for (const color of ["white", "black"] as const) {
      const seat = record.players[color];
      if (seat?.socketId) updates.push({ socketId: seat.socketId, game: this.view(record, color) });
    }
    return updates;
  }

  private newCardSeat(mode: ChaosMode): CardSeat {
    return { hand: this.drawHand(mode), selection: [], ready: false, used: [], rerollsUsed: 0, rerollPoints: 0 };
  }

  private drawHand(mode: ChaosMode, previousHand: readonly string[] = []): string[] {
    const hand = RARITIES.map((rarity) => {
      const tier = cardsForMode(mode).filter((card) => card.rarity === rarity);
      const fresh = tier.filter((card) => !previousHand.includes(card.id));
      const choices = fresh.length > 0 ? fresh : tier;
      return choices[randomInt(choices.length)].id;
    });
    if (hand.length !== CHAOS_HAND_SIZE) throw new Error(`The ${mode} card pool is incomplete.`);
    return hand;
  }

  private applyCardMove(
    record: GameRecord,
    color: PlayerColor,
    card: ChaosCard,
    from: string,
    to: string,
    promotion?: string,
    secondTo?: string,
  ): { results: EngineMoveResult[]; effect: Omit<TimedEffect, "remainingTurns"> | null } {
    const piece = record.engine.pieceAt(from);
    if (!piece || piece.color !== engineColor(color)) throw new Error("You do not own this piece.");
    const emptyTarget = !record.engine.pieceAt(to);
    let result: EngineMoveResult[];
    let effect: Omit<TimedEffect, "remainingTurns"> | null = null;

    switch (card.effect) {
      case "ghost_rook":
      case "ghost_bishop":
      case "fragile_rook":
      case "fragile_bishop": {
        const expected = card.effect.endsWith("rook") ? "r" : "b";
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const straight = start.file === end.file || start.rank === end.rank;
        const diagonal = Math.abs(start.file - end.file) === Math.abs(start.rank - end.rank);
        if (piece.type !== expected || (expected === "r" ? !straight : !diagonal)) throw new Error("Wrong piece or path.");
        const path = squaresBetween(from, to);
        const obstacles = path.map((square) => record.engine.pieceAt(square)).filter((item) => item !== null);
        if (obstacles.length !== 1 || obstacles[0]!.color !== engineColor(color) ||
            obstacles.some((item) => item!.color !== engineColor(color))) {
          throw new Error("The path must contain exactly one allied piece and no enemy.");
        }
        const target = record.engine.pieceAt(to);
        if (target?.color === engineColor(color) || target?.type === "k") throw new Error("Invalid destination.");
        result = [record.engine.specialMove({
          from,
          to,
          captures: target ? [to] : [],
          notation: `${expected.toUpperCase()}~${from}-${to}`,
        })];
        if (card.effect.startsWith("fragile_")) effect = { color, cardId: card.id, square: to, kind: "frozen" };
        break;
      }
      case "double_knight":
      case "berserker_knight":
      case "overloaded_rook": {
        const expected = card.effect === "overloaded_rook" ? "r" : "n";
        if (piece.type !== expected || !secondTo) throw new Error("This ability needs two moves by the same piece.");
        if (card.effect === "overloaded_rook" && !emptyTarget) throw new Error("Both rook moves must be non-capturing.");
        const secondPiece = record.engine.pieceAt(secondTo);
        if (card.effect === "overloaded_rook" && secondPiece) throw new Error("Both rook moves must be non-capturing.");
        result = record.engine.doubleMove(from, to, secondTo, card.effect !== "double_knight");
        if (card.effect === "overloaded_rook") {
          effect = { color, cardId: card.id, square: secondTo, kind: "frozen" };
        }
        break;
      }
      case "bold_pawn": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const direction = color === "white" ? 1 : -1;
        const middle = `${from[0]}${start.rank + direction}`;
        if (piece.type !== "p" || start.file !== end.file || end.rank - start.rank !== direction * 2 ||
            record.engine.pieceAt(middle) || record.engine.pieceAt(to)) {
          throw new Error("The brave pawn must advance two empty squares.");
        }
        result = [record.engine.specialMove({
          from,
          to,
          ...(promotion ? { promotion } : {}),
          notation: `P${from}-${to}`,
        })];
        break;
      }
      case "pawn_diagonal_push": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const direction = color === "white" ? 1 : -1;
        if (piece.type !== "p" || Math.abs(end.file - start.file) !== 1 ||
            end.rank - start.rank !== direction || !emptyTarget) {
          throw new Error("The pawn must advance diagonally to an empty square.");
        }
        result = [record.engine.specialMove({
          from,
          to,
          ...(promotion ? { promotion } : {}),
          notation: `P~${from}-${to}`,
        })];
        break;
      }
      case "knight_step":
      case "fragile_knight_step": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const target = record.engine.pieceAt(to);
        if (piece.type !== "n" || Math.max(Math.abs(end.file - start.file), Math.abs(end.rank - start.rank)) !== 1 ||
            target?.color === engineColor(color) || target?.type === "k") {
          throw new Error("The knight must move to an adjacent safe square.");
        }
        result = [record.engine.specialMove({
          from,
          to,
          captures: target ? [to] : [],
          notation: `N~${from}-${to}`,
        })];
        if (card.effect === "fragile_knight_step") effect = { color, cardId: card.id, square: to, kind: "frozen" };
        break;
      }
      case "rook_phase": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        if (piece.type !== "r" || (start.file !== end.file && start.rank !== end.rank)) {
          throw new Error("The rook must move along a file or rank.");
        }
        const target = record.engine.pieceAt(to);
        const obstacles = squaresBetween(from, to).map((square) => record.engine.pieceAt(square)).filter((item) => item !== null);
        if (obstacles.some((item) => item!.color !== engineColor(color)) ||
            target?.color === engineColor(color) || target?.type === "k") {
          throw new Error("The rook can only phase through allied pieces.");
        }
        result = [record.engine.specialMove({
          from,
          to,
          captures: target ? [to] : [],
          notation: `R~${from}-${to}`,
        })];
        break;
      }
      case "pawn_retreat": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const direction = color === "white" ? 1 : -1;
        if (piece.type !== "p" || start.file !== end.file || end.rank - start.rank !== -direction || !emptyTarget) {
          throw new Error("The pawn can only retreat one empty square.");
        }
        result = [record.engine.specialMove({ from, to, notation: `P!${from}-${to}` })];
        effect = { color, cardId: card.id, square: to, kind: "frozen" };
        break;
      }
      case "queen_tunnel": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const straight = start.file === end.file || start.rank === end.rank;
        const diagonal = Math.abs(start.file - end.file) === Math.abs(start.rank - end.rank);
        const path = squaresBetween(from, to);
        const obstacles = path
          .map((square) => ({ square, piece: record.engine.pieceAt(square) }))
          .filter((entry) => entry.piece !== null);
        const target = record.engine.pieceAt(to);
        if (piece.type !== "q" || (!straight && !diagonal) ||
            obstacles.length !== 1 || obstacles[0].piece!.color === engineColor(color) ||
            obstacles[0].piece!.type === "k" || target?.color === engineColor(color) || target?.type === "k") {
          throw new Error("The queen must cross exactly one enemy and cannot capture a king.");
        }
        const captures = [obstacles[0].square, ...(target ? [to] : [])];
        result = [record.engine.specialMove({
          from,
          to,
          captures,
          notation: `Q~${from}x${to}`,
        })];
        effect = { color, cardId: card.id, square: to, kind: "frozen" };
        break;
      }
      case "explosive_pawn": {
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        const direction = color === "white" ? 1 : -1;
        const target = record.engine.pieceAt(to);
        if (piece.type !== "p" || start.file !== end.file || end.rank - start.rank !== direction ||
            !target || target.color === engineColor(color) || target.type === "k") {
          throw new Error("The explosive pawn can only sacrifice itself to capture directly ahead.");
        }
        result = [record.engine.specialMove({
          from,
          to,
          captures: [to],
          removeMover: true,
          notation: `P!${from}x${to}`,
        })];
        break;
      }
      case "rook_sweep":
      case "kamikaze_rook": {
        if (piece.type !== "r") throw new Error("This ability requires a rook.");
        const start = squareCoordinates(from);
        const end = squareCoordinates(to);
        if (start.file !== end.file && start.rank !== end.rank) throw new Error("A rook must stay on its file or rank.");
        const target = record.engine.pieceAt(to);
        if (!target || target.color === engineColor(color) || target.type === "k") throw new Error("Choose an enemy piece as the final target.");
        const captures: string[] = [];
        for (const square of [...squaresBetween(from, to), to]) {
          const occupant = record.engine.pieceAt(square);
          if (!occupant) continue;
          if (occupant.color === engineColor(color) || occupant.type === "k") throw new Error("An ally or king blocks this attack.");
          captures.push(square);
        }
        if (captures.length < 1 || captures.length > 2) throw new Error("The rook can capture one or two aligned enemies.");
        result = [record.engine.specialMove({
          from,
          to,
          captures,
          removeMover: card.effect === "kamikaze_rook",
          notation: `R!${from}x${to}`,
        })];
        break;
      }
      case "unstable_queen": {
        if (piece.type !== "q" || !emptyTarget) throw new Error("The queen can only teleport to an empty square.");
        result = [record.engine.specialMove({ from, to, notation: `Q@${to}` })];
        effect = { color, cardId: card.id, square: to, kind: "no_diagonal" };
        break;
      }
      case "resurrect_pawn":
        throw new Error("Use the resurrection action for this card.");
    }

    return { results: result, effect };
  }

  private canPlay(record: GameRecord): string | null {
    if (!record.players.black) return "En attente de votre adversaire.";
    if (record.mode === "custom" && !(record.setup.white.ready && record.setup.black.ready)) {
      return "Les deux joueurs doivent confirmer leur composition avant de jouer.";
    }
    if (isChaosMode(record.mode) && !(record.cards.white?.ready && record.cards.black?.ready)) {
      return "Les deux joueurs doivent valider leurs cartes avant de jouer.";
    }
    if (record.engine.isGameOver()) return "La partie est terminée.";
    return null;
  }

  private usableCard(record: GameRecord, color: PlayerColor, cardId: string): ChaosCard | null {
    const player = record.cards[color];
    if (!player?.ready || !player.selection.includes(cardId) || player.used.includes(cardId)) return null;
    return getCard(cardId) ?? null;
  }

  private recordCapturedPawns(record: GameRecord, results: EngineMoveResult[]) {
    for (const result of results) {
      for (const captured of result.captures) {
        if (captured.piece.type === "p") {
          const color: PlayerColor = captured.piece.color === "w" ? "white" : "black";
          record.capturedPawns[color]++;
        }
      }
    }
  }

  private finishTurn(record: GameRecord, color: PlayerColor) {
    record.effects = record.effects
      .map((effect) => effect.color === color
        ? { ...effect, remainingTurns: effect.remainingTurns - 1 }
        : effect)
      .filter((effect) => effect.remainingTurns > 0);
  }

  private durationForEffect(kind: TimedEffect["kind"], card: ChaosCard): number {
    if (kind === "no_diagonal") return 3;
    if (card.effect === "overloaded_rook") return 2;
    return 1;
  }

  private isPieceFrozen(record: GameRecord, color: PlayerColor, square: string): boolean {
    return record.effects.some((effect) =>
      effect.color === color && effect.kind === "frozen" && effect.square === square && effect.remainingTurns > 0,
    );
  }

  private hasDiagonalRestriction(record: GameRecord, color: PlayerColor, from: string, to: string): boolean {
    const effect = record.effects.find((item) =>
      item.color === color && item.kind === "no_diagonal" && item.square === from && item.remainingTurns > 0,
    );
    if (!effect) return false;
    const start = squareCoordinates(from);
    const end = squareCoordinates(to);
    return Math.abs(start.file - end.file) === Math.abs(start.rank - end.rank);
  }

  private removeEffectsForCapturedPieces(record: GameRecord, results: EngineMoveResult[]) {
    const occupied = new Set(results.flatMap((result) => result.captures.map((capture) => capture.square)));
    record.effects = record.effects.filter((effect) => !occupied.has(effect.square));
  }

  private colorForToken(record: GameRecord, token: string): PlayerColor | null {
    if (record.players.white && sameToken(record.players.white.token, token)) return "white";
    if (record.players.black && sameToken(record.players.black.token, token)) return "black";
    return null;
  }

  private view(record: GameRecord, viewer: PlayerColor): GameView {
    const { engine } = record;
    const status: GameStatus = !record.players.black
      ? "waiting"
      : isChaosMode(record.mode) && !(record.cards.white?.ready && record.cards.black?.ready)
        ? "draft"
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

    const chaos = isChaosMode(record.mode) ? this.chaosView(record, viewer) : null;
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
      chaos,
    };
  }

  private chaosView(record: GameRecord, viewer: PlayerColor): ChaosView {
    const own = record.cards[viewer];
    const opponent = record.cards[otherColor(viewer)];
    const rerollCost = isChaosMode(record.mode) && own && !own.ready
      ? this.nextRerollCost(record.mode, own)
      : null;
    const revealed = own?.ready && opponent?.ready
      ? {
          white: record.cards.white!.selection.map((id) => getCard(id)!),
          black: record.cards.black!.selection.map((id) => getCard(id)!),
        }
      : null;
    return {
      hand: own?.hand.map((id) => getCard(id)!).filter(Boolean) ?? [],
      selection: own?.selection ?? [],
      ready: own?.ready ?? false,
      opponentReady: opponent?.ready ?? false,
      rerollsUsed: own?.rerollsUsed ?? 0,
      rerollPoints: own?.rerollPoints ?? 0,
      draftBudget: CHAOS_BUDGET - (own?.rerollPoints ?? 0),
      rerollCost,
      revealed,
      used: revealed
        ? { white: [...record.cards.white!.used], black: [...record.cards.black!.used] }
        : { white: [], black: [] },
      effects: [...record.effects],
      capturedPawnsAvailable: record.capturedPawns[viewer],
    };
  }

  private nextRerollCost(mode: ChaosMode, cards: CardSeat): number | null {
    const cost = cards.rerollsUsed === 0 ? 0 : 1;
    return CHAOS_BUDGET - cards.rerollPoints - cost >= minimumSelectionCost(cardsForMode(mode))
      ? cost
      : null;
  }
}
