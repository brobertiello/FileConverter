/**
 * Builds a small but valid ICC v2 display profile with Display P3 primaries (Bradford-adapted
 * to D50) and a 2.2 gamma. Enough for browsers to colour-manage it and for the pipeline to
 * prove profiles survive a conversion.
 */

const s15Fixed16 = (v: number) => {
  const n = Math.round(v * 65536);
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
};
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const u16 = (v: number) => [(v >>> 8) & 0xff, v & 0xff];
const sig = (s: string) => [...s].map((c) => c.charCodeAt(0));
const pad4 = (arr: number[]) =>
  arr.length % 4 ? [...arr, ...new Array(4 - (arr.length % 4)).fill(0)] : arr;

function xyzTag(x: number, y: number, z: number): number[] {
  return [...sig('XYZ '), 0, 0, 0, 0, ...s15Fixed16(x), ...s15Fixed16(y), ...s15Fixed16(z)];
}

function curvTag(gamma: number): number[] {
  return pad4([...sig('curv'), 0, 0, 0, 0, ...u32(1), ...u16(Math.round(gamma * 256))]);
}

function descTag(textValue: string): number[] {
  const bytes = [...sig(textValue), 0];
  return pad4([
    ...sig('desc'),
    0,
    0,
    0,
    0,
    ...u32(bytes.length),
    ...bytes,
    ...u32(0), // unicode language code
    ...u32(0), // unicode count
    ...u16(0), // scriptcode
    0, // mac count
    ...new Array(67).fill(0),
  ]);
}

export function buildDisplayP3Profile(): Uint8Array {
  const tags: Array<[string, number[]]> = [
    ['desc', descTag('Fixture Display P3')],
    ['wtpt', xyzTag(0.9642, 1.0, 0.8249)],
    ['rXYZ', xyzTag(0.51512, 0.2412, -0.00105)],
    ['gXYZ', xyzTag(0.29198, 0.69225, 0.04189)],
    ['bXYZ', xyzTag(0.1571, 0.06657, 0.78407)],
    ['rTRC', curvTag(2.2)],
    ['gTRC', curvTag(2.2)],
    ['bTRC', curvTag(2.2)],
  ];
  const tableSize = 4 + tags.length * 12;
  let offset = 128 + tableSize;
  const table: number[] = [...u32(tags.length)];
  const body: number[] = [];
  for (const [name, data] of tags) {
    table.push(...sig(name), ...u32(offset), ...u32(data.length));
    body.push(...data);
    offset += data.length;
  }
  const size = 128 + tableSize + body.length;
  const header = [
    ...u32(size),
    ...sig('none'), // preferred CMM
    ...u32(0x02100000), // version 2.1
    ...sig('mntr'),
    ...sig('RGB '),
    ...sig('XYZ '),
    ...u16(2026),
    ...u16(9),
    ...u16(2),
    ...u16(12),
    ...u16(0),
    ...u16(0), // date/time
    ...sig('acsp'),
    ...sig('APPL'),
    ...u32(0), // flags
    ...sig('none'), // manufacturer
    ...u32(0), // model
    ...u32(0),
    ...u32(0), // attributes
    ...u32(0), // rendering intent
    ...s15Fixed16(0.9642),
    ...s15Fixed16(1.0),
    ...s15Fixed16(0.8249), // illuminant D50
    ...sig('none'), // creator
    ...new Array(16).fill(0), // profile id
    ...new Array(28).fill(0), // reserved
  ];
  if (header.length !== 128) throw new Error(`ICC header is ${header.length} bytes`);
  return Uint8Array.from([...header, ...table, ...body]);
}
