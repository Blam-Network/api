import { resolve, sep } from 'path';

/**
 * The path `segments` name under `root`, or null if they lead outside it.
 * Segments come from request URLs, where a ".." or an encoded slash would otherwise climb out.
 */
export function resolveWithin(root: string, segments: readonly string[]): string | null {
    const base = resolve(root);
    const target = resolve(base, ...segments);
    return target.startsWith(base + sep) ? target : null;
}
