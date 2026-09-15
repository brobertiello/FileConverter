import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatForMime } from '../core/formats';
import { addFiles } from '../core/run';
import { useJobs } from '../store/jobs';
import { PropertyGlyph } from './icons';
import { useSelectJob } from './useHelp';
import { useIsWide } from './useMediaQuery';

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

function UploadGlyph({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 16V5m0 0-4 4m4-4 4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
}

/**
 * Where files come in: drop, click to browse, or paste from the clipboard, multi-file from the
 * start (handoff §9). Two shapes: `hero` fills the empty queue with the promise and two
 * buttons; `strip` is the one-line "Drop more files" row above the list.
 */
export function DropZone({ mode }: { mode: 'hero' | 'strip' }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const depth = useRef(0);
  const addNotice = useJobs((state) => state.addNotice);
  const wide = useIsWide();
  const selectJob = useSelectJob();

  const accept = useCallback(
    (list: FileList | File[] | null | undefined) => {
      const files = list ? Array.from(list) : [];
      if (files.length === 0) return;
      void addFiles(files).then((ids) => {
        // With room for the inspector, the first new file opens in it straight away so its
        // options are one glance away. On phones a sheet would get in the way of the list.
        if (wide && useJobs.getState().selectedId === null && ids[0]) selectJob(ids[0]);
      });
    },
    [wide, selectJob]
  );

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

  const dragProps = {
    onDragEnter: (event: React.DragEvent) => {
      event.preventDefault();
      depth.current += 1;
      setActive(true);
    },
    onDragOver: (event: React.DragEvent) => {
      event.preventDefault();
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setActive(false);
    },
    onDrop: (event: React.DragEvent) => {
      event.preventDefault();
      depth.current = 0;
      setActive(false);
      accept(event.dataTransfer.files);
    },
  };

  const input = (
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
  );

  const stop = (event: React.SyntheticEvent) => event.stopPropagation();

  if (mode === 'strip') {
    return (
      <motion.div
        role="button"
        tabIndex={0}
        data-testid="drop-zone"
        data-mode="strip"
        onClick={openPicker}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openPicker();
          }
        }}
        {...dragProps}
        animate={{
          borderColor: active ? 'rgb(56 189 248)' : 'rgb(31 41 55)',
          backgroundColor: active ? 'rgba(14 165 233 / 0.10)' : 'rgba(0 0 0 / 0)',
        }}
        transition={{ duration: 0.15 }}
        className="flex cursor-pointer items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-dashed px-3 py-2 text-xs text-slate-400 outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
      >
        <UploadGlyph className="size-3.5 shrink-0 text-sky-300" />
        <span className="hidden sm:inline">
          <span className="font-semibold text-slate-100">Drop more files</span>, click to browse, or
          paste
        </span>
        <span className="font-semibold text-slate-100 sm:hidden">Add more files</span>
        <button
          type="button"
          className="btn-icon size-6 text-slate-400 hover:text-sky-300"
          aria-label="Paste from your clipboard"
          title="Paste from your clipboard"
          data-testid="paste-button"
          onClick={(event) => {
            stop(event);
            void pasteFromClipboard();
          }}
          onKeyDown={stop}
        >
          <PropertyGlyph icon="clipboard" className="size-3.5" />
        </button>
        {input}
      </motion.div>
    );
  }

  return (
    <motion.div
      role="button"
      tabIndex={0}
      data-testid="drop-zone"
      data-mode="hero"
      onClick={openPicker}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openPicker();
        }
      }}
      {...dragProps}
      animate={{
        borderColor: active ? 'rgb(56 189 248)' : 'rgb(31 41 55)',
        backgroundColor: active ? 'rgba(14 165 233 / 0.10)' : 'rgb(11 18 32)',
      }}
      transition={{ duration: 0.15 }}
      className="group relative flex min-h-[24rem] flex-1 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed px-5 py-10 text-center outline-none focus-visible:ring-2 focus-visible:ring-sky-400 sm:px-10"
    >
      <span
        className="flex size-14 items-center justify-center rounded-full bg-tint text-sky-300 transition group-hover:bg-sky-400/15"
        aria-hidden="true"
      >
        <UploadGlyph className="size-6" />
      </span>
      <h1 className="mt-1.5 text-[1.375rem] font-semibold tracking-tight text-balance text-white sm:text-[1.625rem]">
        Convert files <strong className="font-extrabold">without uploading</strong> them.
      </h1>
      <p className="max-w-md text-sm text-pretty text-slate-400">
        <span className="hidden sm:inline">
          Images, audio and video, converted by your own browser. Drop files here, click to browse,
          or paste from your clipboard.
        </span>
        <span className="sm:hidden">Images, audio and video, converted by your own phone.</span>
      </p>
      <div className="mt-2 flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
        <button
          type="button"
          className="btn-primary py-3 text-[15px] sm:py-2 sm:text-sm"
          data-testid="choose-files"
          onClick={(event) => {
            stop(event);
            openPicker();
          }}
          onKeyDown={stop}
        >
          <span className="sm:hidden">Tap to choose files</span>
          <span className="hidden sm:inline">Choose files</span>
        </button>
        <button
          type="button"
          className="btn-outline py-3 text-[15px] sm:py-2 sm:text-sm"
          aria-label="Paste from your clipboard"
          title="Paste from your clipboard"
          data-testid="paste-button"
          onClick={(event) => {
            stop(event);
            void pasteFromClipboard();
          }}
          onKeyDown={stop}
        >
          <PropertyGlyph icon="clipboard" className="size-4" />
          <span className="sm:hidden">Paste from your clipboard</span>
          <span className="hidden sm:inline">Paste</span>
        </button>
      </div>
      <p className="mt-4 text-xs text-slate-500" data-testid="drop-zone-privacy">
        <span className="hidden sm:inline">Your files never leave this device. </span>
        Nothing is uploaded, to us or to anyone else.
      </p>
      {input}
    </motion.div>
  );
}
