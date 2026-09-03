import type { ReactNode } from 'react';
import { FormatExplorer } from '../components/FormatExplorer';
import { PropertyGlyph, type GlyphName } from '../components/icons';

function Section({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h3 className="text-xl font-semibold tracking-tight text-white">{title}</h3>
        {lead && <p className="max-w-2xl text-sm text-slate-400">{lead}</p>}
      </div>
      {children}
    </section>
  );
}

/** Key phrase inside body copy. */
function Key({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-slate-100">{children}</strong>;
}

function IconBadge({ icon, tone }: { icon: GlyphName; tone: string }) {
  return (
    <span
      className={`flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-800/80 ${tone}`}
      aria-hidden="true"
    >
      <PropertyGlyph icon={icon} className="size-5" />
    </span>
  );
}

function Pillar({
  icon,
  tone,
  title,
  children,
}: {
  icon: GlyphName;
  tone: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="card flex flex-col gap-3 p-4">
      <IconBadge icon={icon} tone={tone} />
      <div className="flex flex-col gap-1.5">
        <p className="font-medium text-white">{title}</p>
        <p className="text-sm leading-relaxed text-slate-400">{children}</p>
      </div>
    </div>
  );
}

const STEPS: Array<{ icon: GlyphName; title: string; text: ReactNode }> = [
  {
    icon: 'fingerprint',
    title: 'Identified by its bytes',
    text: (
      <>
        Not by its name. A PNG called <code>photo.jpg</code> is treated as a <Key>PNG</Key>, and the
        card says so.
      </>
    ),
  },
  {
    icon: 'route',
    title: 'Planned',
    text: (
      <>
        The lightest engine wins: a <Key>lossless stream copy</Key> when the target container allows
        it, then the <Key>browser's own decoders and encoders</Key>, then small{' '}
        <Key>WebAssembly codecs</Key>, and only as a last resort a full <Key>ffmpeg</Key> build.
      </>
    ),
  },
  {
    icon: 'cpu',
    title: 'Converted in a worker',
    text: (
      <>
        The page <Key>stays responsive</Key> and shows which phase the job is in. Codec modules
        download the first time they are needed and <Key>stay cached</Key>, so the app keeps working
        offline.
      </>
    ),
  },
  {
    icon: 'download',
    title: 'Handed back',
    text: (
      <>
        The result is a <Key>download in this tab</Key>. Nothing is stored anywhere, and{' '}
        <Key>nothing was ever sent</Key>.
      </>
    ),
  },
];

const METADATA_RULES: Array<{ icon: GlyphName; title: string; text: ReactNode }> = [
  {
    icon: 'camera',
    title: 'Camera and date info is stripped by default',
    text: (
      <>
        Keep it per file with a switch; the <Key>orientation tag is reset</Key> because the pixels
        are turned upright first.
      </>
    ),
  },
  {
    icon: 'location',
    title: 'Location never travels unless you say so',
    text: (
      <>
        GPS is removed <Key>even when you keep the rest</Key> of the EXIF; keeping it is a second,
        explicit switch.
      </>
    ),
  },
  {
    icon: 'palette',
    title: 'Colour profiles are kept when the pixels still match them',
    text: (
      <>
        Wide-gamut photos <Key>keep their colours</Key> in JPEG, PNG and WebP; elsewhere the image
        is converted to sRGB.
      </>
    ),
  },
  {
    icon: 'tag',
    title: 'Audio keeps its tags and album art',
    text: (
      <>
        Title, artist and cover <Key>travel by default</Key>; strip them per file or for everything
        at once.
      </>
    ),
  },
];

export function HowItWorksPage() {
  return (
    <article className="prose-block flex flex-col gap-10 text-slate-300">
      <header className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          How it works
        </h2>
        <p className="max-w-2xl text-lg text-pretty text-slate-300">
          Convert turns images, audio and video into other formats <Key>inside your browser</Key>.
          There is no upload step, because there is no server that could receive one.
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-3">
        <Pillar icon="shield" tone="text-emerald-300" title="Nothing leaves your device">
          The page is served with a Content Security Policy whose <code>connect-src</code> is{' '}
          <Key>this origin only</Key>. Open the Network tab while converting: the app fetches its
          own code and <Key>nothing else</Key>. No analytics, no error reporting.
        </Pillar>
        <Pillar icon="offline" tone="text-sky-300" title="Works offline">
          After the first visit the app shell and every codec you have used are <Key>cached</Key>,
          so it <Key>installs as an app</Key> and converts with no connection at all.
        </Pillar>
        <Pillar icon="code" tone="text-violet-300" title="Free software">
          <Key>AGPL-3.0</Key>, built on mediabunny, jSquash, libheif, LAME and ffmpeg.wasm. The
          capabilities page in the header shows what this browser can do.
        </Pillar>
      </div>

      <Section title="What happens to a file">
        <ol className="grid gap-3 sm:grid-cols-2">
          {STEPS.map((step, index) => (
            <li key={step.title} className="card flex gap-3 p-4">
              <IconBadge icon={step.icon} tone="text-sky-300" />
              <div className="flex flex-col gap-1">
                <p className="section-label">Step {index + 1}</p>
                <p className="font-medium text-white">{step.title}</p>
                <p className="text-sm leading-relaxed text-slate-400">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title="Formats"
        lead="Every format the app reads or writes. Pick one to see what it can become and which engine does the work."
      >
        <FormatExplorer />
        <p className="text-sm text-slate-400">
          Legacy containers (AVI, WMV, FLV, MPEG, 3GP, OGV, WMA) and OGG Vorbis output go through
          the ffmpeg fallback, which downloads its 32 MB engine the first time it is needed and
          keeps it for next time. Animated GIF and WebP convert their first frame only; raster to
          SVG, documents and archives are not on offer.
        </p>
      </Section>

      <Section
        title="Metadata, by default"
        lead="Each file's options drawer shows what it contains and what the result will keep, property by property. These are the defaults."
      >
        <ul className="grid gap-3 sm:grid-cols-2">
          {METADATA_RULES.map((rule) => (
            <li key={rule.title} className="flex gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-800/80 text-sky-300">
                <PropertyGlyph icon={rule.icon} className="size-4" />
              </span>
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-medium text-white">{rule.title}</p>
                <p className="text-sm leading-relaxed text-slate-400">{rule.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Limits">
        <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
          Your device's memory is the limit. Very large images are{' '}
          <Key>refused with an explanation</Key> instead of crashing the tab, and phones have far
          less headroom than laptops. The ffmpeg fallback keeps the whole file in memory, so it
          refuses anything above <Key>500 MB</Key> and warns above 200 MB. If something cannot be
          converted here, the app says so rather than sending it anywhere.
        </p>
      </Section>
    </article>
  );
}
