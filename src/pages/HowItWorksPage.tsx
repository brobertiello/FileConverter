import { Link } from 'react-router-dom';
import { FORMATS } from '../core/formats';
import { validTargets } from '../core/planner';
import { registry } from '../core/run';

const inputs = Object.values(FORMATS)
  .filter((f) => f.category === 'image')
  .map((f) => ({
    label: f.label,
    targets: validTargets(registry, f.mime).map(
      (t) => Object.values(FORMATS).find((x) => x.mime === t)?.label ?? t
    ),
  }))
  .filter((f) => f.targets.length > 0);

export function HowItWorksPage() {
  return (
    <article className="prose-invert flex flex-col gap-6 text-slate-300">
      <header>
        <h2 className="text-3xl font-semibold tracking-tight text-white">How this works</h2>
        <p className="mt-2">
          Every conversion happens inside your browser. There is no upload step, because there is no
          server that could receive one.
        </p>
      </header>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-medium text-white">Verify it yourself</h3>
        <p>
          Open your browser's developer tools, switch to the Network tab, and convert a file. You
          will see the app fetch its own code and codec modules from this site, and nothing else.
          The page is served with a Content Security Policy whose{' '}
          <code className="rounded bg-slate-800 px-1">connect-src</code> is limited to this origin,
          so it could not send bytes elsewhere even if it wanted to. There is no analytics and no
          error reporting.
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-medium text-white">What happens to a file</h3>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            The file is identified by its bytes, not its name. A PNG called{' '}
            <code className="rounded bg-slate-800 px-1">photo.jpg</code> is treated as a PNG and you
            are told.
          </li>
          <li>
            A planner lists the formats reachable from that type and picks the best available
            converter: a lossless container change when possible, then the browser's own decoders
            and encoders, then small WebAssembly codecs, and only as a last resort a full ffmpeg
            build (about 32 MB, fetched once) for legacy formats such as AVI or WMV.
          </li>
          <li>
            The conversion runs in a background worker so the page stays responsive. Codec modules
            download the first time they are needed and are cached afterwards.
          </li>
          <li>The result is offered as a download. Nothing is stored.</li>
        </ol>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-medium text-white">Metadata</h3>
        <p>
          By default all metadata is stripped. Photos are rotated upright first, so stripping the
          orientation tag never turns them sideways. Colour profiles are kept when the target format
          can hold one, so wide-gamut photos keep their colours. If you choose to keep camera and
          date information, GPS location is still removed unless you explicitly tick the box for it,
          and the embedded thumbnail (often an un-cropped copy of the original) is always dropped.
          The switch in the header forces stripping for every file.
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-medium text-white">Formats today</h3>
        <ul className="grid gap-1 sm:grid-cols-2">
          {inputs.map((f) => (
            <li key={f.label}>
              <span className="text-white">{f.label}</span> → {f.targets.join(', ')}
            </li>
          ))}
        </ul>
        <p className="text-sm text-slate-400">
          Legacy containers (AVI, WMV, FLV, MPEG, 3GP, OGV, WMA) and OGG Vorbis output go through
          the ffmpeg fallback, which downloads its 32 MB engine the first time it is needed.
        </p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-lg font-medium text-white">Limits</h3>
        <p>
          Your device's memory is the limit. Very large images are refused with an explanation
          instead of crashing the tab; phones have far less headroom than laptops. The ffmpeg
          fallback keeps the whole file in memory, so it refuses anything above 500 MB and warns
          above 200 MB. If something cannot be converted here, the app says so rather than sending
          it anywhere.
        </p>
      </section>

      <p className="text-sm text-slate-400">
        Free software under the AGPL-3.0. See the{' '}
        <Link to="/capabilities" className="underline">
          capabilities page
        </Link>{' '}
        for what your browser supports.
      </p>
    </article>
  );
}
