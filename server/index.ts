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

io.on("connection", (socket) => {
  socket.on("game:create", (payload: unknown, reply: unknown) => {
    const mode = isRecord(payload) ? payload.mode : "classic";
    if (mode !== "classic" && mode !== "random" && mode !== "custom") {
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
      io.to(gameId).emit("game:update", joined.value.game);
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
    if (configured.ok) io.to(payload.gameId).emit("game:update", configured.value);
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
      const { gameId, token, from, to, promotion } = payload;
      if (
        typeof gameId !== "string" ||
        typeof token !== "string" ||
        token.length > 128 ||
        typeof from !== "string" ||
        typeof to !== "string" ||
        !/^[a-h][1-8]$/.test(from) ||
        !/^[a-h][1-8]$/.test(to) ||
        (promotion !== undefined && (typeof promotion !== "string" || !["q", "r", "b", "n"].includes(promotion)))
      ) {
        acknowledge(reply, { ok: false, error: "Demande de déplacement invalide." });
        return;
      }
      const moved = games.move(gameId, token, from, to, promotion);
      acknowledge(reply, moved.ok ? { ok: true, game: moved.value } : moved);
      if (moved.ok) io.to(gameId).emit("game:update", moved.value);
    },
  );

  socket.on("disconnect", () => {
    for (const changed of games.disconnect(socket.id)) {
      io.to(changed.id).emit("game:update", changed.game);
    }
  });
});

httpServer.listen(port, "0.0.0.0", () => {
  console.log(`Échiquier server listening on port ${port}`);
});
