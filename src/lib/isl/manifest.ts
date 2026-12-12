import manifest from "../../../public/isl/isl-manifest.json";

const tokens: Record<string, { file: string; seconds: number }> = manifest.tokens;

export const CLIP_SOURCE = manifest.source;

export function clipUrl(token: string): string | undefined {
  const entry = tokens[token];
  return entry ? `/isl/${entry.file}` : undefined;
}
