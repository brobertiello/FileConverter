import { approx } from '../core/estimates';
import type { Preflight, PreflightItem, PreflightLevel } from '../core/preflight';
import { ENGINE } from './engines';
import { HELP } from './help';
import { InfoTip } from './InfoTip';

const LEVEL: Record<PreflightLevel, { box: string; mark: string; markClass: string }> = {
  block: {
    box: 'rounded-lg border border-rose-400/20 bg-badbg px-3 py-2 text-rose-100',
    mark: '✕',
    markClass: 'text-rose-300',
  },
  warn: {
    box: 'rounded-lg border border-amber-400/20 bg-warnbg px-3 py-2 text-amber-100',
    mark: '⚠',
    markClass: 'text-amber-300',
  },
  note: { box: 'px-1 text-slate-400', mark: '·', markClass: 'text-slate-500' },
};

function Item({ item }: { item: PreflightItem }) {
  const style = LEVEL[item.level];
  return (
    <li
      className={`flex gap-2 leading-snug ${style.box}`}
      data-testid="preflight-item"
      data-level={item.level}
      data-id={item.id}
    >
      <span className={`shrink-0 ${style.markClass}`} aria-hidden="true">
        {style.mark}
      </span>
      <span>{item.text}</span>
    </li>
  );
}

/**
 * Before anything runs: which engine will do the work and how, an estimate when the device has
 * been measured, and every limit the conversion would otherwise only report after starting.
 * Blocks are what would fail; warnings what may; notes what will be altered on the way.
 */
export function PlanChecks({ preflight }: { preflight: Preflight }) {
  const engine = preflight.engine ? ENGINE[preflight.engine] : null;
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="plan">
      <div
        className="flex items-start gap-2"
        data-testid="plan-line"
        data-engine={preflight.engine ?? ''}
        data-mode={preflight.mode}
      >
        {engine && (
          <span
            className={`mt-[5px] size-1.5 shrink-0 rounded-full ${engine.dot}`}
            aria-hidden="true"
          />
        )}
        <p className="min-w-0 flex-1 leading-snug text-slate-300">
          {engine && (
            <>
              <strong className={engine.text}>{engine.long}</strong>
              {' · '}
            </>
          )}
          {preflight.summary}
          {preflight.estimate !== null && (
            <span className="text-slate-500" data-testid="plan-estimate">
              {' '}
              · {approx(preflight.estimate)}
            </span>
          )}
        </p>
        <InfoTip text={HELP.plan} label="About this plan" testId="info-plan" />
      </div>
      {preflight.items.length > 0 && (
        <ul className="flex flex-col gap-1.5" data-testid="preflight">
          {preflight.items.map((item) => (
            <Item key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
