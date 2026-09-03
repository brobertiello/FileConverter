import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addFiles } from '../core/run';

/** Drop zone + click to browse + paste from clipboard, multi-file from the start (handoff §9). */
export function DropZone() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);
  const depth = useRef(0);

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

  return (
    <motion.div
      role="button"
      tabIndex={0}
      data-testid="drop-zone"
      onClick={openPicker}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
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
        borderColor: active ? 'rgb(56 189 248)' : 'rgb(51 65 85)',
        backgroundColor: active ? 'rgba(14 165 233 / 0.10)' : 'rgba(15 23 42 / 0.45)',
      }}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className="group flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-6 py-12 text-center outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 sm:py-14"
    >
      <span
        className="flex size-12 items-center justify-center rounded-full bg-slate-800/80 text-sky-300 transition group-hover:bg-slate-800"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-6"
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
      </span>
      <span className="flex flex-col gap-1">
        <span className="text-base font-medium">Drop files here</span>
        <span className="text-sm text-slate-400">
          or click to browse, or paste from your clipboard
        </span>
        <span className="mt-1 text-xs text-slate-500" data-testid="drop-zone-privacy">
          Your files never leave this device. Nothing is uploaded, to us or to anyone else.
        </span>
      </span>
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
