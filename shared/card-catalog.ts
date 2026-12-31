export type ChaosMode = "chaos_bonus" | "chaos_risk";
export type CardRarity = "common" | "rare" | "legendary";
export type CardEffect =
  | "ghost_rook"
  | "ghost_bishop"
  | "double_knight"
  | "bold_pawn"
  | "resurrect_pawn"
  | "rook_sweep"
  | "fragile_bishop"
  | "fragile_rook"
  | "berserker_knight"
  | "explosive_pawn"
  | "overloaded_rook"
  | "kamikaze_rook"
  | "unstable_queen"
  | "pawn_diagonal_push"
  | "knight_step"
  | "rook_phase"
  | "pawn_retreat"
  | "fragile_knight_step"
  | "queen_tunnel";

export interface ChaosCard {
  id: string;
  name: string;
  mode: ChaosMode;
  rarity: CardRarity;
  cost: 1 | 2 | 3;
  effect: CardEffect;
  description: string;
  advantage: string;
  drawback: string | null;
  activation: string;
  uses: number;
  duration: string;
  restrictions: string[];
  incompatibleWith: string[];
}

export const CHAOS_BUDGET = 4;
export const CHAOS_HAND_SIZE = 3;
export const CHAOS_SELECTION_SIZE = 2;
export const RARITIES: CardRarity[] = ["common", "rare", "legendary"];

