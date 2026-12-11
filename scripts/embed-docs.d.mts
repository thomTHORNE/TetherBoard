// Types for embed-docs.mjs, imported by vite.config.ts and the unit tests.
export interface EmbeddedDoc {
  id: string;
  source: string;
}
export declare const EMBEDDED_DOCS: readonly EmbeddedDoc[];
export declare function docBlock(doc: EmbeddedDoc, markdown: string, commit: string): string;
export declare function injectDocs(html: string, texts: string[], commit: string): string;
export declare function embeddedBlocks(
  html: string,
): { id: string; type: string; commit: string; text: string }[];
export declare function buildCommit(
  env: Record<string, string | undefined>,
  git: () => string,
): string;
export declare function checkEmbedded(html: string, sources: string[]): string[];
