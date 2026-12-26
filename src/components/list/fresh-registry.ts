/**
 * The list on screen that can show its fresh first page (`useFreshList` registers it while mounted
 * and shown), for pull to refresh in the installed app, which reloads that list through the same
 * path as the "New posts" pill. The last one registered is the current one.
 */
type ShowFresh = () => Promise<boolean>;

const lists: ShowFresh[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function registerFreshList(show: ShowFresh): () => void {
  lists.push(show);
  notify();
  return () => {
    const index = lists.lastIndexOf(show);
    if (index >= 0) lists.splice(index, 1);
    notify();
  };
}

/** The current list's `showFresh`, or null when the page has no such list. */
export const currentFreshList = (): ShowFresh | null => lists.at(-1) ?? null;

export function subscribeFreshLists(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
