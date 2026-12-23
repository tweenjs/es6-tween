import { existsSync } from 'node:fs';
import puppeteer, { type JSHandle, type Page } from 'puppeteer';

/**
 * Serialises a value logged in the page.
 *
 * @param jsHandle - Handle of the logged value
 * @returns The value as JSON
 */
function describe(jsHandle: JSHandle<unknown>): Promise<string> {
  return jsHandle.evaluate((obj) => {
    // serialize |obj| however you want
    return JSON.stringify(obj);
  }, jsHandle);
}

/**
 * Tells why headless tests cannot run on this machine.
 *
 * @returns The reason, or `false` when Chrome is installed
 */
export async function browserUnavailable(): Promise<string | false> {
  try {
    const executable = await puppeteer.executablePath();
    if (existsSync(executable)) {
      return false;
    }
    return `Chrome is not installed at ${executable}: run \`bunx puppeteer browsers install chrome\``;
  } catch (error) {
    return `Chrome is not installed: ${String(error)}`;
  }
}

/**
 * Runs a callback against a blank page of headless Chrome in which a script
 * has been evaluated.
 *
 * @typeParam TReturn - Result of the callback
 * @param script - Source evaluated in the page first (the bundle)
 * @param run - Callback given the page
 * @returns The result of the callback
 */
export default async <TReturn>(
  script: string,
  run: (page: Page) => Promise<TReturn>
): Promise<TReturn> => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox']
  });
  const page = await browser.newPage();

  page.on('console', async (msg) => {
    const args = await Promise.all(msg.args().map((arg) => describe(arg)));
    console.log('Logs from Headless Chrome', ...args);
  });
  // Indirect eval: declarations of the bundle become globals of the page
  await page.evaluate((source) => {
    (0, eval)(source);
  }, script);

  try {
    return await run(page);
  } finally {
    await page.close();
    await browser.close();
  }
};
