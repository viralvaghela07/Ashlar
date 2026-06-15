import { lazy, Suspense, type ComponentType } from 'react';
import { Skeleton } from '../ui/Async.tsx';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RELOADS = 'ashlar:reloads';

/** The code for a screen could not be fetched: no connection, or the server is restarting. */
export class PartUnavailable extends Error {
  constructor(readonly serverAway: boolean) {
    super('The code of this screen could not be loaded');
  }
}

export const serverAnswers = () =>
  window.fetch('/mark.svg', { cache: 'no-store' }).then(
    (r) => r.ok,
    () => false,
  );

/** At most two automatic reloads a minute, so a file that is really missing cannot cause an endless loop. */
function mayReload(now = Date.now()) {
  const recent = (JSON.parse(sessionStorage.getItem(RELOADS) ?? '[]') as number[]).filter((t) => now - t < 60_000);
  if (recent.length >= 2) return false;
  sessionStorage.setItem(RELOADS, JSON.stringify([...recent, now]));
  return true;
}

/**
 * Fetching a screen's code can fail on a weak connection, and always fails in a tab that was open while a new version
 * was installed, because the old file is gone. Browsers remember a failed import, so asking again does not help: the
 * page has to be loaded afresh, but only once the server answers, or the person would lose the app for a blank page.
 */
export async function fetchPart<T>(
  load: () => Promise<T>,
  { reload = () => window.location.reload(), pause = wait, answers = serverAnswers } = {},
): Promise<T> {
  try {
    return await load();
  } catch {
    let away = true;
    for (const delay of [300, 1000, 2000, 3000]) {
      await pause(delay);
      if (!(await answers())) continue;
      away = false;
      if (!mayReload()) break;
      reload();
      await pause(10_000); // the page is going away; keep showing the placeholder until it does
      break;
    }
    throw new PartUnavailable(away);
  }
}

/** Each area is its own download: a patient never fetches the administrator's screens. */
export function part<K extends string>(load: () => Promise<{ [key in K]: ComponentType }>, name: K) {
  const Screen = lazy(async () => ({ default: (await fetchPart(load))[name] as ComponentType }));
  return (
    <Suspense
      fallback={
        <div className="page">
          <Skeleton rows={3} />
        </div>
      }
    >
      <Screen />
    </Suspense>
  );
}
