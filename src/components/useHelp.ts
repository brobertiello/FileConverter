import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useJobs } from '../store/jobs';

export type HelpTab = 'how' | 'formats' | 'device';

/** The help panel is driven by the route, so deep links and the back button keep working. */
export const HELP_ROUTES: Readonly<Record<string, HelpTab>> = {
  '/how-it-works': 'how',
  '/formats': 'formats',
  '/capabilities': 'device',
};

export const HELP_PATHS: Readonly<Record<HelpTab, string>> = {
  how: '/how-it-works',
  formats: '/formats',
  device: '/capabilities',
};

const DISMISSED_KEY = 'convert.help-dismissed';

/** Whether the help was ever closed in this browser; until then it opens with the page. */
export function helpDismissed(): boolean {
  try {
    return globalThis.localStorage?.getItem(DISMISSED_KEY) === '1';
  } catch {
    return true;
  }
}

function markHelpDismissed(): void {
  try {
    globalThis.localStorage?.setItem(DISMISSED_KEY, '1');
  } catch {
    // storage blocked: the panel still closes for this page load
  }
}

/** The tab the "?" button reopens: the last one that was showing. */
let lastTab: HelpTab = 'how';

export function useHelp() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const tab = HELP_ROUTES[pathname] ?? null;
  useEffect(() => {
    if (tab) lastTab = tab;
  }, [tab]);

  const open = (next: HelpTab = lastTab) => {
    void navigate(HELP_PATHS[next], { replace: tab !== null });
  };
  const close = () => {
    markHelpDismissed();
    if (tab !== null) void navigate('/');
  };
  return {
    tab,
    open,
    close,
    toggle: () => (tab === null ? open() : close()),
  };
}

/**
 * Selecting a file shows it in the inspector, which is where the help panel was: the help
 * closes (and counts as seen), and the file takes its place.
 */
export function useSelectJob(): (id: string | null) => void {
  const help = useHelp();
  const select = useJobs((state) => state.select);
  return (id) => {
    select(id);
    if (id !== null) help.close();
  };
}
