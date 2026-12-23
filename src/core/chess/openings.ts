import { epd } from './epd';

export interface OpeningLine {
  eco: string;
  name: string;
  moves: string[];
  epd: string;
}

export interface OpeningNode {
  children: Map<string, OpeningNode>;
  line?: OpeningLine;
  /** Named lines at or below this node: a rough popularity signal. */
  count: number;
}

export class OpeningBook {
  readonly root: OpeningNode = { children: new Map(), count: 0 };
  private byEpd = new Map<string, OpeningLine>();
  readonly lines: OpeningLine[];

  constructor(rows: string[][]) {
    this.lines = rows.map(([eco, name, moves, e]) => ({
      eco: eco!,
      name: name!,
      moves: moves!.split(' '),
      epd: e!,
    }));
    for (const line of this.lines) {
      let node = this.root;
      node.count++;
      for (const san of line.moves) {
        let next = node.children.get(san);
        if (!next) node.children.set(san, (next = { children: new Map(), count: 0 }));
        next.count++;
        node = next;
      }
      node.line ??= line;
      if (!this.byEpd.has(line.epd)) this.byEpd.set(line.epd, line);
    }
  }

  node(moves: string[]): OpeningNode | null {
    let n: OpeningNode = this.root;
    for (const m of moves) {
      const next = n.children.get(m);
      if (!next) return null;
      n = next;
    }
    return n;
  }

  at(fen: string): OpeningLine | undefined {
    return this.byEpd.get(epd(fen));
  }

  /** Deepest named position reached (transpositions included) and the last ply still in book. */
  identify(moves: { san: string; fenAfter: string }[]): { line?: OpeningLine; ply: number; bookPly: number } {
    let line: OpeningLine | undefined;
    let ply = 0;
    let bookPly = 0;
    let node: OpeningNode | undefined = this.root;
    for (let i = 0; i < Math.min(moves.length, 40); i++) {
      node = node?.children.get(moves[i]!.san);
      const hit = this.at(moves[i]!.fenAfter);
      if (hit) {
        line = hit;
        ply = i + 1;
      }
      if (node || hit) bookPly = i + 1;
      else if (i - bookPly > 4) break;
    }
    return { line, ply, bookPly };
  }
}

let loading: Promise<OpeningBook> | null = null;
/** The dataset is large, so it is only fetched when something needs it. */
export const loadOpenings = (): Promise<OpeningBook> =>
  (loading ??= import('@/data/openings.json').then((m) => new OpeningBook(m.default as string[][])));
