import { Loop } from './loops';

/** The lines of a function, first and last included. */
function linesOf(source: string[], name: string) {
  const from = source.findIndex((line) =>
    line.startsWith(`    function ${name}(`)
  );
  if (from < 0) return [];
  const to = source.findIndex((line, i) => i > from && line === '    }');
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export type Line = { number: number; text: string; steps: number[] };

/**
 * A function of a loop contract with the internal ones that call Ethereum for it.
 * Each line has the numbers of the steps it made: the call itself, its calls to
 * Ethereum in order, and the event.
 */
export function sourceOf(
  loop: Loop,
  name: string,
  calls: { name: string; rest?: boolean; step: number }[]
) {
  const { fields, contract: own } = loop;
  const source = loop.source.split('\n');
  const callsOut = new RegExp(
    `\\b(${Object.values(fields).join('|')})\\.\\w+\\(`
  );
  const blocks: number[][] = [];
  const add = (fn: string) => {
    const lines = linesOf(source, fn);
    if (!lines.length || blocks.some((b) => b[0] === lines[0])) return;
    if (blocks.length && !lines.some((i) => callsOut.test(source[i]))) return;
    blocks.push(lines);
    for (const i of lines)
      for (const [, inner] of source[i].matchAll(/\b(_\w+)\(/g)) add(inner);
  };
  add(name);
  if (!blocks.length) return undefined;
  const all = blocks.flat();
  const steps = new Map<number, number[]>();
  let last = -1;
  for (const { name: called, rest, step } of calls) {
    const [contract, fn] = called.split('.');
    const text =
      contract === own.name
        ? `function ${fn}(`
        : fn
          ? `${fields[contract]}.${fn}(`
          : 'emit ';
    const places = all.filter((i) => source[i].includes(text));
    // The same call can stand on two lines: before a loop and inside it.
    const at =
      (rest ? places.at(-1) : places.find((i) => i > last)) ?? places[0];
    if (at === undefined) continue;
    steps.set(at, [...(steps.get(at) ?? []), step]);
    last = at;
  }
  return blocks.map((lines) =>
    lines.map(
      (i): Line => ({
        number: i + 1,
        text: source[i].slice(4),
        steps: steps.get(i) ?? [],
      })
    )
  );
}
