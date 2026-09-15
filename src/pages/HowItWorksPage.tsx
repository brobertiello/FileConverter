import { AnimatePresence, motion } from 'motion/react';
import { useId, useState, type ReactNode } from 'react';
import { ConvertersTable } from '../components/ConvertersTable';
import { countFormats } from '../components/formatChips';
import { PropertyGlyph, type GlyphName } from '../components/icons';
import { registry } from '../core/run';
import { useJobs } from '../store/jobs';

/** Key phrase inside a line. */
function Key({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-slate-100">{children}</strong>;
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-slate-400">{children}</span>;
}

function Rule() {
  return <hr className="border-line" />;
}

const PILLARS: Array<{ icon: GlyphName; title: string; text: ReactNode }> = [
  {
    icon: 'shield',
    title: 'Nothing leaves your device.',
    text: 'The page can only talk to its own origin. Watch the Network tab.',
  },
  {
    icon: 'offline',
    title: 'Works offline.',
    text: 'Shell and used codecs stay cached; installs as an app.',
  },
  {
    icon: 'code',
    title: 'Free software.',
    text: 'AGPL-3.0, on mediabunny, jSquash, libheif, LAME and ffmpeg.wasm.',
  },
];

const STEPS: Array<{ icon: GlyphName; title: string; text: ReactNode }> = [
  {
    icon: 'fingerprint',
    title: 'Identified by its bytes.',
    text: (
      <>
        A PNG named <code className="rounded bg-slate-800 px-1 text-[0.85em]">.jpg</code> is still a
        PNG.
      </>
    ),
  },
  {
    icon: 'route',
    title: 'Planned.',
    text: 'Stream copy → browser codecs → WebAssembly → ffmpeg last.',
  },
  {
    icon: 'cpu',
    title: 'Converted in a worker.',
    text: 'The page stays responsive; codecs load once and stay cached.',
  },
  {
    icon: 'download',
    title: 'Handed back.',
    text: 'A download in this tab. Nothing stored, nothing sent.',
  },
];

/**
 * The How it works tab: the three promises, what happens to a file, the defaults, and the
 * converters behind it all. Terse on purpose: one line per point, the key phrase in bold.
 */
export function HowItWorksPage({ onShowFormats }: { onShowFormats: () => void }) {
  const experimental = useJobs((state) => state.settings.experimental);
  const [showConverters, setShowConverters] = useState(false);
  const convertersId = useId();
  const converters = registry.all();
  const formatCount = countFormats(experimental);

  const notes: Array<{ tone: string; key: ReactNode; text: ReactNode }> = [
    {
      tone: 'bg-sky-400',
      key: (
        <button
          type="button"
          className="font-semibold text-slate-100 underline decoration-slate-600 underline-offset-2 hover:decoration-sky-300"
          onClick={onShowFormats}
          data-testid="see-formats"
        >
          {formatCount} formats;
        </button>
      ),
      text: 'the Formats tab shows what each can become and which engine does it.',
    },
    {
      tone: 'bg-amber-400',
      key: <Key>AVI, WMV, FLV, MPEG, 3GP, OGV, WMA</Key>,
      text: 'use the ffmpeg fallback: 32 MB, fetched once.',
    },
    {
      tone: 'bg-rose-400',
      key: <Key>EXIF stripped by default;</Key>,
      text: 'GPS never travels unless you switch it on.',
    },
    {
      tone: 'bg-emerald-400',
      key: <Key>Colour profiles kept</Key>,
      text: 'where the pixels still match; audio tags and art kept.',
    },
    {
      tone: 'bg-amber-400',
      key: <Key>Memory is the limit:</Key>,
      text: 'ffmpeg warns at 200 MB and stops at 500 MB; images above 80 MP are refused.',
    },
  ];

  return (
    <article className="flex flex-1 flex-col gap-4 text-[13px] text-slate-300">
      <p className="text-[15px] leading-snug font-semibold text-white">
        Files convert inside your browser.{' '}
        <span className="font-normal text-slate-400">No upload, no server.</span>
      </p>

      <ul className="flex flex-col gap-2.5">
        {PILLARS.map((pillar) => (
          <li key={pillar.title} className="flex items-start gap-2.5">
            <PropertyGlyph icon={pillar.icon} className="mt-0.5 size-4 shrink-0" toned />
            <p>
              <Key>{pillar.title}</Key> <Muted>{pillar.text}</Muted>
            </p>
          </li>
        ))}
      </ul>

      <Rule />
      <p className="section-label">What happens to a file</p>
      <ol className="flex flex-col gap-2">
        {STEPS.map((step) => (
          <li key={step.title} className="flex items-start gap-2.5">
            <span
              className="flex size-6 shrink-0 items-center justify-center rounded-[7px] border border-line bg-well"
              aria-hidden="true"
            >
              <PropertyGlyph icon={step.icon} className="size-3.5" toned />
            </span>
            <p className="pt-0.5">
              <Key>{step.title}</Key> <Muted>{step.text}</Muted>
            </p>
          </li>
        ))}
      </ol>

      <Rule />
      <p className="section-label">Formats &amp; defaults</p>
      <ul className="flex flex-col gap-2">
        {notes.map((note, index) => (
          <li key={index} className="flex items-start gap-2.5">
            <span
              className={`mt-[0.45rem] size-1.5 shrink-0 rounded-full ${note.tone}`}
              aria-hidden="true"
            />
            <p>
              {note.key} <Muted>{note.text}</Muted>
            </p>
          </li>
        ))}
      </ul>

      <Rule />
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2">
          <PropertyGlyph icon="frames" className="size-4 shrink-0" toned />
          <span className="truncate">
            <Key>{converters.length} converters</Key>{' '}
            <Muted>
              ·{' '}
              {converters
                .slice(0, 4)
                .map((m) => m.label)
                .join(', ')}
              {converters.length > 4 ? ' …' : ''}
            </Muted>
          </span>
        </p>
        <button
          type="button"
          className="shrink-0 text-xs font-semibold whitespace-nowrap text-sky-300 hover:text-sky-200 focus-visible:ring-2 focus-visible:ring-sky-300 focus-visible:outline-none"
          onClick={() => setShowConverters((current) => !current)}
          aria-expanded={showConverters}
          aria-controls={convertersId}
          data-testid="see-converters"
        >
          {showConverters ? 'Hide' : 'See all →'}
        </button>
      </div>
      <AnimatePresence initial={false}>
        {showConverters && (
          <motion.div
            key="converters"
            id={convertersId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              height: { duration: 0.28, ease: [0.22, 1, 0.36, 1] },
              opacity: { duration: 0.2 },
            }}
            className="overflow-hidden"
          >
            <ConvertersTable />
          </motion.div>
        )}
      </AnimatePresence>

      <p className="mt-auto pt-2 text-xs text-slate-500">Free software · AGPL-3.0</p>
    </article>
  );
}
