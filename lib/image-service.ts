import { defineProxy } from 'comctx';
import { logger } from './logger';
import { planImageRefs, rewriteImageRefs } from './image-path';
import { createZip, type ZipEntry } from './zip';
import { downloadZipFile } from './download-service';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

const IMAGE_RE = /!\[([^\]]*)\]\(([^)]+)\)/g;

const IMAGE_DOWNLOAD_CONCURRENCY = 6;
const IMAGE_DOWNLOAD_TIMEOUT_MS = 60_000;

interface DownloadDelta {
  id: number;
  state?: { current?: string };
  error?: { current?: string };
}

async function mapLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  const queue = [...items];
  const workers = Array.from(
    { length: Math.min(limit, queue.length) },
    async () => {
      while (true) {
        const item = queue.shift();
        if (item === undefined) break;
        await fn(item);
      }
    },
  );
  await Promise.all(workers);
}

// Resolves once the download reaches a terminal state; false when it was
// interrupted or no terminal state arrived within the timeout.
async function downloadImage(url: string, path: string): Promise<boolean> {
  let id: number;
  try {
    id = await browser.downloads.download({
      url,
      filename: path,
      saveAs: false,
      conflictAction: 'uniquify',
    });
  } catch (error) {
    logger.error('Failed to start image download', url, error);
    return false;
  }

  return new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      browser.downloads.onChanged.removeListener(listener);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), IMAGE_DOWNLOAD_TIMEOUT_MS);
    const listener = (delta: DownloadDelta) => {
      if (delta.id !== id || !delta.state?.current) return;
      if (delta.state.current === 'complete') finish(true);
      else if (delta.state.current === 'interrupted') {
        logger.error('Image download interrupted', url, delta.error?.current);
        finish(false);
      }
    };
    browser.downloads.onChanged.addListener(listener);

    // The download may have finished between starting it and registering the
    // listener; check its state so a missed event cannot stall the save.
    browser.downloads.search({ id }).then(
      ([item]) => {
        if (item?.state === 'complete') finish(true);
        else if (item?.state === 'interrupted') finish(false);
      },
      () => {},
    );
  });
}

// Fetches image bytes directly. Unlike browser.downloads, fetch is subject
// to CORS, so images from servers without permissive headers cannot be
// bundled and keep their remote links.
async function fetchImageBytes(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const type = res.headers.get('content-type');
    if (type && !type.startsWith('image/')) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch (error) {
    logger.error('Failed to fetch image for archive', url, error);
    return null;
  }
}

class ImageService {
  async embedImages(markdown: string): Promise<string> {
    const matches = [...markdown.matchAll(IMAGE_RE)];
    if (matches.length === 0) return markdown;

    const entries = await Promise.all(
      matches.map(async (m) => {
        const url = m[2];
        if (url.startsWith('data:')) return null;
        try {
          const res = await fetch(url);
          const blob = await res.blob();
          const dataUrl = await blobToDataUrl(blob);
          return [url, dataUrl] as const;
        } catch (error) {
          logger.error('Failed to embed image', url, error);
          return null;
        }
      }),
    );

    let result = markdown;
    for (const entry of entries) {
      if (entry) result = result.replace(entry[0], entry[1]);
    }
    return result;
  }

  /**
   * Downloads every remote image referenced in `markdown` into the article's
   * bundle folder (`<filename>/images/`) inside the browser's download
   * directory and rewrites the references to the local copies. References
   * that fail to download keep their original form.
   */
  async saveImages(
    markdown: string,
    filename: string,
    pageUrl: string,
  ): Promise<string> {
    const { planned, namesByUrl } = planImageRefs(markdown, pageUrl);
    if (planned.length === 0) return markdown;

    const succeeded = new Set<string>();
    await mapLimit(
      [...namesByUrl],
      IMAGE_DOWNLOAD_CONCURRENCY,
      async ([absUrl, name]) => {
        const ok = await downloadImage(absUrl, `${filename}/images/${name}`);
        if (ok) succeeded.add(absUrl);
        else logger.error('Failed to save image', absUrl);
      },
    );

    return rewriteImageRefs(markdown, planned, succeeded);
  }

  /**
   * Bundles the Markdown and every fetchable image into a single ZIP archive
   * (`<filename>/<filename>.md` + `<filename>/images/…`) and saves it as
   * `<filename>.zip`. Images the server refuses to share via CORS keep their
   * remote links inside the archived Markdown.
   */
  async saveImagesAsZip(
    markdown: string,
    filename: string,
    pageUrl: string,
  ): Promise<void> {
    const { planned, namesByUrl } = planImageRefs(markdown, pageUrl);

    const fetched = new Map<string, Uint8Array>();
    await mapLimit(
      [...namesByUrl],
      IMAGE_DOWNLOAD_CONCURRENCY,
      async ([absUrl]) => {
        const bytes = await fetchImageBytes(absUrl);
        if (bytes) fetched.set(absUrl, bytes);
      },
    );

    const rewritten = rewriteImageRefs(
      markdown,
      planned,
      new Set(fetched.keys()),
    );
    const entries: ZipEntry[] = [
      {
        path: `${filename}/${filename}.md`,
        data: new TextEncoder().encode(rewritten),
      },
    ];
    for (const [absUrl, name] of namesByUrl) {
      const bytes = fetched.get(absUrl);
      if (bytes) {
        entries.push({ path: `${filename}/images/${name}`, data: bytes });
      }
    }

    await downloadZipFile(createZip(entries), filename);
  }
}

export const [provideImageService, injectImageService] = defineProxy(
  () => new ImageService(),
  { namespace: '__save-html-as-markdown-image__' },
);
