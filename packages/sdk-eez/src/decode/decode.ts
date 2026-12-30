import {
  type Abi,
  type AbiParameter,
  type Address,
  decodeAbiParameters,
  decodeErrorResult,
  decodeEventLog,
  type Hex,
  isAddress,
  type Log,
  maxUint256,
  parseAbi,
  size,
  slice,
  toFunctionSelector,
  toFunctionSignature,
} from 'viem';

import { short } from '../utils';
import { amount, knownAt, nameOf } from './names';
import type { Decoded, Names, Unit, Word } from './types';

type Field = { name: string; type: string; value: unknown };
type At = ReturnType<typeof knownAt>;

const isInt = (type: string) => /^u?int\d+$/.test(type);

/** Whether each value inside has a word of its own, and no more. */
const oneWord = (param: AbiParameter): boolean =>
  param.type === 'tuple' && 'components' in param
    ? param.components.every(oneWord)
    : isInt(param.type) || /^(address|bool|bytes\d+)$/.test(param.type);

/** A struct's values in order. viem gives a list when a member has no name. */
const membersOf = (
  members: readonly AbiParameter[],
  value: unknown
): readonly unknown[] =>
  Array.isArray(value)
    ? value
    : members.map(({ name }) => (value as Record<string, unknown>)[name!]);

/** Struct members one by one, as each has its own word. */
const flat = (
  params: readonly AbiParameter[],
  values: readonly unknown[],
  of = ''
): Field[] =>
  params.flatMap((param, i) => {
    const name = [of, param.name].filter(Boolean).join('.');
    return param.type === 'tuple' && 'components' in param
      ? flat(param.components, membersOf(param.components, values[i]), name)
      : [{ name, type: param.type, value: values[i] }];
  });

function reader(names: Names, known: At, fn: string, asset?: unknown) {
  const unit = (name: string): Unit | undefined => {
    const found = known.units[`${fn}.${name}`] ?? known.units[name];
    if (found !== 'token') return found;
    const token = String(asset);
    const { amount } = isAddress(token) ? knownAt(names, token).units : {};
    return amount === 'token' ? undefined : amount;
  };
  return ({ name, type, value }: Field): string => {
    if (type === 'address') return nameOf(names, value as Address);
    if (type === 'bytes32') return short(value as Hex);
    if (type === 'bytes') return `${size(value as Hex)} bytes`;
    if (value === maxUint256) return 'max';
    if (type === 'tuple') return '{…}';
    if (type.startsWith('tuple')) return `${(value as unknown[]).length} × {…}`;
    const of = isInt(type) && unit(name.slice(name.lastIndexOf('.') + 1));
    return of ? amount(BigInt(value as bigint), of) : String(value);
  };
}

/** `100000000 = 1 WBTC`: the number as the contract gets it, then what it counts. */
const raw = ({ type, value }: Field, text: string) =>
  isInt(type) && value !== maxUint256 && String(value) !== text
    ? `${value} = ${text}`
    : text;

/** 32 bytes a line, when it is not known what they mean. */
const bare = (data: Hex, from = 0): Word[] =>
  Array.from({ length: Math.ceil((size(data) - from) / 32) }, (_, i) => ({
    hex: slice(data, from + i * 32, from + i * 32 + 32),
    name: '',
    type: `word ${i}`,
    text: '',
  }));

/** The words of ABI-encoded values, each with the value it holds. Next to strings and arrays, no word has one. */
function wordsOf(
  params: readonly AbiParameter[],
  values: readonly unknown[],
  read: (field: Field) => string,
  data: Hex,
  from = 0
): Word[] {
  if (!params.every((p) => p.type === 'bytes' || oneWord(p)))
    return bare(data, from);
  const fields = flat(params, values);
  const heads = fields.map((f) =>
    f.type === 'bytes'
      ? { name: f.name, type: 'offset', text: 'where its bytes start' }
      : { name: f.name, type: f.type, text: raw(f, read(f)) }
  );
  const tails = fields
    .filter((f) => f.type === 'bytes')
    .flatMap((f) => {
      const length = size(f.value as Hex);
      return [
        { name: f.name, type: 'length', text: `${length} bytes` },
        ...Array.from({ length: Math.ceil(length / 32) }, () => ({
          name: f.name,
          type: 'bytes',
          text: '',
        })),
      ];
    });
  return [...heads, ...tails].map((line, i) => ({
    ...line,
    hex: slice(data, from + i * 32, from + i * 32 + 32),
  }));
}

const bytes = (data: Hex) => `${size(data).toLocaleString('en-US')} bytes`;

/** Values from bytes, or undefined when the bytes do not fit the types. */
function valuesOf(
  types: readonly AbiParameter[],
  data: Hex,
  from = 0
): readonly unknown[] | undefined {
  try {
    return types.length ? decodeAbiParameters(types, slice(data, from)) : [];
  } catch {
    return undefined;
  }
}

const argsOf = (
  params: readonly AbiParameter[],
  values: readonly unknown[],
  read: (field: Field) => string
): Decoded['args'] =>
  params.map(({ name = '', type, ...param }, i) => [
    name,
    'components' in param ? '{…}' : read({ name, type, value: values[i] }),
  ]);

