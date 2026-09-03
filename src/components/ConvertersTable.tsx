import { registry } from '../core/run';

/** The handler registry as a table: what each converter reads and writes, and where it runs. */
export function ConvertersTable() {
  return (
    <div className="card overflow-x-auto px-4 py-2" data-testid="converters-table">
      <table className="w-full text-sm">
        <thead className="text-left text-xs tracking-wide text-slate-500 uppercase">
          <tr>
            <th className="py-1 pr-4">Id</th>
            <th className="py-1 pr-4">Strategy</th>
            <th className="py-1 pr-4">Runs on</th>
            <th className="py-1 pr-4">Inputs</th>
            <th className="py-1">Outputs</th>
          </tr>
        </thead>
        <tbody>
          {registry.all().map((m) => (
            <tr key={m.id} className="border-t border-slate-800/80 align-top">
              <td className="py-1 pr-4 font-mono text-xs">{m.id}</td>
              <td className="py-1 pr-4">{m.strategy}</td>
              <td className="py-1 pr-4">{m.runsOn ?? 'worker'}</td>
              <td className="py-1 pr-4 text-xs text-slate-400">{m.inputs.join(', ')}</td>
              <td className="py-1 text-xs text-slate-400">{m.outputs.join(', ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
