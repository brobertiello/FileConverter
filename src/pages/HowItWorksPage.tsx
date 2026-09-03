import { Link } from 'react-router-dom';
import { FORMATS, type FormatInfo } from '../core/formats';
import { validTargets } from '../core/planner';
import { registry } from '../core/run';

const labelOf = (mime: string) =>
  Object.values(FORMATS).find((x) => x.mime === mime)?.label ?? mime;

const GROUPS = (['image', 'audio', 'video'] as const).map((category) => ({
  category,
  title: { image: 'Images', audio: 'Audio', video: 'Video' }[category],
  inputs: Object.values(FORMATS)
    .filter((f: FormatInfo) => f.category === category)
    .map((f) => ({ label: f.label, targets: validTargets(registry, f.mime).map(labelOf) }))
    .filter((f) => f.targets.length > 0),
}));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-lg font-medium text-white">{title}</h3>
      {children}
    </section>
  );
}

export function HowItWorksPage() {
  return (
    <article className="prose-block flex flex-col gap-8 text-slate-300">
      <header className="flex flex-col gap-3">
        <h2 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          How this works
        </h2>
        <p className="max-w-2xl text-pretty">
          Every conversion happens inside your browser. There is no upload step, because there is no
          server that could receive one.
        </p>
      </header>

      <Section title="Verify it yourself">
        <p>
          Open your browser's developer tools, switch to the Network tab, and convert a file. You
          will see the app fetch its own code and codec modules from this site, and nothing else.
          The page is served with a Content Security Policy whose <code>connect-src</code> is
          limited to this origin, so it could not send bytes elsewhere even if it wanted to. There
          is no analytics and no error reporting.
        </p>
      </Section>

      <Section title="What happens to a file">
        <ol className="list-decimal space-y-1.5 pl-5 marker:text-slate-500">
          <li>
            The file is identified by its bytes, not its name. A PNG called <code>photo.jpg</code>{' '}
            is treated as a PNG and you are told.
          </li>
          <li>
            A planner lists the formats reachable from that type and picks the best available
            converter: a lossless container change when possible, then the browser's own decoders
            and encoders, then small WebAssembly codecs, and only as a last resort a full ffmpeg
            build (about 32 MB, fetched once) for legacy formats such as AVI or WMV.
          </li>
          <li>
            The conversion runs in a background worker so the page stays responsive. Codec modules
            download the first time they are needed and are cached afterwards, so the app also works
            offline once you have used it.
          </li>
          <li>The result is offered as a download. Nothing is stored.</li>
        </ol>
      </Section>

      <Section title="Metadata">
        <p>
          By default all metadata is stripped. Photos are rotated upright first, so stripping the
          orientation tag never turns them sideways. Colour profiles are kept when the target format
          can hold one, so wide-gamut photos keep their colours. If you choose to keep camera and
          date information, GPS location is still removed unless you explicitly tick the box for it,
          and the embedded thumbnail (often an un-cropped copy of the original) is always dropped.
          Audio keeps its tags and album art by default. The switch in the header forces stripping
          for every file.
        </p>
      </Section>

      <Section title="Formats today">
        <div className="flex flex-col gap-5">
          {GROUPS.map((group) => (
            <div key={group.category} className="flex flex-col gap-1.5">
              <p className="section-label">{group.title}</p>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {group.inputs.map((f) => (
                  <li key={f.label} className="leading-relaxed">
                    <span className="text-white">{f.label}</span>{' '}
                    <span className="text-slate-500">→</span> {f.targets.join(', ')}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="text-sm text-slate-400">
          Legacy containers (AVI, WMV, FLV, MPEG, 3GP, OGV, WMA) and OGG Vorbis output go through
          the ffmpeg fallback, which downloads its 32 MB engine the first time it is needed.
        </p>
      </Section>

      <Section title="Not in this version">
        <ul className="list-disc space-y-1 pl-5 text-sm marker:text-slate-500">
          <li>Animated GIF and WebP: only the first frame is converted, and the app says so.</li>
          <li>Raster to SVG: tracing is a different product.</li>
          <li>Documents (PDF, DOCX) and archives.</li>
          <li>
            AV1 encoding through the fallback converter; WebCodecs AV1 works where the browser has
            it.
          </li>
        </ul>
      </Section>

      <Section title="Limits">
        <p>
          Your device's memory is the limit. Very large images are refused with an explanation
          instead of crashing the tab; phones have far less headroom than laptops. The ffmpeg
          fallback keeps the whole file in memory, so it refuses anything above 500 MB and warns
          above 200 MB. If something cannot be converted here, the app says so rather than sending
          it anywhere.
        </p>
      </Section>

      <p className="text-sm text-slate-400">
        Free software under the AGPL-3.0. See the <Link to="/capabilities">capabilities page</Link>{' '}
        for what your browser supports.
      </p>
    </article>
  );
}
