import { expect, test as base, type ConsoleMessage, type Page } from '@playwright/test';

export function watchBrowserErrors(page: Page) {
  const crashErrors: string[] = [];
  const errorMessages: ConsoleMessage[] = [];
  const aborted = new Set<string>();
  page.on('pageerror', error => crashErrors.push(error.message));
  page.on('requestfailed', request => {
    if (/\/api\/records$/.test(new URL(request.url()).pathname)) aborted.add(request.url());
  });
  page.on('console', message => {
    if (message.type() === 'error') errorMessages.push(message);
  });
  return (allowRecordsAbort = false) => {
    // Only the explicit records fault-injection smoke may permit its known
    // transport diagnostic, not other HTTP failures or browser crashes.
    const unexpected = errorMessages.filter(message =>
      !(allowRecordsAbort && aborted.has(message.location().url) && /^Failed to load resource[:.]/i.test(message.text())));
    return [...crashErrors, ...unexpected.map(message => message.text())];
  };
}

export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const readErrors = watchBrowserErrors(page);
    await use(page);
    const expectedAbort = testInfo.annotations.some(annotation => annotation.type === 'records-request-aborted');
    expect(readErrors(expectedAbort), 'Unhandled browser errors').toEqual([]);
  },
});

export { expect };

export async function expectNoOverflow(page: Page) {
  await expect.poll(async () => page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const excess = document.documentElement.scrollWidth - viewport;
    return {
      horizontalOverflow: excess > 2 ? excess : 0,
      visibleWideElements: excess > 2
        ? Array.from(document.querySelectorAll('*'))
            .filter(element => element.getBoundingClientRect().right > viewport + 2)
            .slice(0, 5)
            .map(element => ({ tag: element.tagName, className: element.getAttribute('class') }))
        : [],
    };
  }), { message: 'Page should not scroll horizontally' }).toEqual({
    horizontalOverflow: 0,
    visibleWideElements: [],
  });
}
