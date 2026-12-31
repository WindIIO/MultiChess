import test from "node:test";
import assert from "node:assert/strict";
import { GameService, type GameView } from "./game-service.js";
import { ClassicChessEngine } from "./classic-chess-engine.js";
import { CLASSIC_BACK_RANK, isValidBackRank, randomBackRank } from "../shared/chess-setup.js";
import { Chess } from "chess.js";

test("private game assigns two seats and rejects a third player", () => {
  const service = new GameService();
  const created = service.create("white-socket");
  assert.equal(created.game.status, "waiting");
  assert.equal(created.game.players.white?.connected, true);

  const joined = service.join(created.game.id, "black-socket");
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  assert.equal(joined.value.game.status, "active");
  assert.equal(service.join(created.game.id, "third-socket").ok, false);
});

test("server validates turn, ownership, legal moves and normal chess rules", () => {
  const service = new GameService();
  const created = service.create("white-socket");
  const joined = service.join(created.game.id, "black-socket");
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  const whiteToken = created.token;
  const blackToken = joined.value.token;

  assert.equal(service.move(created.game.id, blackToken, "e7", "e5").ok, false);
  assert.equal(service.move(created.game.id, whiteToken, "e7", "e5").ok, false);
  const first = service.move(created.game.id, whiteToken, "e2", "e4");
  assert.equal(first.ok, true);
  assert.equal(service.move(created.game.id, whiteToken, "d2", "d4").ok, false);
  assert.equal(service.move(created.game.id, blackToken, "e7", "e5").ok, true);

  const castleService = new GameService();
  const castleGame = castleService.create("w");
  const castleJoin = castleService.join(castleGame.game.id, "b");
  assert.equal(castleJoin.ok, true);
  if (!castleJoin.ok) return;
  for (const [from, to] of [["e2", "e4"], ["e7", "e5"], ["g1", "f3"], ["b8", "c6"], ["f1", "e2"], ["g8", "f6"]]) {
    const playerToken: string = ["e2", "g1", "f1"].includes(from) ? castleGame.token : castleJoin.value.token;
    assert.equal(castleService.move(castleGame.game.id, playerToken, from, to).ok, true);
  }
  assert.equal(castleService.move(castleGame.game.id, castleGame.token, "e1", "g1").ok, true);
});

test("reconnecting with a seat token restores the same seat and game state", () => {
  const service = new GameService();
  const created = service.create("first");
  const black = service.join(created.game.id, "second");
  assert.equal(black.ok, true);
  if (!black.ok) return;
  service.disconnect("first");
  const resumed = service.join(created.game.id, "new-first", created.token);
  assert.equal(resumed.ok, true);
  if (resumed.ok) assert.equal(resumed.value.game.players.white?.connected, true);
});

test("en passant is accepted by the authoritative game state", () => {
  const service = new GameService();
  const white = service.create("white");
  const black = service.join(white.game.id, "black");
  assert.equal(black.ok, true);
  if (!black.ok) return;

  const moves: [string, string, string][] = [
    ["e2", "e4", white.token],
    ["a7", "a6", black.value.token],
    ["e4", "e5", white.token],
    ["d7", "d5", black.value.token],
    ["e5", "d6", white.token],
  ];
  let state = white.game;
  for (const [from, to, token] of moves) {
    const result = service.move(white.game.id, token, from, to);
    assert.equal(result.ok, true);
    if (!result.ok) return;
    state = result.value;
  }
  assert.equal(state.fen.split(" ")[0].split("/")[3], "8");
  assert.equal(state.history.at(-1), "exd6");
});

