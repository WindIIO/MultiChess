export type BackRank = [string, string, string, string, string, string, string, string];

export const CLASSIC_BACK_RANK: BackRank = ["r", "n", "b", "q", "k", "b", "n", "r"];
export const PIECE_COUNTS: Record<string, number> = { r: 2, n: 2, b: 2, q: 1, k: 1 };

export function isValidBackRank(rank: readonly string[]): rank is BackRank {
  if (rank.length !== 8) return false;
  for (const [piece, count] of Object.entries(PIECE_COUNTS)) {
    if (rank.filter((square) => square === piece).length !== count) return false;
  }
  const bishops = rank.flatMap((piece, index) => piece === "b" ? [index] : []);
  const rooks = rank.flatMap((piece, index) => piece === "r" ? [index] : []);
  const king = rank.indexOf("k");
  return bishops[0] % 2 !== bishops[1] % 2 && rooks[0] < king && king < rooks[1];
}

export function randomBackRank(random = Math.random): BackRank {
  const rank = Array<string>(8).fill("");
  const pick = <T>(values: T[]): T => values.splice(Math.floor(random() * values.length), 1)[0];
  rank[pick([1, 3, 5, 7])] = "b";
  rank[pick([0, 2, 4, 6])] = "b";
  const remaining = rank.flatMap((piece, index) => piece ? [] : [index]);
  rank[pick(remaining)] = "q";
  const knightSquares = rank.flatMap((piece, index) => piece ? [] : [index]);
  rank[pick(knightSquares)] = "n";
  const lastKnightSquares = rank.flatMap((piece, index) => piece ? [] : [index]);
  rank[pick(lastKnightSquares)] = "n";
  const finalSquares = rank.flatMap((piece, index) => piece ? [] : [index]);
  rank[finalSquares[0]] = "r";
  rank[finalSquares[1]] = "k";
  rank[finalSquares[2]] = "r";
  return rank as BackRank;
}

export function fenForBackRanks(white: readonly string[], black: readonly string[]): string {
  const whiteRank = white.map((piece) => piece.toUpperCase()).join("");
  const blackRank = black.join("");
  return `${blackRank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteRank} w KQkq - 0 1`;
}
