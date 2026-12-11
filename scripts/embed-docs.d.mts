// Types for claude-guide.mjs, imported by vite.config.ts and the unit tests.
export declare const GUIDE_ID: 'claude-guide';
export declare const GUIDE_SOURCE: string;
export declare function guideBlock(markdown: string): string;
export declare function injectGuide(html: string, markdown: string): string;
export declare function guideBlocks(
  html: string,
): { type: string; text: string; afterTitle: boolean }[];
