import { motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { addFiles } from '../core/run';

/** Drop zone + click to browse + paste from clipboard, multi-file from the start (handoff §9). */
export function DropZone() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(false);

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
      onDragOver={(event) => {
        event.preventDefault();
        setActive(true);
      }}
      onDragLeave={() => setActive(false)}
      onDrop={(event) => {
        event.preventDefault();
        setActive(false);
        accept(event.dataTransfer.files);
      }}
      animate={{
        scale: active ? 1.01 : 1,
        borderColor: active ? 'rgb(56 189 248)' : 'rgb(51 65 85)',
        backgroundColor: active ? 'rgba(14 165 233 / 0.08)' : 'rgba(15 23 42 / 0.4)',
      }}
      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
      className="cursor-pointer rounded-2xl border-2 border-dashed px-6 py-14 text-center outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
    >
      <p className="text-base font-medium">Drop files here</p>
      <p className="mt-1 text-sm text-slate-400">
        or click to browse, or paste from your clipboard
      </p>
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
