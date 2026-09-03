import type { ReactNode } from 'react';
import { ConvertersTable } from '../components/ConvertersTable';
import { PropertyGlyph, type GlyphName } from '../components/icons';
import { Tabs } from '../components/Tabs';

/** Key phrase inside a line. */
function Key({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-slate-100">{children}</strong>;
}

function IconBadge({ icon, tone = 'text-sky-300' }: { icon: GlyphName; tone?: string }) {
  return (
    <span
      className={`flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-800/80 ${tone}`}
      aria-hidden="true"
    >
      <PropertyGlyph icon={icon} className="size-5" />
    </span>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-xl font-semibold tracking-tight text-white">{title}</h3>
      {children}
    </section>
  );
}

function Bullets({ items }: { items: Array<{ icon: GlyphName; text: ReactNode }> }) {
  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-3 text-sm text-slate-400">
          <span
            className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-sky-300"
            aria-hidden="true"
          >
            <PropertyGlyph icon={item.icon} className="size-4" />
          </span>
          <span className="leading-relaxed">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

const PILLARS: Array<{ icon: GlyphName; tone: string; title: string; text: ReactNode }> = [
  {
    icon: 'shield',
    tone: 'text-emerald-300',
    title: 'Nothing leaves your device',
    text: (
      <>
        The page can only talk to <Key>its own origin</Key>. Watch the Network tab.
      </>
    ),
  },
  {
    icon: 'offline',
    tone: 'text-sky-300',
    title: 'Works offline',
    text: (
      <>
        Shell and used codecs stay <Key>cached</Key>; installs as an app.
      </>
    ),
  },
  {
    icon: 'code',
    tone: 'text-violet-300',
    title: 'Free software',
    text: (
      <>
        <Key>AGPL-3.0</Key>, on mediabunny, jSquash, libheif, LAME and ffmpeg.wasm.
      </>
    ),
  },
];

const STEPS: Array<{ icon: GlyphName; title: string; text: ReactNode }> = [
  {
    icon: 'fingerprint',
    title: 'Identified by its bytes',
    text: (
      <>
        A PNG named <code>.jpg</code> is still a <Key>PNG</Key>.
      </>
    ),
  },
  {
    icon: 'route',
    title: 'Planned',
    text: (
      <>
        <Key>Stream copy</Key> → browser codecs → WebAssembly → ffmpeg last.
      </>
    ),
  },
  {
    icon: 'cpu',
    title: 'Converted in a worker',
    text: (
      <>
        The page stays responsive; codecs load once and <Key>stay cached</Key>.
      </>
    ),
  },
  {
    icon: 'download',
    title: 'Handed back',
    text: (
      <>
        A download in this tab. <Key>Nothing stored, nothing sent.</Key>
      </>
    ),
  },
];

const FORMAT_NOTES: Array<{ icon: GlyphName; text: ReactNode }> = [
  {
    icon: 'route',
    text: (
      <>
        The <Key>format map</Key> at the bottom of the page shows what each format can become.
      </>
    ),
  },
  {
    icon: 'bolt',
    text: (
      <>
        AVI, WMV, FLV, MPEG, 3GP, OGV, WMA and OGG Vorbis use the <Key>ffmpeg fallback</Key>: 32 MB,
        fetched once.
      </>
    ),
  },
  {
    icon: 'animation',
    text: (
      <>
        <Key>GIF becomes video</Key> with its own timing; audio gets a <Key>still picture</Key>;
        video gives up <Key>one frame</Key>. Animated WebP keeps its first frame.
      </>
    ),
  },
  {
    icon: 'flask',
    text: (
      <>
        <Key>Experimental</Key> (switch on the page): contact sheets, waveform and spectrogram
        pictures, images to video.
      </>
    ),
  },
];

const DEFAULTS: Array<{ icon: GlyphName; text: ReactNode }> = [
  {
    icon: 'camera',
    text: (
      <>
        <Key>EXIF stripped</Key> by default; keep it per file with a switch.
      </>
    ),
  },
  {
    icon: 'location',
    text: (
      <>
        <Key>GPS never travels</Key> unless you switch it on.
      </>
    ),
  },
  {
    icon: 'palette',
    text: (
      <>
        <Key>Colour profiles kept</Key> where the pixels still match them.
      </>
    ),
  },
  {
    icon: 'tag',
    text: (
      <>
        <Key>Audio tags and album art kept</Key> by default.
      </>
    ),
  },
];

const LIMITS: Array<{ icon: GlyphName; text: ReactNode }> = [
  {
    icon: 'memory',
    text: (
      <>
        Memory is the limit; oversized images are <Key>refused with a reason</Key>.
      </>
    ),
  },
  {
    icon: 'storage',
    text: (
      <>
        The ffmpeg fallback <Key>warns at 200 MB and refuses at 500 MB</Key>; everything else
        streams.
      </>
    ),
  },
];

export function HowItWorksPage() {
  const overview = (
    <div className="flex flex-col gap-6">
      <ul className="grid gap-3 sm:grid-cols-3">
        {PILLARS.map((pillar) => (
          <li key={pillar.title} className="card flex gap-3 p-4 sm:flex-col">
            <IconBadge icon={pillar.icon} tone={pillar.tone} />
            <div className="flex flex-col gap-1">
              <p className="font-medium text-white">{pillar.title}</p>
              <p className="text-sm leading-relaxed text-slate-400">{pillar.text}</p>
            </div>
          </li>
        ))}
      </ul>
      <Section title="What happens to a file">
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((step, index) => (
            <li key={step.title} className="card flex gap-3 p-4">
              <IconBadge icon={step.icon} />
              <div className="flex flex-col gap-0.5">
                <p className="section-label">Step {index + 1}</p>
                <p className="font-medium text-white">{step.title}</p>
                <p className="text-sm leading-relaxed text-slate-400">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );

  const details = (
    <div className="flex flex-col gap-6">
      <Section title="Formats">
        <Bullets items={FORMAT_NOTES} />
      </Section>
      <Section title="Metadata defaults">
        <Bullets items={DEFAULTS} />
      </Section>
      <Section title="Limits">
        <Bullets items={LIMITS} />
      </Section>
    </div>
  );

  return (
    <article className="prose-block text-slate-300">
      <Tabs
        label="How it works"
        tabs={[
          { id: 'overview', label: 'Overview', content: overview },
          {
            id: 'details',
            label: (
              <>
                <span className="sm:hidden">Formats</span>
                <span className="hidden sm:inline">Formats &amp; defaults</span>
              </>
            ),
            content: details,
          },
          { id: 'converters', label: 'Converters', content: <ConvertersTable /> },
        ]}
      />
    </article>
  );
}
