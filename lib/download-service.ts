import { defineProxy } from 'comctx';

// FileReader is unavailable in MV3 service workers, so encode in chunks.
async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Saves `zip` as `<filename>.zip`. A single archive can use the save-as
 * dialog — unlike the multi-file bundle flow, which is confined to the
 * download directory by the downloads API.
 */
export async function downloadZipFile(
  zip: Blob,
  filename: string,
): Promise<void> {
  // Firefox MV2 background page has DOM access but blocks data: URLs.
  // Chrome MV3 service worker lacks URL.createObjectURL but allows data: URLs.
  const url =
    typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(zip)
      : `data:application/zip;base64,${await blobToBase64(zip)}`;

  await browser.downloads.download({
    url,
    filename: `${filename}.zip`,
    saveAs: true,
  });
}

class DownloadService {
  private async download(
    markdown: string,
    path: string,
    saveAs: boolean,
  ): Promise<void> {
    // Firefox MV2 background page has DOM access but blocks data: URLs.
    // Chrome MV3 service worker lacks URL.createObjectURL but allows data: URLs.
    const url =
      typeof URL.createObjectURL === 'function'
        ? URL.createObjectURL(
            new Blob([markdown], { type: 'text/markdown;charset=utf-8' }),
          )
        : `data:text/markdown;charset=utf-8,${encodeURIComponent(markdown)}`;

    await browser.downloads.download({ url, filename: path, saveAs });
  }

  async downloadMarkdown(markdown: string, filename: string): Promise<void> {
    await this.download(markdown, `${filename}.md`, true);
  }

  /**
   * Bundle mode ("Save images to output directory"): saves the Markdown into
   * the browser's download directory as `<filename>/<filename>.md`, next to
   * the `<filename>/images/` folder that ImageService fills with images.
   */
  async downloadMarkdownBundle(
    markdown: string,
    filename: string,
  ): Promise<void> {
    await this.download(markdown, `${filename}/${filename}.md`, false);
  }
}

export const [provideDownloadService, injectDownloadService] = defineProxy(
  () => new DownloadService(),
  { namespace: '__save-html-as-markdown-download__' },
);