function functionOf({ abi }: At, data: Hex) {
  const selector = slice(data, 0, 4);
  for (const item of abi)
    if (item.type === 'function' && toFunctionSelector(item) === selector)
      return item;
  return undefined;
}

/** What a call asks for, from its calldata. */
export function decodeCall(names: Names, target: Address, data: Hex): Decoded {
  const known = knownAt(names, target);
  if (!size(data)) return { name: known.name, args: [], words: [] };
  const selector = { hex: slice(data, 0, 4), name: 'selector', type: 'bytes4' };
  const item = functionOf(known, data);
  const values = item && valuesOf(item.inputs, data, 4);
  if (!item || !values)
    return {
      name: `${known.name}.${selector.hex}`,
      args: [],
      // Anything but whole words after the selector is not a function call.
      words:
        size(data) % 32 === 4
          ? [{ ...selector, text: '' }, ...bare(data, 4)]
          : [{ hex: data, name: '', type: 'bytes', text: '' }],
    };
  const read = reader(names, known, item.name, values[0]);
  return {
    name: `${known.name}.${item.name}`,
    args: argsOf(item.inputs, values, read),
    words: [
      { ...selector, text: toFunctionSignature(item) },
      ...wordsOf(item.inputs, values, read, data, 4),
    ],
  };
}

/** What a call returned. Undefined when it returned nothing. */
export function decodeResult(
  names: Names,
  target: Address,
  data: Hex,
  result: Hex
) {
  if (!size(result)) return undefined;
  const known = knownAt(names, target);
  const item = functionOf(known, data);
  const values = item?.outputs.length
    ? valuesOf(item.outputs, result)
    : undefined;
  if (!item || !values)
    return {
      args: [['', bytes(result)]] as Decoded['args'],
      words:
        size(result) % 32
          ? [{ hex: result, name: '', type: 'bytes', text: '' }]
          : bare(result),
    };
  const asset = valuesOf(item.inputs, data, 4)?.[0];
  const read = reader(names, known, item.name, asset);
  return {
    args: flat(item.outputs, values).map((f): [string, string] => [
      f.name,
      read(f),
    ]),
    words: wordsOf(item.outputs, values, read, result),
  };
}

/** `new L2AaveLoop()`: the code a deployment sends, and its arguments. */
export function decodeCreation(names: Names, data: Hex): Decoded {
  const row = names.find(({ code }) => code && data.startsWith(code));
  const found = row?.abi?.find((i) => i.type === 'constructor');
  const inputs = found?.type === 'constructor' ? found.inputs : [];
  const end = row?.code && inputs.length ? size(row.code) : size(data);
  const values = valuesOf(inputs, data, end) ?? [];
  const known = { name: '', abi: [], units: row?.units ?? {} };
  const read = reader(names, known, 'constructor');
  const code = slice(data, 0, end);
  return {
    name: 'new ' + (row?.name ?? 'contract'),
    args: values.length ? argsOf(inputs, values, read) : [],
    words: [
      {
        hex: slice(code, 0, 32),
        name: 'code',
        type: 'bytes',
        text: `${bytes(code)}, the first 32 shown`,
      },
      ...(values.length ? wordsOf(inputs, values, read, data, end) : []),
    ],
  };
}

/** An event of a known contract. Undefined for a log of anything else. */
export function decodeLog(
  names: Names,
  log: Pick<Log, 'address' | 'topics' | 'data'>
) {
  const known = knownAt(names, log.address);
  try {
    const { eventName, args } = decodeEventLog({
      abi: known.abi as Abi,
      topics: log.topics,
      data: log.data,
    });
    const read = reader(names, known, eventName!);
    const values = (args ?? {}) as Record<string, unknown>;
    const item = known.abi.find(
      (i) => i.type === 'event' && i.name === eventName
    );
    return {
      name: `${known.name} emits ${eventName}`,
      args: (item?.type === 'event' ? item.inputs : []).map(
        ({ name = '', type }): [string, string] => [
          name,
          read({ name, type, value: values[name] }),
        ]
      ),
    };
  } catch {
    return undefined;
  }
}

const ERRORS_ABI = parseAbi([
  'error Error(string reason)',
  // From the EEZ contracts, when the calls differ from the ones the Composer prepared.
  'error ExecutionNotFound()',
  'error EntryNotFound(bytes32 crossChainCallHash, uint64 callGas)',
]);

/** `Error("too much")`, from revert data. An unknown error stays in hex, cut short. */
export function decodeError(data: Hex, names: Names = []) {
  if (!size(data)) return 'revert without data';
  try {
    const { errorName, args } = decodeErrorResult({
      abi: [...ERRORS_ABI, ...names.flatMap(({ abi }) => abi ?? [])] as Abi,
      data,
    });
    return errorName === 'Error'
      ? `Error("${args?.[0]}")`
      : `${errorName}(${(args ?? []).join(', ')})`;
  } catch {
    return data.length > 74 ? data.slice(0, 74) + '…' : data;
  }
}
