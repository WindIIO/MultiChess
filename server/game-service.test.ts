import test from "node:test";
import assert from "node:assert/strict";
import { GameService } from "./game-service.js";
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
