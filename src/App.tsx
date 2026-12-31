import { useEffect, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import { io } from "socket.io-client";
import type { GameMode, GameView, PlayerColor } from "../server/game-service";
import { CLASSIC_BACK_RANK, isValidBackRank, randomBackRank, type BackRank } from "../shared/chess-setup";

const socket = io(import.meta.env.VITE_SERVER_URL || undefined, { autoConnect: false });
const symbols: Record<string, string> = {
  wk: "♔", wq: "♕", wr: "♖", wb: "♗", wn: "♘", wp: "♙",
  bk: "♚", bq: "♛", br: "♜", bb: "♝", bn: "♞", bp: "♟",
};

function tokenKey(id: string) {
  return `echiquier:seat:${id}`;
}

function routeGameId() {
  const match = window.location.pathname.match(/^\/game\/([a-zA-Z0-9_-]+)$/);
  return match?.[1] ?? null;
}

export default function App() {
  const [gameId, setGameId] = useState(routeGameId);
  const [game, setGame] = useState<GameView | null>(null);
  const [seat, setSeat] = useState<PlayerColor | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Square | null>(null);
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [copied, setCopied] = useState(false);
  const [setupDraft, setSetupDraft] = useState<BackRank>([...CLASSIC_BACK_RANK]);
  const [setupSelected, setSetupSelected] = useState<number | null>(null);
  const chess = useMemo(() => new Chess(game?.fen), [game?.fen]);

  useEffect(() => {
    const onPop = () => {
      setGameId(routeGameId());
      setGame(null);
      setSeat(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    socket.connect();
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onUpdate = (next: GameView) => {
      setGame(next);
      setNotice("");
      setSelected(null);
    };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("game:update", onUpdate);
    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("game:update", onUpdate);
    };
  }, []);

  useEffect(() => {
    if (!gameId || !socket.connected) return;
    const token = localStorage.getItem(tokenKey(gameId)) ?? undefined;
    socket.emit("game:join", { gameId, token }, (response: {
      ok: boolean;
      game?: GameView;
      token?: string;
      color?: PlayerColor;
      error?: string;
    }) => {
      if (!response.ok || !response.game || !response.token) {
        setNotice(response.error ?? "Impossible de rejoindre la partie.");
        return;
      }
      localStorage.setItem(tokenKey(gameId), response.token);
      setGame(response.game);
      setSeat(response.color ?? null);
      if (response.color && response.game.setup) {
        setSetupDraft([...response.game.setup[response.color].backRank] as BackRank);
      }
    });
  }, [gameId, connected]);

  function navigate(path: string) {
    window.history.pushState({}, "", path);
    setGameId(routeGameId());
    setGame(null);
    setSeat(null);
    setNotice("");
  }

  function createGame(mode: GameMode) {
    setNotice("");
    socket.emit("game:create", { mode }, (response: {
      ok: boolean;
      game?: GameView;
      token?: string;
      color?: PlayerColor;
      error?: string;
    }) => {
      if (!response.ok || !response.game || !response.token || !response.color) {
        setNotice(response.error ?? "Impossible de créer la partie.");
        return;
      }
      localStorage.setItem(tokenKey(response.game.id), response.token);
      navigate(`/game/${response.game.id}`);
      setGame(response.game);
      setSeat(response.color);
      if (response.game.setup) setSetupDraft([...response.game.setup.white.backRank] as BackRank);
    });
  }

  function confirmSetup() {
    if (!gameId || !seat || !isValidBackRank(setupDraft)) return;
    const token = localStorage.getItem(tokenKey(gameId));
    if (!token) {
      setNotice("Votre siège a expiré. Rejoignez à nouveau la partie.");
      return;
    }
    socket.emit("game:setup", { gameId, token, backRank: setupDraft }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (!response.ok || !response.game) {
        setNotice(response.error ?? "Composition refusée.");
        return;
      }
      setGame(response.game);
    });
  }

  function swapSetupPieces(index: number) {
    if (game?.setup?.[seat ?? "white"].ready) return;
    if (setupSelected === null) {
      setSetupSelected(index);
      return;
    }
    const next = [...setupDraft] as BackRank;
    [next[index], next[setupSelected]] = [next[setupSelected], next[index]];
    setSetupDraft(next);
    setSetupSelected(null);
  }

  function attemptMove(from: Square, to: Square) {
    const piece = chess.get(from);
    if (piece?.type === "p" && (to[1] === "8" || to[1] === "1")) {
      setPromotion({ from, to });
      return;
    }
    sendMove(from, to);
  }

  function sendMove(from: Square, to: Square, promote?: string) {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:move", { gameId, token, from, to, promotion: promote }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (response.ok && response.game) setGame(response.game);
      else setNotice(response.error ?? "Déplacement refusé.");
    });
    setPromotion(null);
    setSelected(null);
  }

  async function copyInvite() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const orientedSquares = useMemo(() => {
    const files = seat === "black" ? "hgfedcba" : "abcdefgh";
    const ranks = seat === "black" ? "12345678" : "87654321";
    return [...ranks].flatMap((rank) => [...files].map((file) => `${file}${rank}` as Square));
  }, [seat]);
  const legalTargets = selected
    ? chess.moves({ square: selected, verbose: true }).map((move) => move.to)
    : [];
  const movePairs = game?.history.reduce<string[][]>((pairs, move, index) => {
    if (index % 2 === 0) pairs.push([move]);
    else pairs[pairs.length - 1].push(move);
    return pairs;
  }, []) ?? [];
  const canPlay = game?.status === "active" && game.turn === seat;
  const title = game?.result ?? (game?.status === "waiting"
    ? "En attente d’un adversaire"
    : game?.check
      ? `Échec — aux ${game.turn === "white" ? "Blancs" : "Noirs"} de jouer`
      : game?.turn === "white"
        ? "Aux Blancs de jouer"
        : "Aux Noirs de jouer");

  if (!gameId) {
    return (
      <main className="landing">
        <nav className="topbar"><a className="brand" href="/" onClick={(event) => { event.preventDefault(); navigate("/"); }}><span className="brand-mark">♞</span> MultiChess<span className="brand-dot">.</span></a><span className="nav-note">Le jeu, en toute simplicité</span></nav>
        <section className="hero">
          <div className="hero-copy">
            <div className="eyebrow"><span className="live-dot" /> MULTICHESS · ÉCHECS EN LIGNE</div>
            <h1>Une partie.<br /><em>Un ami.</em><br />À vous de jouer.</h1>
            <p className="hero-description">Le plaisir des échecs, sans inscription et sans détour. Créez une partie privée et invitez votre adversaire en un lien.</p>
            <button className="primary-button" onClick={() => createGame("classic")}>Jouer aux échecs <span>↗</span></button>
            <div className="trust-line"><span>♙</span> Gratuit · Privé · En temps réel</div>
          </div>
          <div className="hero-art" aria-hidden="true">
            <div className="orbit orbit-one" /><div className="orbit orbit-two" />
            <div className="hero-board">{Array.from({ length: 64 }, (_, i) => <div key={i} className={(Math.floor(i / 8) + i % 8) % 2 ? "art-square light" : "art-square dark"} />)}</div>
            <span className="floating-piece piece-knight">♞</span><span className="floating-piece piece-queen">♛</span>
            <div className="art-caption"><span className="live-dot" /> SALON PRIVÉ <span>·</span> 2 JOUEURS</div>
          </div>
        </section>
        <section className="mode-section">
          <div className="mode-heading"><span className="section-kicker">CHOISISSEZ VOTRE PARTIE</span><h2>Trois façons de jouer.</h2></div>
          <div className="mode-grid">
            <button className="mode-card" onClick={() => createGame("classic")}><span className="mode-icon">♙</span><span className="mode-number">01 / CLASSIQUE</span><strong>Partie classique</strong><span>Les règles traditionnelles, pour une partie sans détour.</span><i>Créer une partie <b>↗</b></i></button>
            <button className="mode-card" onClick={() => createGame("random")}><span className="mode-icon">⟳</span><span className="mode-number">02 / CHESS960</span><strong>Placement aléatoire</strong><span>Nouvelle disposition à chaque partie. Roque Chess960 inclus.</span><i>Créer une partie <b>↗</b></i></button>
            <button className="mode-card" onClick={() => createGame("custom")}><span className="mode-icon">♜</span><span className="mode-number">03 / SUR MESURE</span><strong>Votre composition</strong><span>Chaque joueur compose son camp avant le premier coup.</span><i>Composer une partie <b>↗</b></i></button>
          </div>
        </section>
        <section className="steps"><div className="step"><span>01</span><h3>Créez votre salon</h3><p>Une partie privée est prête en un clic.</p></div><div className="step"><span>02</span><h3>Invitez votre ami</h3><p>Copiez le lien et partagez-le où vous voulez.</p></div><div className="step"><span>03</span><h3>Jouez ensemble</h3><p>Les coups se synchronisent instantanément.</p></div></section>
        <footer className="landing-footer"><span>♞ MultiChess.</span><span>Un jeu intemporel, à portée de lien.</span></footer>
      </main>
    );
  }

  return (
    <main className="game-page">
      <nav className="topbar"><a className="brand" href="/" onClick={(event) => { event.preventDefault(); navigate("/"); }}><span className="brand-mark">♞</span> MultiChess<span className="brand-dot">.</span></a><div className="game-nav"><span className="private-label"><span className="lock-icon">⌑</span> PARTIE PRIVÉE</span><span className={`connection ${connected ? "online" : ""}`}><i /> {connected ? "Connecté" : "Reconnexion…"}</span></div></nav>
      {notice && <div className="notice" role="alert">{notice}<button onClick={() => setNotice("")}>×</button></div>}
      {!game ? <div className="loading"><span className="spinner" /> Connexion à la partie…</div> : <>
      {game.mode === "custom" && (game.status === "waiting" || game.status === "setup") && seat && <section className="setup-panel">
        <div className="setup-copy"><span className="section-kicker">AVANT LA PARTIE · {seat === "white" ? "BLANCS" : "NOIRS"}</span><h2>Composez votre rangée.</h2><p>Choisissez l’ordre de vos pièces majeures. Touchez deux cases pour les échanger ; vos huit pions restent sur leur rangée.</p></div>
        <div className="setup-board" aria-label="Composition des pièces">
          {setupDraft.map((kind, index) => <button key={index} className={`setup-square ${(index % 2) ? "square-light" : "square-dark"} ${setupSelected === index ? "selected" : ""}`} onClick={() => swapSetupPieces(index)} aria-label={`Case ${index + 1}, ${kind}`}><span className={`piece ${seat === "white" ? "white-piece" : "black-piece"}`}>{symbols[`${seat === "white" ? "w" : "b"}${kind}`]}</span></button>)}
        </div>
        <div className="setup-actions">
          {game.setup?.[seat]?.ready ? <span className="setup-ready">✓ Votre composition est confirmée</span> : <>
            <button className="secondary-button" onClick={() => { setSetupDraft(randomBackRank()); setSetupSelected(null); }}>Mélanger</button>
            <button className="primary-button setup-confirm" disabled={!isValidBackRank(setupDraft)} onClick={confirmSetup}>Confirmer mon camp <span>✓</span></button>
          </>}
        </div>
        <div className="setup-opponent">{game.setup?.[seat === "white" ? "black" : "white"]?.ready ? "Votre adversaire a confirmé son camp." : "En attente de la composition de votre adversaire."}</div>
      </section>}
      <div className="game-layout">
        <section className="board-column">
          <div className="opponent-row">
            <div className="player-avatar dark-avatar">♚</div>
            <div className="player-meta"><strong>Joueur noir</strong><span><i className={`presence ${game.players.black?.connected ? "present" : ""}`} />{game.players.black ? (game.players.black.connected ? "En ligne" : "Déconnecté") : "En attente…"}</span></div>
            {game.turn === "black" && game.status === "active" && <span className="turn-pill">À son tour</span>}
          </div>
          <div className="board-frame">
            <div className="rank-labels">{[...(seat === "black" ? "12345678" : "87654321")].map((r) => <span key={r}>{r}</span>)}</div>
            <div className="chessboard">
              {orientedSquares.map((square, index) => {
                const piece = chess.get(square);
                const isSelected = selected === square;
                const isTarget = legalTargets.includes(square);
                const checked = game.check && game.check === seat && piece?.type === "k" && game.turn === seat;
                return <button key={square} className={`square ${(Math.floor(index / 8) + index % 8) % 2 ? "square-light" : "square-dark"} ${isSelected ? "selected" : ""} ${checked ? "in-check" : ""}`} onClick={() => {
                  if (isTarget && selected) { attemptMove(selected, square); return; }
                  if (piece && piece.color === (seat === "white" ? "w" : "b") && canPlay) setSelected(isSelected ? null : square);
                  else setSelected(null);
                }} aria-label={`${square}${piece ? ` ${piece.color === "w" ? "blanche" : "noire"} ${piece.type}` : ""}`}>
                  {piece && <span className={`piece ${piece.color === "w" ? "white-piece" : "black-piece"}`}>{symbols[`${piece.color}${piece.type}`]}</span>}
                  {isTarget && <span className={piece ? "capture-ring" : "move-dot"} />}
                  {index >= 56 && <span className="file-coordinate">{square[0]}</span>}
                </button>;
              })}
            </div>
          </div>
          <div className="player-row">
            <div className="player-avatar light-avatar">♔</div>
            <div className="player-meta"><strong>Vous · {seat === "white" ? "Blancs" : "Noirs"}</strong><span><i className={`presence ${game.players[seat ?? "white"]?.connected ? "present" : ""}`} />{game.players[seat ?? "white"]?.connected ? "En ligne" : "Déconnecté"}</span></div>
            {game.turn === seat && game.status === "active" && <span className="turn-pill">À votre tour</span>}
          </div>
        </section>
        <aside className="game-sidebar">
          <div className="status-card"><span className="section-kicker">ÉTAT DE LA PARTIE</span><div className="status-title"><span className={`status-indicator ${game.status === "active" ? "playing" : ""}`} />{game.status === "setup" ? "Préparation des camps" : title}</div>{(game.status === "waiting" || game.status === "setup") && <p className="status-hint">Partagez le lien pour inviter votre adversaire.</p>}<span className="mode-badge">{game.mode === "classic" ? "♙ CLASSIQUE" : game.mode === "random" ? "⟳ CHESS960" : "♜ COMPOSITION PERSONNALISÉE"}</span></div>
          <button className="invite-button" onClick={copyInvite}><span>↗</span>{copied ? "Lien copié !" : "Copier le lien d’invitation"}</button>
          {promotion && <div className="promotion-card"><span className="section-kicker">PROMOTION DU PION</span><div className="promotion-options">{["q", "r", "b", "n"].map((kind) => <button key={kind} onClick={() => sendMove(promotion.from, promotion.to, kind)}>{symbols[`${seat === "white" ? "w" : "b"}${kind}`]}</button>)}</div></div>}
          <div className="moves-card"><div className="moves-heading"><span className="section-kicker">HISTORIQUE</span><span>{game.history.length} coups</span></div>{movePairs.length ? <div className="move-list">{movePairs.map((pair, i) => <div className="move-line" key={i}><span>{String(i + 1).padStart(2, "0")}</span><strong>{pair[0]}</strong><strong>{pair[1] ?? "·"}</strong></div>)}</div> : <div className="empty-moves"><span>♟</span><p>Les coups apparaîtront ici.</p></div>}</div>
          <div className="game-footnote"><span>♙</span> {game.mode === "classic" ? "Les règles classiques, rien de plus." : "Déplacements classiques · Roque Chess960."}</div>
        </aside>
      </div></>}
    </main>
  );
}
