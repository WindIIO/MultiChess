import express from "express";
import { createServer } from "node:http";
import path from "node:path";
import { Server } from "socket.io";
import { GameService } from "./game-service.js";

const app = express();
const httpServer = createServer(app);
const allowedOrigin = process.env.CLIENT_ORIGIN;
const io = new Server(httpServer, {
  cors: allowedOrigin ? { origin: allowedOrigin, methods: ["GET", "POST"] } : undefined,
});
const games = new GameService();
const port = Number(process.env.PORT ?? 3001);

app.get("/health", (_request, response) => response.json({ status: "ok" }));

if (process.env.NODE_ENV === "production") {
  const webRoot = path.resolve("dist");
  app.use(express.static(webRoot));
  app.get(/.*/, (_request, response) => response.sendFile(path.join(webRoot, "index.html")));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function acknowledge(reply: unknown, response: unknown) {
  if (typeof reply === "function") reply(response);
}

function broadcastGame(gameId: string) {
  for (const update of games.clientUpdates(gameId)) {
    io.to(update.socketId).emit("game:update", update.game);
  }
}

io.on("connection", (socket) => {
  socket.on("game:create", (payload: unknown, reply: unknown) => {
    const mode = isRecord(payload) ? payload.mode : "classic";
    if (mode !== "classic" && mode !== "random" && mode !== "custom" &&
        mode !== "chaos_bonus" && mode !== "chaos_risk") {
      acknowledge(reply, { ok: false, error: "Mode de jeu invalide." });
      return;
    }
    const created = games.create(socket.id, mode);
    socket.join(created.game.id);
    acknowledge(reply, { ok: true, ...created });
  });

  socket.on(
    "game:join",
    (payload: unknown, reply: unknown) => {
      if (!isRecord(payload)) {
        acknowledge(reply, { ok: false, error: "Demande invalide." });
        return;
      }
      const { gameId, token } = payload;
      if (
        typeof gameId !== "string" ||
        gameId.length > 32 ||
        (token !== undefined && (typeof token !== "string" || token.length > 128))
      ) {
        acknowledge(reply, { ok: false, error: "Demande invalide." });
        return;
      }
      const joined = games.join(gameId, socket.id, token);
      if (!joined.ok) {
        acknowledge(reply, joined);
        return;
      }
      socket.join(gameId);
      acknowledge(reply, { ok: true, ...joined.value });
      broadcastGame(gameId);
    },
  );

  socket.on("game:setup", (payload: unknown, reply: unknown) => {
    if (!isRecord(payload) || typeof payload.gameId !== "string" || typeof payload.token !== "string" || !Array.isArray(payload.backRank)) {
      acknowledge(reply, { ok: false, error: "Composition invalide." });
      return;
    }
    if (payload.backRank.length !== 8 || !payload.backRank.every((piece) => typeof piece === "string")) {
      acknowledge(reply, { ok: false, error: "Composition invalide." });
      return;
    }
    const configured = games.submitSetup(payload.gameId, payload.token, payload.backRank);
    acknowledge(reply, configured.ok ? { ok: true, game: configured.value } : configured);
    if (configured.ok) broadcastGame(payload.gameId);
  });

  socket.on("game:cards:submit", (payload: unknown, reply: unknown) => {
    if (!isRecord(payload) || typeof payload.gameId !== "string" || typeof payload.token !== "string" ||
        !Array.isArray(payload.selection) || !payload.selection.every((cardId) => typeof cardId === "string")) {
      acknowledge(reply, { ok: false, error: "Sélection de cartes invalide." });
      return;
    }
    const submitted = games.submitCards(payload.gameId, payload.token, payload.selection);
    acknowledge(reply, submitted.ok ? { ok: true, game: submitted.value } : submitted);
    if (submitted.ok) broadcastGame(payload.gameId);
  });

  socket.on("game:cards:draft", (payload: unknown, reply: unknown) => {
    if (!isRecord(payload) || typeof payload.gameId !== "string" || typeof payload.token !== "string" ||
        !Array.isArray(payload.selection) || payload.selection.length > 1 ||
        !payload.selection.every((cardId) => typeof cardId === "string")) {
      acknowledge(reply, { ok: false, error: "Choix provisoire invalide." });
      return;
    }
    const saved = games.saveCardDraft(payload.gameId, payload.token, payload.selection);
    acknowledge(reply, saved.ok ? { ok: true, game: saved.value } : saved);
    if (saved.ok) broadcastGame(payload.gameId);
  });

  socket.on("game:cards:reroll", (payload: unknown, reply: unknown) => {
    if (!isRecord(payload) || typeof payload.gameId !== "string" || typeof payload.token !== "string") {
      acknowledge(reply, { ok: false, error: "Demande de relance invalide." });
      return;
    }
    const rerolled = games.rerollCards(payload.gameId, payload.token);
    acknowledge(reply, rerolled.ok ? { ok: true, game: rerolled.value } : rerolled);
    if (rerolled.ok) broadcastGame(payload.gameId);
  });

  socket.on("game:card-action", (payload: unknown, reply: unknown) => {
    if (!isRecord(payload) || typeof payload.gameId !== "string" || typeof payload.token !== "string" ||
        typeof payload.cardId !== "string" || typeof payload.square !== "string" ||
        !/^[a-h][1-8]$/.test(payload.square)) {
      acknowledge(reply, { ok: false, error: "Action de carte invalide." });
      return;
    }
    const used = games.useCardAction(payload.gameId, payload.token, payload.cardId, payload.square);
    acknowledge(reply, used.ok ? { ok: true, game: used.value } : used);
    if (used.ok) broadcastGame(payload.gameId);
  });

  socket.on(
    "game:move",
    (
      payload: unknown,
      reply: unknown,
    ) => {
      if (!isRecord(payload)) {
        acknowledge(reply, { ok: false, error: "Demande de déplacement invalide." });
        return;
      }
      const { gameId, token, from, to, promotion, cardId, secondTo } = payload;
      if (
        typeof gameId !== "string" ||
        typeof token !== "string" ||
        token.length > 128 ||
        typeof from !== "string" ||
        typeof to !== "string" ||
        (promotion !== undefined && typeof promotion !== "string") ||
        (cardId !== undefined && typeof cardId !== "string") ||
        (secondTo !== undefined && typeof secondTo !== "string") ||
        !/^[a-h][1-8]$/.test(from) ||
        !/^[a-h][1-8]$/.test(to) ||
        (secondTo !== undefined && !/^[a-h][1-8]$/.test(secondTo)) ||
        (promotion !== undefined && (typeof promotion !== "string" || !["q", "r", "b", "n"].includes(promotion)))
      ) {
        acknowledge(reply, { ok: false, error: "Demande de déplacement invalide." });
        return;
      }
      const moved = games.move(gameId, token, from, to, promotion, cardId, secondTo);
      acknowledge(reply, moved.ok ? { ok: true, game: moved.value } : moved);
      if (moved.ok) broadcastGame(gameId);
    },
  );

  socket.on("disconnect", () => {
    for (const gameId of games.disconnect(socket.id)) broadcastGame(gameId);
  });
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Échiquier server listening on port ${port}`);
});
