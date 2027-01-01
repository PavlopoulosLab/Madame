import type { Ctx } from '../../app/context';
import { MAX_LISTS } from '../lists/limits';

/** Saves taxa as a named list of the Taxon lists page. Returns what to tell the reader. */
export function addList({ lists, setLists }: Pick<Ctx, 'lists' | 'setLists'>, wanted: { name: string; taxa: string[]; source: string; group?: string }): string {
  if (lists.length >= MAX_LISTS) return `There are already ${MAX_LISTS} lists: delete one on the Taxon lists page first.`;
  let name = wanted.name;
  for (let k = 2; lists.some((l) => l.name === name); k++) name = `${wanted.name} (${k})`;
  setLists([...lists, { ...wanted, name, id: Math.random().toString(36).slice(2, 9) }]);
  return `Saved as the list ${name}`;
}