test("engine reports the en-passant capture square and special moves revoke castling rights", () => {
  const engine = new ClassicChessEngine();
  for (const [from, to] of [["e2", "e4"], ["a7", "a6"], ["e4", "e5"], ["d7", "d5"]]) {
    engine.move({ from, to });
  }
  const enPassant = engine.move({ from: "e5", to: "d6" });
  assert.deepEqual(enPassant.captures, [{ piece: { type: "p", color: "b" }, square: "d5" }]);

  const movedRook = new ClassicChessEngine("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  movedRook.specialMove({ from: "h1", to: "h2", notation: "R~h1-h2" });
  assert.equal(movedRook.fen().split(" ")[2], "Qkq");

  const capturedRook = new ClassicChessEngine("r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1");
  capturedRook.specialMove({ from: "a1", to: "a8", captures: ["a8"], notation: "R!a1xa8" });
  assert.equal(capturedRook.fen().split(" ")[2], "Kk");
});

test("random setups produce legal Chess960 positions with both bishops and king between rooks", () => {
  for (let i = 0; i < 50; i++) {
    const rank = randomBackRank();
    assert.equal(isValidBackRank(rank), true);
    const fen = new GameService().create("white", "random").game.fen;
    assert.doesNotThrow(() => new Chess(fen));
  }
});

test("custom game waits for both valid compositions before starting", () => {
  const service = new GameService();
  const white = service.create("white", "custom");
  const black = service.join(white.game.id, "black");
  assert.equal(black.ok, true);
  if (!black.ok) return;
  assert.equal(black.value.game.status, "setup");
  assert.equal(service.move(white.game.id, white.token, "e2", "e4").ok, false);
  assert.equal(service.submitSetup(white.game.id, white.token, ["r", "r", "b", "b", "q", "n", "n", "k"]).ok, false);
  const whiteReady = service.submitSetup(white.game.id, white.token, CLASSIC_BACK_RANK);
  assert.equal(whiteReady.ok, true);
  if (whiteReady.ok) assert.equal(whiteReady.value.status, "setup");
  const blackReady = service.submitSetup(white.game.id, black.value.token, randomBackRank());
  assert.equal(blackReady.ok, true);
  if (blackReady.ok) {
    assert.equal(blackReady.value.status, "active");
    assert.equal(new Chess(blackReady.value.fen).turn(), "w");
  }
});

test("Chess960 castling works when the king starts away from e1", () => {
  const chess = new Chess("4k3/8/8/8/8/8/8/1K5R w K - 0 1");
  const castle = chess.moves({ square: "b1", verbose: true }).find((move) => move.san === "O-O");
  assert.ok(castle);
  chess.move({ from: "b1", to: "g1" });
  assert.equal(chess.fen().split(" ")[0], "4k3/8/8/8/8/8/8/5RK1");
});

function affordableSelection(hand: NonNullable<GameView["chaos"]>["hand"]) {
  const common = hand.find((card) => card.rarity === "common");
  const rare = hand.find((card) => card.rarity === "rare");
  assert.ok(common && rare);
  return [common.id, rare.id];
}

test("Chaos card drafts stay private until both players lock their selections", () => {
  const service = new GameService();
  const white = service.create("white", "chaos_bonus");
  const black = service.join(white.game.id, "black");
  assert.equal(black.ok, true);
  if (!black.ok) return;

  const whiteSelection = affordableSelection(white.game.chaos!.hand);
  const blackSelection = affordableSelection(black.value.game.chaos!.hand);
  assert.equal(service.submitCards(white.game.id, white.token, [whiteSelection[0]]).ok, false);
  assert.equal(service.submitCards(white.game.id, white.token, whiteSelection).ok, true);

  const updates = service.clientUpdates(white.game.id);
  const whiteView = updates.find((update) => update.socketId === "white")!.game;
  const blackView = updates.find((update) => update.socketId === "black")!.game;
  assert.deepEqual(whiteView.chaos?.selection, whiteSelection);
  assert.deepEqual(blackView.chaos?.selection, []);
  assert.equal(whiteView.chaos?.revealed, null);
  assert.equal(blackView.chaos?.revealed, null);

  assert.equal(service.submitCards(white.game.id, black.value.token, blackSelection).ok, true);
  const revealedWhiteView = service.clientUpdates(white.game.id).find((update) => update.socketId === "white")!.game;
  assert.deepEqual(revealedWhiteView.chaos?.revealed?.white.map((card) => card.id), whiteSelection);
  assert.deepEqual(revealedWhiteView.chaos?.revealed?.black.map((card) => card.id), blackSelection);
});

test("one provisional Chaos card survives reconnection and can be completed later", () => {
  const service = new GameService();
  const white = service.create("white", "chaos_bonus");
  const black = service.join(white.game.id, "black");
  assert.equal(black.ok, true);
  if (!black.ok) return;

  const hand = white.game.chaos!.hand;
  const firstCard = hand.find((card) => card.rarity === "common")!;
  const secondCard = hand.find((card) => card.rarity === "rare")!;
  assert.equal(service.saveCardDraft(white.game.id, white.token, [firstCard.id]).ok, true);
  assert.equal(service.saveCardDraft(white.game.id, white.token, [firstCard.id, secondCard.id]).ok, false);

  const whiteUpdate = service.clientUpdates(white.game.id).find((update) => update.socketId === "white")!.game;
  const blackUpdate = service.clientUpdates(white.game.id).find((update) => update.socketId === "black")!.game;
  assert.deepEqual(whiteUpdate.chaos?.selection, [firstCard.id]);
  assert.deepEqual(blackUpdate.chaos?.selection, []);
  assert.equal(whiteUpdate.chaos?.ready, false);

  const resumed = service.join(white.game.id, "white-after-refresh", white.token);
  assert.equal(resumed.ok, true);
  if (!resumed.ok) return;
  assert.deepEqual(resumed.value.game.chaos?.selection, [firstCard.id]);
  assert.equal(resumed.value.game.chaos?.ready, false);

  const locked = service.submitCards(white.game.id, white.token, [firstCard.id, secondCard.id]);
  assert.equal(locked.ok, true);
  if (locked.ok) {
    assert.deepEqual(locked.value.chaos?.selection, [firstCard.id, secondCard.id]);
    assert.equal(locked.value.chaos?.ready, true);
  }
});

test("Chaos rerolls give one free draw and charge one budget point for the next draw", () => {
  const service = new GameService();
  const white = service.create("white", "chaos_bonus");
  const black = service.join(white.game.id, "black");
  assert.equal(black.ok, true);
  if (!black.ok) return;
  const blackHand = black.value.game.chaos!.hand.map((card) => card.id);

  const freeReroll = service.rerollCards(white.game.id, white.token);
  assert.equal(freeReroll.ok, true);
  if (!freeReroll.ok) return;
  assert.equal(freeReroll.value.chaos?.rerollsUsed, 1);
  assert.equal(freeReroll.value.chaos?.rerollPoints, 0);
  assert.equal(freeReroll.value.chaos?.draftBudget, 4);
  assert.equal(freeReroll.value.chaos?.rerollCost, 1);
  assert.ok(freeReroll.value.chaos!.hand.every((card) => !white.game.chaos!.hand.some((initial) => initial.id === card.id)));
  assert.deepEqual(
    service.clientUpdates(white.game.id).find((update) => update.socketId === "black")!.game.chaos?.hand.map((card) => card.id),
    blackHand,
  );

  const paidReroll = service.rerollCards(white.game.id, white.token);
  assert.equal(paidReroll.ok, true);
  if (!paidReroll.ok) return;
  assert.equal(paidReroll.value.chaos?.rerollsUsed, 2);
  assert.equal(paidReroll.value.chaos?.rerollPoints, 1);
  assert.equal(paidReroll.value.chaos?.draftBudget, 3);
  assert.equal(paidReroll.value.chaos?.rerollCost, null);
  assert.equal(service.rerollCards(white.game.id, white.token).ok, false);

  const selection = affordableSelection(paidReroll.value.chaos!.hand);
  assert.equal(service.submitCards(white.game.id, white.token, selection).ok, true);
  assert.equal(service.rerollCards(white.game.id, white.token).ok, false);
});

function chaosFixture(
  mode: "chaos_bonus" | "chaos_risk",
  effect: NonNullable<GameView["chaos"]>["hand"][number]["effect"],
  fen: string,
) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const service = new GameService(() => new ClassicChessEngine(fen));
    const white = service.create("white", mode);
    const black = service.join(white.game.id, "black");
    if (!black.ok) continue;
    const card = white.game.chaos!.hand.find((item) => item.effect === effect);
    const companion = card && white.game.chaos!.hand.find((item) =>
      item.id !== card.id && item.cost + card.cost <= 4,
    );
    if (!card || !companion) continue;
    const whiteReady = service.submitCards(white.game.id, white.token, [card.id, companion.id]);
    const blackReady = service.submitCards(white.game.id, black.value.token, affordableSelection(black.value.game.chaos!.hand));
    if (whiteReady.ok && blackReady.ok) {
      return { service, gameId: white.game.id, token: white.token, cardId: card.id };
    }
  }
  assert.fail(`Unable to draw card with effect ${effect}`);
}

