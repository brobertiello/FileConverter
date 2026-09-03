import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatForMime } from '../core/formats';
import { addFiles } from '../core/run';
import { useJobs } from '../store/jobs';
import { AutoHeight } from './AutoHeight';
import { PropertyGlyph } from './icons';
import { useIsPhone } from './useMediaQuery';

/** Media types the clipboard can hand over as a file. */
const isMedia = (type: string) =>
  type.startsWith('image/') || type.startsWith('video/') || type.startsWith('audio/');

/**
 * Reads media from the clipboard through the asynchronous Clipboard API, which needs a click.
 * Pasting with the keyboard is handled by the page-wide paste listener instead.
 */
async function readClipboardFiles(): Promise<File[] | null> {
  if (typeof navigator.clipboard?.read !== 'function') return null;
  const items = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of items) {
    const type = item.types.find(isMedia);
    if (!type) continue;
    const blob = await item.getType(type);
    const ext = formatForMime(blob.type as `${string}/${string}`)?.extensions[0] ?? 'bin';
    files.push(new File([blob], `pasted-${Date.now()}.${ext}`, { type: blob.type }));
  }
  return files;
}

const fade = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.15 },
};

function UploadGlyph({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 16V4m0 0-4 4m4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"
      />
    </svg>
  );
}

/**
 * Drop zone + click to browse + paste from clipboard, multi-file from the start (handoff §9).
 * Once files are on the page it shrinks (`compact`): one line on wide screens, and on phones a
 * pair of buttons, two thirds for choosing files and one third for pasting.
 */
export function DropZone({ compact = false }: { compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  const addNotice = useJobs((state) => state.addNotice);
  const phone = useIsPhone();
  const buttons = compact && phone;

  const accept = useCallback((list: FileList | File[] | null | undefined) => {
    const files = list ? Array.from(list) : [];
    if (files.length > 0) void addFiles(files);
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = event.clipboardData?.files;
      if (files && files.length > 0) {
        event.preventDefault();
        accept(files);
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [accept]);

  const openPicker = () => inputRef.current?.click();

  const pasteFromClipboard = async () => {
    try {
      const files = await readClipboardFiles();
      if (files === null) {
        addNotice(
          'This browser cannot read the clipboard from a button. Press Ctrl+V (or ⌘V) on the page instead.'
        );
        return;
      }
      if (files.length === 0) {
        addNotice('Nothing to paste: copy an image, audio or video first, then try again.');
        return;
      }
      accept(files);
    } catch {
      addNotice(
        'The browser did not allow reading the clipboard. Press Ctrl+V (or ⌘V) on the page instead.'
      );
    }
  };

  const pasteButton = (className: string, label?: string) => (
    <button
      type="button"
      className={className}
      aria-label="Paste from your clipboard"
      title="Paste from your clipboard"
      data-testid="paste-button"
      onClick={(event) => {
        event.stopPropagation();
        void pasteFromClipboard();
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <PropertyGlyph icon="clipboard" className="size-4" />
      {label}
    </button>
  );

  const idle = buttons ? 'rgba(0 0 0 / 0)' : 'rgba(15 23 42 / 0.45)';
  const idleBorder = buttons ? 'rgba(0 0 0 / 0)' : 'rgb(51 65 85)';

  return (
    <motion.div
      role={buttons ? undefined : 'button'}
      tabIndex={buttons ? -1 : 0}
      data-testid="drop-zone"
      data-compact={compact ? 'true' : 'false'}
      onClick={buttons ? undefined : openPicker}
      onKeyDown={(event) => {
        if (!buttons && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          openPicker();
        }
      }}
      onDragEnter={(event) => {
        event.preventDefault();
        depth.current += 1;
        setActive(true);
      }}
      onDragOver={(event) => {
        event.preventDefault();
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setActive(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        depth.current = 0;
        setActive(false);
        accept(event.dataTransfer.files);
      }}
      animate={{
        scale: active ? 1.01 : 1,
        borderColor: active ? 'rgb(56 189 248)' : idleBorder,
        backgroundColor: active ? 'rgba(14 165 233 / 0.10)' : idle,
      }}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className={`group relative rounded-2xl border-2 border-dashed text-center outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${buttons ? '' : 'cursor-pointer'}`}
    >
      <AutoHeight>
        <AnimatePresence mode="wait" initial={false}>
          {compact ? (
            <motion.div key="compact" {...fade}>
              {buttons ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn-outline flex-[2] justify-center"
                    data-testid="choose-files"
                    onClick={openPicker}
                  >
                    <UploadGlyph className="size-4 text-sky-300" />
                    Choose files
                  </button>
                  {pasteButton('btn-outline flex-1 justify-center', 'Paste')}
                </div>
              ) : (
                <div className="flex items-center justify-center gap-3 px-5 py-3 text-sm text-slate-300">
                  <span
                    className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-800/80 text-sky-300"
                    aria-hidden="true"
                  >
                    <UploadGlyph className="size-4" />
                  </span>
                  <span>
                    <span className="font-medium text-white">Drop files here</span>, click to
                    browse, or paste from your{' '}
                    <span className="whitespace-nowrap">
                      clipboard{' '}
                      {pasteButton(
                        'btn-icon -mt-0.5 inline-flex size-7 align-middle text-slate-400 hover:text-sky-300'
                      )}
                    </span>
                  </span>
                </div>
              )}
            </motion.div>
          ) : (
            <motion.div
              key="full"
              {...fade}
              className="relative flex flex-col items-center gap-3 px-5 pt-9 pb-14 sm:px-6 sm:pt-14 sm:pb-16"
            >
              <span
                className="flex size-12 items-center justify-center rounded-full bg-slate-800/80 text-sky-300 transition group-hover:bg-slate-800"
                aria-hidden="true"
              >
                <UploadGlyph className="size-6" />
              </span>
              <span className="flex flex-col gap-1">
                {/* Phones have no drag: the copy says tap, and skips "click to browse". */}
                <span className="text-base font-medium">
                  <span className="sm:hidden">Tap to choose files</span>
                  <span className="hidden sm:inline">Drop files here</span>
                </span>
                <span className="text-sm text-slate-400">
                  <span className="hidden sm:inline">or click to browse, </span>or paste from your{' '}
                  <span className="whitespace-nowrap">
                    clipboard{' '}
                    {pasteButton(
                      'btn-icon -mt-0.5 inline-flex size-7 align-middle text-slate-400 hover:text-sky-300'
                    )}
                  </span>
                </span>
              </span>
              <span
                className="absolute inset-x-4 bottom-3 text-xs text-slate-500"
                data-testid="drop-zone-privacy"
              >
                Your files never leave this device.
                <br className="sm:hidden" /> Nothing is uploaded, to us or to anyone else.
              </span>
            </motion.div>
          )}
        </AnimatePresence>
      </AutoHeight>
      <input
        ref={inputRef}
        data-testid="file-input"
        type="file"
        multiple
        className="hidden"
        onChange={(event) => {
          accept(event.target.files);
          event.target.value = '';
        }}
      />
    </motion.div>
  );
}
