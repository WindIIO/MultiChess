import { useEffect, useMemo, useState } from "react";
import { Chess, type Square } from "chess.js";
import { io } from "socket.io-client";
import type { GameMode, GameView, PlayerColor } from "../server/game-service";
import { CLASSIC_BACK_RANK, isValidBackRank, randomBackRank, type BackRank } from "../shared/chess-setup";
import { CHAOS_BUDGET, CHAOS_SELECTION_SIZE, type ChaosCard } from "../shared/card-catalog";

const socket = io(import.meta.env.VITE_SERVER_URL || undefined, { autoConnect: false });
const symbols: Record<string, string> = {
  wk: "♚", wq: "♛", wr: "♜", wb: "♝", wn: "♞", wp: "♟",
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
  const [promotion, setPromotion] = useState<{ from: Square; to: Square; cardId?: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [setupDraft, setSetupDraft] = useState<BackRank>([...CLASSIC_BACK_RANK]);
  const [setupSelected, setSetupSelected] = useState<number | null>(null);
  const [chaosSelection, setChaosSelection] = useState<string[]>([]);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [cardFirstTo, setCardFirstTo] = useState<Square | null>(null);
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
      setCardFirstTo(null);
      if (next.chaos?.ready) setChaosSelection(next.chaos.selection);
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
      setChaosSelection(response.game.chaos?.selection ?? []);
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
      setChaosSelection(response.game.chaos?.selection ?? []);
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
    const activeCard = game?.chaos?.hand.find((card) => card.id === selectedCardId);
    if (activeCard?.effect === "resurrect_pawn") {
      useCardAction(activeCard.id, to);
      return;
    }
    if (activeCard && ["double_knight", "berserker_knight", "overloaded_rook"].includes(activeCard.effect)) {
      if (!cardFirstTo) {
        setCardFirstTo(to);
        setNotice("Choisissez la destination du second déplacement.");
        return;
      }
      sendMove(from, cardFirstTo, undefined, activeCard.id, to);
      setCardFirstTo(null);
      return;
    }
    const piece = chess.get(from);
    if (piece?.type === "p" && (to[1] === "8" || to[1] === "1")) {
      setPromotion({ from, to, ...(activeCard ? { cardId: activeCard.id } : {}) });
      return;
    }
    sendMove(from, to, undefined, activeCard?.id);
  }

  function sendMove(from: Square, to: Square, promote?: string, cardId?: string, secondTo?: Square) {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:move", { gameId, token, from, to, promotion: promote, cardId, secondTo }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (response.ok && response.game) {
        setGame(response.game);
        setSelectedCardId(null);
      }
      else setNotice(response.error ?? "Déplacement refusé.");
    });
    setPromotion(null);
    setSelected(null);
  }

  function submitChaosCards() {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:cards:submit", { gameId, token, selection: chaosSelection }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (!response.ok || !response.game) {
        setNotice(response.error ?? "Sélection refusée.");
        return;
      }
      setGame(response.game);
    });
  }

  function saveChaosCardDraft() {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:cards:draft", { gameId, token, selection: chaosSelection }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (!response.ok || !response.game) {
        setNotice(response.error ?? "Choix provisoire refusé.");
        return;
      }
      setGame(response.game);
      setChaosSelection(response.game.chaos?.selection ?? []);
      setNotice("");
    });
  }

  function rerollChaosCards() {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:cards:reroll", { gameId, token }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (!response.ok || !response.game) {
        setNotice(response.error ?? "Relance refusée.");
        return;
      }
      setGame(response.game);
      setChaosSelection([]);
    });
  }

  function useCardAction(cardId: string, square: Square) {
    const token = gameId ? localStorage.getItem(tokenKey(gameId)) : null;
    if (!gameId || !token) return;
    socket.emit("game:card-action", { gameId, token, cardId, square }, (response: {
      ok: boolean;
      game?: GameView;
      error?: string;
    }) => {
      if (!response.ok || !response.game) {
        setNotice(response.error ?? "Action de carte refusée.");
        return;
      }
      setGame(response.game);
      setSelectedCardId(null);
    });
  }

  function toggleChaosCard(card: ChaosCard) {
    setChaosSelection((current) => {
      if (current.includes(card.id)) return current.filter((id) => id !== card.id);
      if (current.length >= CHAOS_SELECTION_SIZE) return current;
      const currentCost = current.reduce((sum, id) => sum + (game?.chaos?.hand.find((item) => item.id === id)?.cost ?? 0), 0);
      const budget = game?.chaos?.draftBudget ?? CHAOS_BUDGET;
      if (currentCost + card.cost > budget) {
        setNotice(`Le budget de ${budget} points serait dépassé.`);
        return current;
      }
      return [...current, card.id];
    });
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
  const legalTargets = selected && !cardFirstTo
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
          <div className="mode-heading"><span className="section-kicker">CHOISISSEZ VOTRE PARTIE</span><h2>Cinq façons de jouer.</h2></div>
          <div className="mode-grid">
            <button className="mode-card" onClick={() => createGame("classic")}><span className="mode-icon">♙</span><span className="mode-number">01 / CLASSIQUE</span><strong>Partie classique</strong><span>Les règles traditionnelles, pour une partie sans détour.</span><i>Créer une partie <b>↗</b></i></button>
            <button className="mode-card" onClick={() => createGame("random")}><span className="mode-icon">⟳</span><span className="mode-number">02 / CHESS960</span><strong>Placement aléatoire</strong><span>Nouvelle disposition à chaque partie. Roque Chess960 inclus.</span><i>Créer une partie <b>↗</b></i></button>
            <button className="mode-card" onClick={() => createGame("custom")}><span className="mode-icon">♜</span><span className="mode-number">03 / SUR MESURE</span><strong>Votre composition</strong><span>Chaque joueur compose son camp avant le premier coup.</span><i>Composer une partie <b>↗</b></i></button>
            <button className="mode-card chaos-bonus-card" onClick={() => createGame("chaos_bonus")}><span className="mode-icon">✦</span><span className="mode-number">04 / CHAOS BONUS</span><strong>Capacités spéciales</strong><span>Choisissez vos pouvoirs secrets et surprenez votre adversaire.</span><i>Créer une partie <b>↗</b></i></button>
            <button className="mode-card chaos-risk-card" onClick={() => createGame("chaos_risk")}><span className="mode-icon">⚡</span><span className="mode-number">05 / CHAOS RISQUE</span><strong>Pouvoirs à double tranchant</strong><span>Des avantages puissants, assortis de contraintes à maîtriser.</span><i>Créer une partie <b>↗</b></i></button>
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
      {game.chaos && (game.status === "draft" || game.status === "waiting") && <section className="setup-panel chaos-panel">
        <div className="setup-copy"><span className="section-kicker">PHASE DE DRAFT · SÉLECTION PRIVÉE</span><h2>Choisissez vos cartes.</h2><p>Votre tirage est secret. Enregistrez une carte provisoire pour la retrouver après actualisation, puis verrouillez vos deux cartes dans le budget restant de {game.chaos.draftBudget} points. La première relance est gratuite ; chaque relance suivante coûte 1 point pris sur ce budget.</p></div>
        <div className="chaos-card-grid">{game.chaos.hand.map((card) => {
          const chosen = chaosSelection.includes(card.id);
          return <button key={card.id} className={`chaos-card ${chosen ? "chosen" : ""}`} onClick={() => !game.chaos?.ready && toggleChaosCard(card)} disabled={game.chaos?.ready ?? true}>
            <span className={`card-rarity ${card.rarity}`}>{card.rarity}</span><strong>{card.name}</strong><span>{card.description}</span><small>{card.cost} points · {card.uses} utilisation</small>
            {card.drawback && <small className="card-drawback">Risque : {card.drawback}</small>}
          </button>;
        })}</div>
        <div className="setup-actions">
          {game.chaos.ready ? <span className="setup-ready">✓ Votre sélection est verrouillée</span> : <>
            <button className="secondary-button reroll-button" disabled={game.chaos.rerollCost === null} onClick={rerollChaosCards}>
              {game.chaos.rerollCost === null ? "Budget insuffisant pour relancer" : game.chaos.rerollCost === 0 ? "Relancer · gratuit" : "Relancer · 1 point"}
            </button>
            <button
              className="primary-button setup-confirm"
              disabled={chaosSelection.length === 0 && game.chaos.selection.length === 0}
              onClick={chaosSelection.length === CHAOS_SELECTION_SIZE ? submitChaosCards : saveChaosCardDraft}
            >
              {chaosSelection.length === CHAOS_SELECTION_SIZE
                ? `Verrouiller 2/2 · ${chaosSelection.reduce((sum, id) => sum + (game.chaos?.hand.find((card) => card.id === id)?.cost ?? 0), 0)}/${game.chaos.draftBudget} pts`
                : chaosSelection.length === 1
                  ? "Enregistrer 1 carte"
                  : game.chaos.selection.length > 0
                    ? "Effacer le choix enregistré"
                    : "Choisir une carte"}
              <span>✓</span>
            </button>
          </>}
        </div>
        <div className="setup-opponent">{game.chaos.opponentReady ? "Votre adversaire a verrouillé sa sélection." : "En attente de la sélection de votre adversaire."}</div>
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
                  if (selectedCardId && game.chaos?.hand.find((card) => card.id === selectedCardId)?.effect === "resurrect_pawn" && canPlay) {
                    useCardAction(selectedCardId, square);
                    return;
                  }
                  if ((isTarget || cardFirstTo || selectedCardId) && selected && canPlay) { attemptMove(selected, square); return; }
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
          <div className="status-card"><span className="section-kicker">ÉTAT DE LA PARTIE</span><div className="status-title"><span className={`status-indicator ${game.status === "active" ? "playing" : ""}`} />{game.status === "setup" ? "Préparation des camps" : game.status === "draft" ? "Préparation des cartes" : title}</div>{(game.status === "waiting" || game.status === "setup" || game.status === "draft") && <p className="status-hint">Partagez le lien pour inviter votre adversaire.</p>}<span className="mode-badge">{game.mode === "classic" ? "♙ CLASSIQUE" : game.mode === "random" ? "⟳ CHESS960" : game.mode === "custom" ? "♜ COMPOSITION PERSONNALISÉE" : game.mode === "chaos_bonus" ? "✦ CHAOS BONUS" : "⚡ CHAOS RISQUE"}</span></div>
          <button className="invite-button" onClick={copyInvite}><span>↗</span>{copied ? "Lien copié !" : "Copier le lien d’invitation"}</button>
          {promotion && <div className="promotion-card"><span className="section-kicker">PROMOTION DU PION</span><div className="promotion-options">{["q", "r", "b", "n"].map((kind) => <button key={kind} onClick={() => sendMove(promotion.from, promotion.to, kind, promotion.cardId)}>{symbols[`${seat === "white" ? "w" : "b"}${kind}`]}</button>)}</div></div>}
          {game.chaos && game.chaos.revealed && <div className="moves-card chaos-status">
            <div className="moves-heading"><span className="section-kicker">CARTES RÉVÉLÉES</span><span>Budget 4</span></div>
            {([seat ?? "white", seat === "white" ? "black" : "white"] as PlayerColor[]).map((color) => <div className="revealed-cards" key={color}><strong>{color === seat ? "Vos cartes" : "Adversaire"}</strong>{game.chaos?.revealed?.[color].map((card) => <span key={card.id}>{card.name}{game.chaos?.used[color].includes(card.id) ? " · utilisée" : ""}</span>)}</div>)}
          </div>}
          {game.chaos && game.status === "active" && seat && <div className="moves-card chaos-status">
            <div className="moves-heading"><span className="section-kicker">VOS CAPACITÉS</span><span>{game.chaos.capturedPawnsAvailable} pion(s) capturé(s)</span></div>
            <div className="ability-list">{game.chaos.revealed?.[seat].map((card) => {
              const used = game.chaos?.used[seat]?.includes(card.id) ?? false;
              return <button key={card.id} className={`ability-button ${selectedCardId === card.id ? "active" : ""}`} disabled={used || !canPlay} onClick={() => {
                setSelectedCardId(selectedCardId === card.id ? null : card.id);
                setCardFirstTo(null);
                setNotice(card.effect === "resurrect_pawn" ? "Choisissez une case libre pour rappeler un pion." : `Capacité sélectionnée : ${card.name}. Cliquez vos pièces puis une destination.`);
              }}><strong>{card.name}</strong><span>{used ? "Utilisée" : card.activation}</span></button>;
            })}</div>
            {game.chaos.effects.filter((effect) => effect.color === seat).map((effect) => <div className="active-effect" key={`${effect.cardId}-${effect.square}`}>{effect.cardId} · {effect.square} · {effect.remainingTurns} tour(s) restant(s)</div>)}
          </div>}
          <div className="moves-card"><div className="moves-heading"><span className="section-kicker">HISTORIQUE</span><span>{game.history.length} coups</span></div>{movePairs.length ? <div className="move-list">{movePairs.map((pair, i) => <div className="move-line" key={i}><span>{String(i + 1).padStart(2, "0")}</span><strong>{pair[0]}</strong><strong>{pair[1] ?? "·"}</strong></div>)}</div> : <div className="empty-moves"><span>♟</span><p>Les coups apparaîtront ici.</p></div>}</div>
          <div className="game-footnote"><span>♙</span> {game.mode.startsWith("chaos_") ? "Échecs classiques avec cartes validées côté serveur." : game.mode === "classic" ? "Les règles classiques, rien de plus." : "Déplacements classiques · Roque Chess960."}</div>
        </aside>
      </div></>}
    </main>
  );
}