export const CHAOS_CARDS: ChaosCard[] = [
  {
    id: "bonus-ghost-rook",
    name: "Tour fantôme",
    mode: "chaos_bonus",
    rarity: "common",
    cost: 1,
    effect: "ghost_rook",
    description: "Une tour passe au-dessus d'une pièce alliée pour atteindre une case sur sa ligne.",
    advantage: "Ignore exactement une pièce alliée sur une trajectoire de tour.",
    drawback: null,
    activation: "Au lieu d'un déplacement normal de tour.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["La case d'arrivée doit être légale et la trajectoire ne peut contenir aucun ennemi."],
    incompatibleWith: [],
  },
  {
    id: "bonus-ghost-bishop",
    name: "Fou fantôme",
    mode: "chaos_bonus",
    rarity: "common",
    cost: 1,
    effect: "ghost_bishop",
    description: "Un fou traverse une pièce alliée pour atteindre une case sur sa diagonale.",
    advantage: "Ignore exactement une pièce alliée sur une trajectoire de fou.",
    drawback: null,
    activation: "Au lieu d'un déplacement normal de fou.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["La case d'arrivée doit être légale et la trajectoire ne peut contenir aucun ennemi."],
    incompatibleWith: [],
  },
  {
    id: "bonus-knight-sprint",
    name: "Cavalier éclair",
    mode: "chaos_bonus",
    rarity: "rare",
    cost: 2,
    effect: "double_knight",
    description: "Un cavalier effectue deux déplacements légaux pendant le même tour.",
    advantage: "Le second déplacement peut capturer.",
    drawback: null,
    activation: "Choisir un cavalier, puis ses deux destinations.",
    uses: 1,
    duration: "Un tour",
    restrictions: ["Le même cavalier doit effectuer les deux déplacements."],
    incompatibleWith: [],
  },
  {
    id: "bonus-bold-pawn",
    name: "Pion courageux",
    mode: "chaos_bonus",
    rarity: "rare",
    cost: 2,
    effect: "bold_pawn",
    description: "Un pion avance de deux cases depuis sa position actuelle si les deux cases sont libres.",
    advantage: "Le double pas n'est pas limité à la case de départ.",
    drawback: null,
    activation: "À la place d'un déplacement normal de pion.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Déplacement vertical uniquement ; une promotion reste obligatoire sur la dernière rangée."],
    incompatibleWith: [],
  },
  {
    id: "bonus-revive",
    name: "Renaissance",
    mode: "chaos_bonus",
    rarity: "legendary",
    cost: 3,
    effect: "resurrect_pawn",
    description: "Rappelle un pion capturé sur une case libre de son camp.",
    advantage: "Récupère un pion perdu.",
    drawback: null,
    activation: "Choisir une case libre des rangées 2 à 7.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Un pion doit avoir été capturé ; le roi ne peut jamais être capturé."],
    incompatibleWith: [],
  },
  {
    id: "bonus-rook-sweep",
    name: "Tour dévastatrice",
    mode: "chaos_bonus",
    rarity: "legendary",
    cost: 3,
    effect: "rook_sweep",
    description: "Une tour capture les pièces adverses alignées sur sa trajectoire.",
    advantage: "Peut capturer jusqu'à deux pièces adverses alignées.",
    drawback: null,
    activation: "Choisir une tour et une cible sur sa ligne.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Aucune pièce alliée ne peut bloquer la trajectoire ; le roi est toujours intouchable."],
    incompatibleWith: [],
  },
  {
    id: "risk-fragile-bishop",
    name: "Fou fragile",
    mode: "chaos_risk",
    rarity: "common",
    cost: 1,
    effect: "fragile_bishop",
    description: "Un fou traverse une pièce alliée, puis reste immobile pendant votre prochain tour.",
    advantage: "Ignore exactement une pièce alliée sur une diagonale.",
    drawback: "Le fou est immobilisé pendant votre prochain tour.",
    activation: "Au lieu d'un déplacement normal de fou.",
    uses: 1,
    duration: "Immobilisé un tour propriétaire",
    restrictions: ["Aucun ennemi ne peut se trouver entre le fou et sa destination."],
    incompatibleWith: [],
  },
  {
    id: "risk-fragile-rook",
    name: "Tour vulnérable",
    mode: "chaos_risk",
    rarity: "common",
    cost: 1,
    effect: "fragile_rook",
    description: "Une tour traverse une pièce alliée, puis reste immobile pendant votre prochain tour.",
    advantage: "Ignore exactement une pièce alliée sur une ligne.",
    drawback: "La tour est immobilisée pendant votre prochain tour.",
    activation: "Au lieu d'un déplacement normal de tour.",
    uses: 1,
    duration: "Immobilisée un tour propriétaire",
    restrictions: ["Aucun ennemi ne peut bloquer la trajectoire."],
    incompatibleWith: [],
  },
  {
    id: "risk-berserker-knight",
    name: "Cavalier berserker",
    mode: "chaos_risk",
    rarity: "rare",
    cost: 2,
    effect: "berserker_knight",
    description: "Un cavalier peut se déplacer deux fois pendant le même tour.",
    advantage: "Le second déplacement peut repositionner le cavalier.",
    drawback: "Le second déplacement ne peut pas capturer.",
    activation: "Choisir un cavalier, puis ses deux destinations.",
    uses: 1,
    duration: "Un tour",
    restrictions: ["Le même cavalier doit effectuer les deux déplacements."],
    incompatibleWith: [],
  },
  {
    id: "risk-explosive-pawn",
    name: "Pion explosif",
    mode: "chaos_risk",
    rarity: "rare",
    cost: 2,
    effect: "explosive_pawn",
    description: "Un pion capture l'ennemi situé juste devant lui, puis disparaît.",
    advantage: "Capture directement vers l'avant.",
    drawback: "Le pion est sacrifié après la capture.",
    activation: "Choisir un pion et la case occupée juste devant lui.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["La case doit contenir une pièce adverse autre que le roi."],
    incompatibleWith: [],
  },
  {
    id: "risk-overloaded-rook",
    name: "Tour surchargée",
    mode: "chaos_risk",
    rarity: "rare",
    cost: 2,
    effect: "overloaded_rook",
    description: "Une tour effectue deux déplacements sans capture pendant le même tour.",
    advantage: "Permet un repositionnement rapide.",
    drawback: "La tour est immobilisée pendant vos deux prochains tours.",
    activation: "Choisir une tour, puis ses deux destinations libres.",
    uses: 1,
    duration: "Immobilisée deux tours propriétaires",
    restrictions: ["Aucune des deux cases d'arrivée ne peut contenir une pièce."],
    incompatibleWith: [],
  },
  {
    id: "risk-kamikaze-rook",
    name: "Tour kamikaze",
    mode: "chaos_risk",
    rarity: "legendary",
    cost: 3,
    effect: "kamikaze_rook",
    description: "Une tour élimine jusqu'à deux ennemis alignés, puis se sacrifie.",
    advantage: "Peut capturer deux pièces adverses sur une ligne.",
    drawback: "La tour est retirée du plateau après l'attaque.",
    activation: "Choisir une tour et une cible sur sa ligne.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Au moins une cible adverse ; le roi est toujours intouchable."],
    incompatibleWith: [],
  },
  {
    id: "risk-unstable-queen",
    name: "Dame instable",
    mode: "chaos_risk",
    rarity: "legendary",
    cost: 3,
    effect: "unstable_queen",
    description: "La dame se téléporte sur une case libre, puis perd ses déplacements en diagonale.",
    advantage: "Téléportation vers une case libre du plateau.",
    drawback: "La dame ne peut plus se déplacer en diagonale pendant vos trois prochains tours.",
    activation: "Choisir une dame et une case libre.",
    uses: 1,
    duration: "Diagonales interdites trois tours propriétaires",
    restrictions: ["La téléportation ne capture pas et ne peut pas laisser votre roi en échec."],
    incompatibleWith: [],
  },
  {
    id: "bonus-diagonal-pawn",
    name: "Pion en diagonale",
    mode: "chaos_bonus",
    rarity: "common",
    cost: 1,
    effect: "pawn_diagonal_push",
    description: "Un pion avance d'une case en diagonale vers une case vide.",
    advantage: "Permet un déplacement diagonal sans capture.",
    drawback: null,
    activation: "À la place d'un déplacement normal de pion.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Le pion avance vers l'avant ; la promotion reste obligatoire sur la dernière rangée."],
    incompatibleWith: [],
  },
  {
    id: "bonus-knight-step",
    name: "Cavalier agile",
    mode: "chaos_bonus",
    rarity: "rare",
    cost: 2,
    effect: "knight_step",
    description: "Un cavalier peut se déplacer d'une case dans n'importe quelle direction.",
    advantage: "Le déplacement peut capturer une pièce sur la case d'arrivée.",
    drawback: null,
    activation: "À la place d'un déplacement normal de cavalier.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["La case d'arrivée doit être libre ou occupée par une pièce adverse ; le roi reste intouchable."],
    incompatibleWith: [],
  },
  {
    id: "bonus-rook-phase",
    name: "Tour phasique",
    mode: "chaos_bonus",
    rarity: "legendary",
    cost: 3,
    effect: "rook_phase",
    description: "Une tour traverse toutes les pièces alliées présentes sur sa trajectoire.",
    advantage: "Peut franchir plusieurs alliés en un seul déplacement.",
    drawback: null,
    activation: "À la place d'un déplacement normal de tour.",
    uses: 1,
    duration: "Une activation",
    restrictions: ["Aucun ennemi ne peut bloquer la trajectoire ; le roi est toujours intouchable."],
    incompatibleWith: [],
  },
  {
    id: "risk-pawn-retreat",
    name: "Pion à reculons",
    mode: "chaos_risk",
    rarity: "common",
    cost: 1,
    effect: "pawn_retreat",
    description: "Un pion recule d'une case, puis reste immobile pendant votre prochain tour.",
    advantage: "Permet de dégager ou repositionner un pion.",
    drawback: "Le pion est immobilisé pendant votre prochain tour.",
    activation: "À la place d'un déplacement normal de pion.",
    uses: 1,
    duration: "Immobilisé un tour propriétaire",
    restrictions: ["La case directement derrière le pion doit être libre."],
    incompatibleWith: [],
  },
  {
    id: "risk-fragile-knight-step",
    name: "Cavalier déséquilibré",
    mode: "chaos_risk",
    rarity: "rare",
    cost: 2,
    effect: "fragile_knight_step",
    description: "Un cavalier se déplace d'une case dans n'importe quelle direction, puis reste immobile un tour.",
    advantage: "Peut capturer sur sa case d'arrivée.",
    drawback: "Le cavalier est immobilisé pendant votre prochain tour.",
    activation: "À la place d'un déplacement normal de cavalier.",
    uses: 1,
    duration: "Immobilisé un tour propriétaire",
    restrictions: ["Le roi est intouchable ; la destination doit respecter la sécurité de votre roi."],
    incompatibleWith: [],
  },
  {
    id: "risk-queen-tunnel",
    name: "Dame traversante",
    mode: "chaos_risk",
    rarity: "legendary",
    cost: 3,
    effect: "queen_tunnel",
    description: "La dame traverse et capture un ennemi sur sa trajectoire, puis reste immobile un tour.",
    advantage: "Peut capturer l'obstacle et une pièce ennemie sur la case d'arrivée.",
    drawback: "La dame est immobilisée pendant votre prochain tour.",
    activation: "À la place d'un déplacement normal de dame.",
    uses: 1,
    duration: "Immobilisée un tour propriétaire",
    restrictions: ["Un seul ennemi peut bloquer la trajectoire ; le roi adverse est toujours intouchable."],
    incompatibleWith: [],
  },
];

export function getCard(cardId: string): ChaosCard | undefined {
  return CHAOS_CARDS.find((card) => card.id === cardId);
}

export function cardsForMode(mode: ChaosMode): ChaosCard[] {
  return CHAOS_CARDS.filter((card) => card.mode === mode);
}
