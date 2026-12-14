// Pure helpers for the "save images to output directory" flow: parsing image
// references out of Markdown, resolving them against the page URL, and
// deriving safe local file names. No browser APIs, so the logic can be
// exercised in isolation.

const IMAGE_RE = /!\[([^\]]*)\]\(\s*([^)\s]+|<[^>]*>)(?:\s+"([^"]*)")?\s*\)/g;

const UNSAFE_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f%#()\s]/g;
const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|svg|avif|bmp|ico|tiff?)$/i;
const MAX_NAME_LENGTH = 100;

export interface ImageRef {
  /** The full match text, e.g. `![alt](url "title")`. */
  full: string;
  alt: string;
  /** The URL exactly as written in the Markdown (may be relative). */
  url: string;
  /** Optional `"title"` part of the reference, without quotes. */
  title?: string;
}

export function parseImageRefs(markdown: string): ImageRef[] {
  const refs: ImageRef[] = [];
  for (const match of markdown.matchAll(IMAGE_RE)) {
    let url = match[2];
    if (url.startsWith('<') && url.endsWith('>')) {
      url = url.slice(1, -1);
    }
    refs.push({
      full: match[0],
      alt: match[1],
      url,
      title: match[3],
    });
  }
  return refs;
}

export function resolveImageUrl(raw: string, pageUrl: string): URL | null {
  try {
    const url = new URL(raw, pageUrl || undefined);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export function localImageName(url: URL, taken: Set<string>): string {
  const segment = url.pathname.split('/').filter(Boolean).pop() ?? 'image';
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    // Keep the raw segment if percent-decoding fails.
  }

  name = name.replace(UNSAFE_FILENAME_CHARS, '-');
  name = name.replace(/-{2,}/g, '-');

  const ext = IMAGE_EXTENSIONS.exec(name)?.[0] ?? '';
  const base = name
    .slice(0, name.length - ext.length)
    .replace(/^[-.\s]+|[-.\s]+$/g, '')
    .slice(0, MAX_NAME_LENGTH);
  const trimmedBase = base || 'image';

  let candidate = trimmedBase + ext;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${trimmedBase}-${suffix}${ext}`;
    suffix += 1;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

export interface PlannedImage {
  ref: ImageRef;
  absUrl: string;
  name: string;
}

// Resolve image references and assign deterministic local names. Identical
// URLs share a name; data:, blob:, and unresolvable references are skipped
// and keep their original form in the Markdown.
export function planImageRefs(
  markdown: string,
  pageUrl: string,
): { planned: PlannedImage[]; namesByUrl: Map<string, string> } {
  const namesByUrl = new Map<string, string>();
  const planned: PlannedImage[] = [];
  const taken = new Set<string>();

  for (const ref of parseImageRefs(markdown)) {
    const url = resolveImageUrl(ref.url, pageUrl);
    if (!url) continue;
    const absUrl = url.href;
    let name = namesByUrl.get(absUrl);
    if (!name) {
      name = localImageName(url, taken);
      namesByUrl.set(absUrl, name);
    }
    planned.push({ ref, absUrl, name });
  }
  return { planned, namesByUrl };
}

// Rewrite references whose images were kept locally to their relative
// `images/<name>` paths; everything else is left untouched.
export function rewriteImageRefs(
  markdown: string,
  planned: PlannedImage[],
  kept: ReadonlySet<string>,
): string {
  let result = markdown;
  for (const { ref, absUrl, name } of planned) {
    if (!kept.has(absUrl)) continue;
    const title = ref.title ? ` "${ref.title}"` : '';
    result = result.replaceAll(
      ref.full,
      () => `![${ref.alt}](images/${encodeURI(name)}${title})`,
    );
  }
  return result;
}