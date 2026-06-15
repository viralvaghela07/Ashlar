import { beforeEach, expect, it, vi } from 'vitest';
import { fetchPart, PartUnavailable } from './part.tsx';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
});
const gone = () => Promise.reject(new Error('gone'));
const options = (answers: () => Promise<boolean>) => ({ reload: vi.fn(), pause: () => Promise.resolve(), answers });

it('does nothing special when all is well', async () => {
  const o = options(() => Promise.resolve(true));
  expect(await fetchPart(() => Promise.resolve('screen'), o)).toBe('screen');
  expect(o.reload).not.toHaveBeenCalled();
});
it('reloads for a new version, but never in a loop', async () => {
  const o = options(() => Promise.resolve(true));
  for (let i = 0; i < 5; i += 1) await expect(fetchPart(gone, o)).rejects.toBeInstanceOf(PartUnavailable);
  expect(o.reload).toHaveBeenCalledTimes(2);
});
it('waits for a restarting server before reloading', async () => {
  const answers = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(false).mockResolvedValue(true);
  const o = options(answers);
  await expect(fetchPart(gone, o)).rejects.toBeInstanceOf(PartUnavailable);
  expect(answers).toHaveBeenCalledTimes(3);
  expect(o.reload).toHaveBeenCalledTimes(1);
});
it('keeps the page when there is no connection', async () => {
  const o = options(() => Promise.resolve(false));
  await expect(fetchPart(gone, o)).rejects.toBeInstanceOf(PartUnavailable);
  expect(o.reload).not.toHaveBeenCalled();
});