test("new Chaos cards apply their distinct moves and penalties", () => {
  const cases = [
    { mode: "chaos_bonus", effect: "pawn_diagonal_push", fen: "4k3/8/8/8/8/8/P7/4K3 w - - 0 1", from: "a2", to: "b3" },
    { mode: "chaos_bonus", effect: "knight_step", fen: "4k2r/8/8/8/8/8/8/4K1N1 w - - 0 1", from: "g1", to: "g2" },
    { mode: "chaos_bonus", effect: "rook_phase", fen: "4k3/8/8/8/8/P7/P7/R3K3 w - - 0 1", from: "a1", to: "a4" },
    { mode: "chaos_risk", effect: "pawn_retreat", fen: "4k3/8/8/8/P7/8/8/4K3 w - - 0 1", from: "a4", to: "a3" },
    { mode: "chaos_risk", effect: "fragile_knight_step", fen: "4k2r/8/8/8/8/8/8/4K1N1 w - - 0 1", from: "g1", to: "g2" },
    { mode: "chaos_risk", effect: "queen_tunnel", fen: "4k3/3p4/8/8/3p4/8/8/3QK3 w - - 0 1", from: "d1", to: "d7" },
  ] as const;

  for (const cardCase of cases) {
    const fixture = chaosFixture(cardCase.mode, cardCase.effect, cardCase.fen);
    const moved = fixture.service.move(
      fixture.gameId,
      fixture.token,
      cardCase.from,
      cardCase.to,
      undefined,
      fixture.cardId,
    );
    assert.equal(moved.ok, true, moved.ok ? `${cardCase.effect} should succeed` : `${cardCase.effect}: ${moved.error}`);
    if (!moved.ok) continue;
    const chess = new Chess(moved.value.fen);
    assert.equal(chess.get(cardCase.to)?.color, "w", `${cardCase.effect} should put its piece on the destination`);
    if (cardCase.effect === "pawn_retreat" || cardCase.effect === "fragile_knight_step" || cardCase.effect === "queen_tunnel") {
      assert.equal(moved.value.chaos?.effects.some((effect) => effect.cardId === fixture.cardId && effect.kind === "frozen"), true);
    }
    if (cardCase.effect === "queen_tunnel") {
      assert.equal(chess.get("d4"), undefined);
      assert.equal(chess.get("d7")?.type, "q");
    }
  }
});

