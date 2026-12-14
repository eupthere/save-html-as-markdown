import { useState, useEffect, useRef } from "react";
import { injectPageService } from "@/lib/page-service";
import { injectDownloadService } from "@/lib/download-service";
import { injectImageService } from "@/lib/image-service";
import { TabAdapter, RuntimeAdapter } from "@/lib/adapters";
import type { PageMetadata } from "@/lib/page-service";
import { RadioGroup } from "@/components/RadioGroup";
import { Checkbox } from "@/components/Checkbox";
import { sanitizeFilename, filenameError } from "@/lib/filename";
import { logger } from "@/lib/logger";

type Status = "loading" | "ready" | "saving" | "saved" | "error";

type ImageMode = "links" | "embed" | "save";

const IMAGE_MODE_OPTIONS: { value: ImageMode; label: string }[] = [
  { value: "links", label: "Keep original image links" },
  { value: "embed", label: "Embed images as data URLs" },
  { value: "save", label: "Save images to output directory" },
];

function App() {
  const [metadata, setMetadata] = useState<PageMetadata | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>("");
  const [imageMode, setImageMode] = useState<ImageMode>("links");
  const [bundleName, setBundleName] = useState("");
  const [zipOutput, setZipOutput] = useState(true);
  const pageServiceRef = useRef<ReturnType<typeof injectPageService> | null>(
    null,
  );

  useEffect(() => {
    async function init() {
      try {
        const [tab] = await browser.tabs.query({
          active: true,
          currentWindow: true,
        });
        if (!tab?.id) {
          setError("No active tab found");
          setStatus("error");
          return;
        }

        const pageService = injectPageService(new TabAdapter(tab.id));
        pageServiceRef.current = pageService;

        const meta = await pageService.getMetadata();
        setMetadata(meta);
        setBundleName(sanitizeFilename(meta.title));
        setStatus("ready");
      } catch (error) {
        logger.error('Failed to load page metadata', error);
        setError("Content script not loaded. Try refreshing the page.");
        setStatus("error");
      }
    }

    init();
  }, []);

  async function handleSave() {
    setStatus("saving");
    try {
      if (!pageServiceRef.current) throw new Error("Page service not ready");

      let { markdown, filename } = await pageServiceRef.current.extractPage();

      const downloadService = injectDownloadService(new RuntimeAdapter());

      if (imageMode === "save") {
        const name = bundleName.trim();
        const imageService = injectImageService(new RuntimeAdapter());
        if (zipOutput) {
          await imageService.saveImagesAsZip(
            markdown,
            name,
            metadata?.url ?? "",
          );
        } else {
          markdown = await imageService.saveImages(
            markdown,
            name,
            metadata?.url ?? "",
          );
          await downloadService.downloadMarkdownBundle(markdown, name);
        }
      } else {
        if (imageMode === "embed") {
          const imageService = injectImageService(new RuntimeAdapter());
          markdown = await imageService.embedImages(markdown);
        }
        await downloadService.downloadMarkdown(markdown, filename);
      }
      setStatus("saved");
    } catch (error) {
      logger.error('Failed to save markdown', error);
      setError("Failed to save. Try refreshing the page.");
      setStatus("error");
    }
  }

  const nameError = imageMode === "save" ? filenameError(bundleName) : null;

  return (
    <div className="w-80 p-4 font-sans">
      <h1 className="text-base font-semibold text-gray-900 mb-3">
        Save as Markdown
      </h1>

      {status === "loading" && (
        <p className="text-sm text-gray-500">Loading page info...</p>
      )}

      {status === "error" && (
        <div className="text-sm text-red-600 bg-red-50 rounded-md p-3">
          {error}
        </div>
      )}

      {metadata && status !== "error" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <p className="text-sm font-medium text-gray-900 leading-snug line-clamp-2">
              {metadata.title || "Untitled"}
            </p>
            {metadata.author && (
              <p className="text-xs text-gray-500">{metadata.author}</p>
            )}
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span>{metadata.domain}</span>
              {metadata.wordCount > 0 && (
                <>
                  <span>&middot;</span>
                  <span>{metadata.wordCount.toLocaleString()} words</span>
                </>
              )}
            </div>
          </div>

          <RadioGroup
            name="image-mode"
            options={IMAGE_MODE_OPTIONS}
            value={imageMode}
            onChange={setImageMode}
          />

          {imageMode === "save" && (
            <div className="space-y-2">
              <div>
                <label
                  htmlFor="bundle-name"
                  className="block text-xs text-gray-600 mb-1"
                >
                  Folder name
                </label>
                <input
                  id="bundle-name"
                  type="text"
                  value={bundleName}
                  onChange={(e) => setBundleName(e.target.value)}
                  aria-invalid={nameError !== null}
                  aria-describedby="bundle-name-error"
                  className="w-full px-2.5 py-1.5 text-xs text-gray-900 bg-white border border-gray-300 rounded transition-colors focus:outline-none focus:border-highlight"
                />
                {nameError && (
                  <p
                    id="bundle-name-error"
                    className="mt-1 text-xs text-red-600"
                  >
                    {nameError}
                  </p>
                )}
              </div>
              <Checkbox
                label="Zip output into a single file"
                checked={zipOutput}
                onChange={setZipOutput}
              />
            </div>
          )}

          <button
            onClick={handleSave}
            disabled={
              status === "saving" || status === "saved" || nameError !== null
            }
            className={`w-full px-3 py-2 text-sm font-medium transition-colors ${
              status === "saved"
                ? "bg-white text-eigengrau inset-ring-2 inset-ring-eigengrau cursor-default"
                : status === "saving"
                  ? "bg-white text-eigengrau inset-ring-2 inset-ring-eigengrau cursor-wait"
                  : // : "bg-eigengrau text-white hover:bg-white hover:text-eigengrau hover:inset-ring-2 inset-ring-eigengrau cursor-pointer"
                    "bg-eigengrau text-white hover:text-highlight cursor-pointer"
            }`}
          >
            {status === "saving"
              ? "Saving..."
              : status === "saved"
                ? "Saved!"
                : "Save as Markdown"}
          </button>
        </div>
      )}
    </div>
  );
}

export default App;
