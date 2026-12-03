import { test, expect, type Page } from '@playwright/test';

// Needs the jam server: playwright.config.ts starts `wrangler dev` on :8787 and
// runs the app with VITE_JAM_URL pointing at it.

const kickCell = (page: Page, step: number) => page.locator('.rack-row').first().locator('.step-cell').nth(step);
const snareCell = (page: Page, step: number) => page.locator('.rack-row').nth(1).locator('.step-cell').nth(step);
const strip = (page: Page) => page.getByRole('group', { name: 'Jam room' });

async function openStudio(page: Page) {
  await page.getByRole('button', { name: /open the studio/i }).click();
  await expect(page.locator('.channel-rack')).toBeVisible();
}

test('two people edit the same beat', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const a = await contextA.newPage();
  await a.goto('/');
  await openStudio(a);
  await kickCell(a, 0).click();
  await expect(strip(a)).toHaveCount(0);

  await a.getByRole('button', { name: 'Start a jam' }).click();
  await expect(strip(a).getByText('Live', { exact: true })).toBeVisible();
  await expect(strip(a).getByText(/only one here/i)).toBeVisible();
  await expect(a).toHaveURL(/\?room=[a-z0-9]{10}$/);
  const invite = a.url();

  // Load is off while the store holds the room's project.
  await expect(a.getByRole('button', { name: 'Load', exact: true })).toBeDisabled();

  const b = await contextB.newPage();
  await b.goto(invite);
  await expect(b.getByText('Joining a jam')).toBeVisible();
  await openStudio(b);
  await expect(strip(b).getByText('Live', { exact: true })).toBeVisible();
  await expect(kickCell(b, 0)).toHaveClass(/is-lit/); // A's beat arrived
  await expect(strip(a).getByText('2 in room')).toBeVisible();
  await expect(strip(b).getByText('2 in room')).toBeVisible();
  await expect(strip(a).getByText(/only one here/i)).toHaveCount(0);

  await kickCell(b, 4).click(); // B edits, A sees it
  await expect(kickCell(a, 4)).toHaveClass(/is-lit/);
  await snareCell(a, 8).click(); // A edits, B sees it
  await expect(snareCell(b, 8)).toHaveClass(/is-lit/);

  // B rests on kick step 6: A sees B's outline there, and it goes when B moves off the rack.
  await kickCell(b, 6).hover();
  await expect(kickCell(a, 6)).toHaveClass(/has-peer/);
  await expect(kickCell(b, 6)).not.toHaveClass(/has-peer/);
  await b.locator('.transport-brand').hover();
  await expect(kickCell(a, 6)).not.toHaveClass(/has-peer/);

  // Tempo is part of the beat.
  await a.locator('.transport-bpm').fill('97');
  await expect(b.locator('.transport-bpm')).toHaveValue('97');

  // B leaves: back on their own (empty) project, and A is alone again.
  await strip(b).getByRole('button', { name: 'Leave' }).click();
  await expect(strip(b)).toHaveCount(0);
  await expect(kickCell(b, 0)).not.toHaveClass(/is-lit/);
  await expect(b).not.toHaveURL(/room=/);
  await expect(strip(a).getByText(/only one here/i)).toBeVisible();

  // B's own project was never overwritten by the room.
  await b.reload();
  await openStudio(b);
  await expect(kickCell(b, 0)).not.toHaveClass(/is-lit/);
  await expect(kickCell(b, 4)).not.toHaveClass(/is-lit/);

  // A reloads the invite link and is back in the same room with the same beat.
  await a.reload();
  await expect(a.getByText('Joining a jam')).toBeVisible();
  await openStudio(a);
  await expect(kickCell(a, 4)).toHaveClass(/is-lit/);
  await expect(snareCell(a, 8)).toHaveClass(/is-lit/);

  await contextA.close();
  await contextB.close();
});

test('a dead invite link says the jam has ended', async ({ page }) => {
  await page.goto('/?room=zzzzzzzzzz');
  await expect(page.getByText('This jam has ended')).toBeVisible();
  await page.getByRole('button', { name: /continue to your own beatlab/i }).click();
  await expect(page.locator('.channel-rack')).toBeVisible();
  expect(page.url()).not.toContain('room=');
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start a jam' })).toBeEnabled();
});

test('a dead link found out after entering the studio still says so', async ({ page }) => {
  // Hold the server's answer back so the visitor is already in the studio when it lands.
  await page.routeWebSocket(/localhost:8787/, ws => {
    const server = ws.connectToServer();
    ws.onMessage(message => server.send(message));
    server.onMessage(message => setTimeout(() => ws.send(message), 1500));
    // Hold the close back too, so it still arrives after the message it follows.
    server.onClose((code, reason) => setTimeout(() => ws.close({ code, reason }), 1700));
  });
  await page.goto('/?room=zzzzzzzzzy');
  await expect(page.getByText('Joining a jam')).toBeVisible();
  await openStudio(page);
  await expect(strip(page).getByText('This jam has ended')).toBeVisible();
  await strip(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(strip(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start a jam' })).toBeEnabled();
  expect(page.url()).not.toContain('room=');
});

test('starting a jam with the server down falls back to solo', async ({ page }) => {
  test.setTimeout(90_000);
  await page.routeWebSocket(/localhost:8787/, ws => ws.close());
  await page.goto('/');
  await openStudio(page);
  await page.getByRole('button', { name: 'Start a jam' }).click();
  await expect(strip(page).getByText('Connecting…')).toBeVisible();
  await expect(strip(page).getByText('Jam rooms are unavailable right now')).toBeVisible({ timeout: 45_000 });
  expect(page.url()).not.toContain('room=');

  // Still a working solo studio, and still saving.
  await kickCell(page, 2).click();
  await expect(kickCell(page, 2)).toHaveClass(/is-lit/);
  await strip(page).getByRole('button', { name: 'Dismiss' }).click();
  await expect(strip(page)).toHaveCount(0);
  await page.waitForTimeout(600);
  await page.reload();
  await openStudio(page);
  await expect(kickCell(page, 2)).toHaveClass(/is-lit/);
});

test('a genre preset fills the pattern, and in a jam everyone gets it', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage();
  await a.goto('/');
  await openStudio(a);
  await a.getByLabel('Genre preset').selectOption('house');
  for (const step of [0, 4, 8, 12]) await expect(kickCell(a, step)).toHaveClass(/is-lit/);
  await expect(kickCell(a, 2)).not.toHaveClass(/is-lit/);
  await expect(a.locator('.transport-bpm')).toHaveValue('124');
  await expect(a.locator('.channel-rack__pattern')).toHaveText('House');

  await a.getByRole('button', { name: 'Start a jam' }).click();
  await expect(strip(a).getByText('Live', { exact: true })).toBeVisible();
  const b = await (await browser.newContext()).newPage();
  await b.goto(a.url());
  await openStudio(b);
  await expect(kickCell(b, 4)).toHaveClass(/is-lit/);

  await b.getByLabel('Genre preset').selectOption('drum-and-bass');
  await expect(a.locator('.transport-bpm')).toHaveValue('174');
  await expect(kickCell(a, 10)).toHaveClass(/is-lit/);
  await expect(kickCell(a, 4)).not.toHaveClass(/is-lit/);
  await expect(a.locator('.channel-rack__pattern')).toHaveText('Drum & bass');
});

test('pattern names are capped at 24 characters', async ({ page }) => {
  await page.goto('/');
  await openStudio(page);
  await page.locator('.pattern-item__name').first().dblclick();
  await expect(page.getByLabel('Pattern name')).toHaveAttribute('maxlength', '24');
});