test("Chaos double-knight move validates both destinations and preserves the card after rejection", () => {
  let fixture: {
    service: GameService;
    gameId: string;
    whiteToken: string;
    blackToken: string;
    cardId: string;
    whiteHand: NonNullable<GameView["chaos"]>["hand"];
    blackHand: NonNullable<GameView["chaos"]>["hand"];
  } | null = null;

  for (let attempt = 0; attempt < 100 && !fixture; attempt++) {
    const service = new GameService();
    const white = service.create("white", "chaos_bonus");
    const black = service.join(white.game.id, "black");
    if (!black.ok) continue;
    const card = white.game.chaos!.hand.find((item) => item.effect === "double_knight");
    if (card) {
      fixture = {
        service,
        gameId: white.game.id,
        whiteToken: white.token,
        blackToken: black.value.token,
        cardId: card.id,
        whiteHand: white.game.chaos!.hand,
        blackHand: black.value.game.chaos!.hand,
      };
    }
  }

  assert.ok(fixture, "expected to draw a double-knight card");
  const whiteSelection = [
    fixture.whiteHand.find((card) => card.effect === "double_knight")!.id,
    fixture.whiteHand.find((card) => card.rarity === "common")!.id,
  ];
  const blackSelection = affordableSelection(fixture.blackHand);
  assert.equal(fixture.service.submitCards(fixture.gameId, fixture.whiteToken, whiteSelection).ok, true);
  assert.equal(fixture.service.submitCards(fixture.gameId, fixture.blackToken, blackSelection).ok, true);

  assert.equal(fixture.service.move(fixture.gameId, fixture.whiteToken, "g1", "f3", undefined, fixture.cardId, "f5").ok, false);
  const moved = fixture.service.move(fixture.gameId, fixture.whiteToken, "g1", "f3", undefined, fixture.cardId, "g5");
  assert.equal(moved.ok, true);
  if (moved.ok) {
    assert.equal(new Chess(moved.value.fen).get("g5")?.type, "n");
    assert.equal(moved.value.history.at(-1), "Nf3 · Ng5");
  }
});
