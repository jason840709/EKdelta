// The editor uses half-open offsets in the original UTF-16 string, not bytes.
export interface Span {
  start: number;
  end: number;
}
export interface Limits {
  maxSourceUnits: number;
  maxWork: number | null;
  maxNesting: number;
  maxTokens: number;
}
export interface Options {
  limits?: Partial<Limits>;
  entityMap?: Record<string, string>;
}
export interface CodePolicy {
  literalBody?: boolean;
  lineEndings?: 'native' | 'space';
}
export interface Policy {
  math?: { legacy?: boolean; dollar?: boolean; display?: boolean };
  code?: CodePolicy;
  protectedRanges?: (Span & { kind?: string; barrier?: boolean })[];
  links?: boolean;
  spaceDestination?: boolean;
  imageSpaceDestination?: boolean;
}
export interface CodeSpan extends Span {
  markerLength: number;
  bodyStart: number;
  bodyEnd: number;
  contentStart: number;
  contentEnd: number;
  text: string;
  literalBody: boolean;
  lineEndings: 'native' | 'space' | 'literal';
  toRaw(offset: number): number;
  toVisible(offset: number): number;
}
export type Title = Span & { content: Span; delimiter: string };
export type Destination = Span & { outer: Span; form: 'angle' | 'bare' };
export type Tag = Span & { name: string; closing: boolean; selfClosing: boolean };
export type Lexeme = Span &
  (
    | { kind: 'opaque'; sourceKind: string; barrier: boolean }
    | { kind: 'code'; content: Span; codeInfo: CodeSpan }
    | { kind: 'math'; content: Span; form: 'legacy-display' | 'legacy-inline' | 'dollar-display' | 'dollar' }
    | { kind: 'comment' }
    | ({ kind: 'html-tag' } & Tag)
    | ({ kind: 'html-literal'; content: Span; closed: true } & Tag)
    | { kind: 'autolink'; content: Span }
    | { kind: 'escape' | 'entity'; value: string }
    | {
        kind: 'image' | 'link';
        args: Span;
        label: Span & { value: string };
        destination: Destination & { value: string };
        title: (Title & { value: string }) | null;
      }
  );
export type Token = Lexeme & {
  index: number;
  parentIndex: number | null;
  depth: number;
  children: Token[];
};
export interface Diagnostic {
  code: string;
  at: number;
  limit: number;
}
export type Result = {
  version: string;
  offsetEncoding: 'utf16';
  sourceLength: number;
  tokens: Token[];
  rootTokens: Token[];
  stats: { work: number; workLimit: number; sourceUnits: number };
} & (
  | { status: 'ok'; diagnostics: []; fallback: null }
  | { status: 'fallback'; diagnostics: [Diagnostic]; fallback: Span & { mode: 'literal' } }
);
export interface Fields {
  label?: string;
  destination?: string;
  title?: string | null;
}
export type Encoded = { ok: true; text: string } | { ok: false; error: string };
export type Decoded = { ok: true; value: string } | { ok: false; error: string };
