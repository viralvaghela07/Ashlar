import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page, type Route } from '@playwright/test';

const PASSWORD = 'test-visit-2468';
const KAVYA = 'kavya.iyer@example.test';
const ANANYA = 'ananya.rao@example.test';
const ADMIN = 'e2e.admin@example.test'; // created by ./run.sh test
const pdf = { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%test\n') };

/** A signed-in person in their own browser. Any script error or blocked resource fails the test. */
const problems: string[] = [];
async function person(browser: Browser, email?: string, options: Parameters<Browser['newContext']>[0] = {}): Promise<Page> {
  const page = await (await browser.newContext(options)).newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/status of (400|401|403|404|409)|ERR_INTERNET_DISCONNECTED/.test(m.text()))
      problems.push(m.text());
  });
  if (email) {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).not.toHaveURL(/login/);
  }
  return page;
}
test.afterEach(() => expect(problems.splice(0)).toEqual([]));

const next = (page: Page) => page.locator('.flow-actions').getByRole('button').last().click();
const question = (page: Page, text: string) => expect(page.getByRole('heading', { level: 1 })).toHaveText(text);

test('a visitor goes from the landing page to a requested visit without losing anything', async ({ browser }) => {
  const page = await person(browser);
  await page.goto('/');
  await expect(page.locator('.board li')).toHaveCount(6);
  await page.getByLabel('Where?').selectOption('Kochi');
  await page.locator('.hero-search').getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('.doctor')).toHaveCount(1);
  await page.getByRole('link', { name: 'All times' }).click();

  await question(page, 'When would suit you?');
  await expect(page.getByText('local time at the clinic')).toBeVisible(); // this browser is in New York
  await page.locator('.day-open').last().click();
  await page.locator('.pick-time .time').first().click();
  const chosen = await page.locator('.summary dd').first().textContent();
  await next(page);
  await page.getByText('First visit').click();
  await page.getByLabel('In your own words').fill('Knee pain');
  await page.locator('.flow-actions').getByRole('button', { name: 'Back' }).click();
  await next(page);
  await expect(page.getByLabel('In your own words')).toHaveValue('Knee pain'); // going back loses nothing
  expect(page.url()).not.toContain('Knee'); // and nothing medical is in the address
  await next(page);

  await question(page, 'Who is coming?');
  await page.getByLabel('First name').fill('Asha');
  await page.getByLabel('Last name').fill('Menon');
  await page.getByLabel('Date of birth').fill('1990-05-01');
  await page.getByLabel('Phone').fill('12');
  await page.getByLabel('Email').fill(`asha-${Date.now()}@example.test`);
  await page.getByLabel('Password').fill('four quiet green rivers');
  await page.locator('.flow-actions').getByRole('button', { name: 'Back' }).click();
  await next(page);
  await expect(page.getByLabel('First name')).toHaveValue('Asha');
  await page.getByLabel('Password').fill('four quiet green rivers'); // only this is asked again
  await next(page);
  await expect(page.getByText('This is not a valid phone number.')).toBeVisible();
  await page.getByLabel('Phone').fill('+91 98765 43210');
  await next(page);

  await question(page, 'Is everything right?');
  await expect(page.locator('.check-card')).toContainText(chosen!);
  await expect(page.locator('.check-card')).toContainText('First visit: Knee pain');
  await next(page);
  await question(page, 'Sent to Dr. Joseph Kurian');
  await page.getByRole('link', { name: 'Open the visit' }).click();
  await expect(page.locator('.ticket')).toContainText('Waiting for the doctor');
  await page.getByRole('button', { name: 'Choose another time' }).click();
  await page.getByRole('dialog').locator('.day-open').first().click();
  await page.getByRole('dialog').locator('.time').last().click();
  await page.getByRole('button', { name: 'Send new time' }).click();
  await expect(page.getByText('New time sent')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel visit' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel visit' }).click();
  await expect(page.locator('.ticket')).toContainText('Cancelled');
});

test('the landing page stands on its own before any doctor is listed', async ({ browser }) => {
  const page = await person(browser);
  await page.route('**/api/doctors', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/doctors/facets', (route) => route.fulfill({ json: { specialties: [], cities: [] } }));
  await page.route('**/api/doctors/availability', (route) => route.fulfill({ json: [] }));
  await page.goto('/');
  await expect(page.locator('.hero .block-mark')).toBeVisible();
  await expect(page.locator('.board, .hero-search, .kinds-wall')).toHaveCount(0);
  await page.getByRole('switch').click();
  await expect(page.getByText('Open to the doctor you chose')).toBeVisible();
  const cell = page.getByRole('button', { name: 'Tuesday 10:00' });
  await cell.click();
  await cell.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(page.locator('.paint')).toContainText('1 hour open. Patients could now book 2 visits.');
  await page.locator('.hero').getByRole('link', { name: 'Create your account' }).click();
  await question(page, 'Create your account');
});

test('whoever asks for less motion gets none, and still sees everything', async ({ browser }) => {
  const page = await person(browser, undefined, { reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.hero h1')).toBeVisible();
  const moving = await page.evaluate(
    () => document.getAnimations().filter((a) => Number(a.effect?.getComputedTiming().endTime) > 50).length,
  );
  expect(moving).toBe(0);
  await page.goto((await page.locator('.board a').first().getAttribute('href'))!);
  await question(page, 'What is the visit about?');
  await expect(page.locator('.flow-step')).toHaveCSS('opacity', '1');
});

test('a server that is still starting is explained, and the first page is there anyway', async ({ browser }) => {
  const page = await person(browser);
  const late = async (route: Route) => {
    await new Promise((resolve) => setTimeout(resolve, 8000));
    await route.continue();
  };
  await page.route('**/api/**', late);
  await page.goto('/');
  await expect(page.locator('.hero h1')).toBeVisible({ timeout: 4000 });
  await expect(page.getByText('Still connecting.')).toBeVisible({ timeout: 7000 });
  await expect(page.locator('.board a').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Still connecting.')).toBeHidden({ timeout: 15_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a time that somebody else takes in the meantime is explained, not lost', async ({ browser }) => {
  const [slow, fast] = [await person(browser, KAVYA), await person(browser, 'nisha.verma@example.test')];
  await slow.goto('/doctors?city=Pune');
  const link = (await slow.locator('.time').last().getAttribute('href'))!;
  for (const page of [slow, fast]) {
    await page.goto(link);
    await page.getByText('Follow-up').click();
    await next(page);
    await question(page, 'Is everything right?');
  }
  await next(fast);
  await question(fast, 'Sent to Dr. Meenal Deshpande');
  await next(slow);
  await question(slow, 'When would suit you?');
  await expect(slow.getByText('is no longer free')).toBeVisible();
});

test('broken links and interrupted loading never end in a dead screen', async ({ browser }) => {
  const page = await person(browser);
  await page.goto('/doctors');
  const id = (await page.locator('.doctor h2 a').first().getAttribute('href'))!.split('/').pop();
  for (const path of [
    `/book/${id}?at=garbage`,
    `/book/${id}?day=2026-99-99`,
    `/book/${id}?at=2020-01-01T10:00`,
    '/doctors?date=abc',
    '/doctors?date=2026-02-31',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/When would suit you|Find a doctor/);
  }
  // A new version was installed while this tab was open: the file of the next screen is gone.
  await page.goto('/doctors');
  let failures = 1;
  await page.route(/Help/, (route) => (failures-- > 0 ? route.abort() : route.continue()));
  await page.getByRole('contentinfo').getByRole('link', { name: 'Help' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Help', { timeout: 10_000 });
  // And when it stays unreachable, it says what is going on and offers a way out.
  await page.route(/Auth|DoctorPage/, (route) => route.abort());
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'This page could not be loaded' })).toBeVisible({ timeout: 25_000 });
  await page.unroute(/Auth|DoctorPage/);
  await page.getByRole('button', { name: 'Try again' }).click();
  await question(page, 'Sign in');
  problems.splice(0); // the failures above were on purpose
});

test('an answer that breaks off half way is a failed load, not a dead screen', async ({ browser }) => {
  const page = await person(browser);
  const cut = (route: Route) => route.fulfill({ status: 200, contentType: 'application/json', body: '[{"id":"1","fir' });
  await page.route(/\/api\/doctors\?/, cut);
  await page.goto('/doctors?q=a');
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible({ timeout: 20_000 });
  await page.unroute(/\/api\/doctors\?/, cut);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.doctor').first()).toBeVisible();
});

test('records stay closed until the patient agrees, and close again', async ({ browser }) => {
  const patient = await person(browser, KAVYA);
  const doctor = await person(browser, ANANYA);
  await patient.goto('/records');
  await patient.getByRole('button', { name: 'Add a document' }).click();
  await patient.getByLabel('Photo or PDF').setInputFiles(pdf);
  await patient.getByLabel('Name it').fill('Lipid profile');
  await patient.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(patient.getByRole('heading', { name: 'Lipid profile' })).toBeVisible();

  await doctor.goto('/practice/patients');
  await doctor.getByRole('link', { name: /Kavya Iyer/ }).click();
  await expect(doctor.getByText('Waiting for Kavya Iyer')).toBeVisible();
  await expect(doctor.getByText('Lipid profile')).toHaveCount(0);

  await patient.goto('/inbox');
  await patient.getByRole('button', { name: 'Yes, allow' }).click();
  await expect(patient.getByText('can now open your records')).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByRole('heading', { name: 'Lipid profile' })).toBeVisible();
  await expect(doctor.getByRole('heading', { name: 'Asthma' })).toBeVisible();

  await doctor.getByRole('button', { name: 'Write a prescription' }).click();
  await doctor.getByLabel('Medicine').fill('Atorvastatin');
  await doctor.getByLabel('Dose').fill('10 mg');
  await doctor.getByLabel('How often').fill('At night');
  await doctor.getByRole('button', { name: 'Send to patient' }).click();
  await expect(doctor.getByRole('heading', { name: 'Atorvastatin' })).toBeVisible();
  await patient.goto('/records/prescriptions');
  await expect(patient.getByRole('heading', { name: 'Atorvastatin' })).toBeVisible();

  await patient.goto('/records/access');
  await patient.getByRole('button', { name: 'Take back access' }).click();
  await expect(patient.getByText('Nobody but you')).toBeVisible();
  await doctor.reload();
  await expect(doctor.getByText('Closed to you')).toBeVisible();
  await expect(doctor.getByText('Lipid profile')).toHaveCount(0);
});

test('a doctor answers requests and paints the week, by mouse and by keyboard', async ({ browser }) => {
  const page = await person(browser, ANANYA);
  await expect(page.getByText('Urgent: within two days')).toBeVisible();
  await page.getByRole('button', { name: 'Confirm Rohan Das' }).first().click();
  await expect(page.getByText('Rohan Das has been told: confirmed.')).toBeVisible();
  await page.goto('/practice/schedule');
  for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: 'Next week', exact: true }).click(); // beyond the prepared times
  const cell = (col: number, row: number) => page.locator(`[data-cell="${col}-${row}"]`);
  await cell(1, 9).scrollIntoViewIfNeeded();
  const from = (await cell(1, 6).boundingBox())!;
  await page.mouse.move(from.x + 30, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 10 + 34 * 3, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByText('4 picked')).toBeVisible();
  await cell(1, 9).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Space');
  await page.getByRole('button', { name: 'Open 5 for booking' }).click();
  await expect(page.locator('.week .cell-free')).toHaveCount(5);
  await cell(2, 9).click();
  await page.getByRole('button', { name: 'Remove 1 open' }).click();
  await expect(page.locator('.week .cell-free')).toHaveCount(4);
  await page.getByRole('button', { name: 'Copy to next week' }).click();
  await expect(page.getByText('4 times copied.')).toBeVisible();
  await expect(page.locator('.week .cell-free')).toHaveCount(4);
});

test('wrong doors, lost sessions and no connection are explained', async ({ browser }) => {
  const page = await person(browser, KAVYA);
  await page.goto('/admin');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find a doctor');
  await page.goto('/visits/not-mine');
  await expect(page.getByText('This visit is not in your account')).toBeVisible();
  await page.goto('/nowhere');
  await expect(page.getByText('This page does not exist')).toBeVisible();

  await page.goto('/visits');
  await page.context().setOffline(true);
  await expect(page.getByText('You are offline.')).toBeVisible();
  await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Find a doctor' }).click();
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
  await page.context().setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.doctor').first()).toBeVisible();

  await page.goto('/records');
  await expect(page.getByRole('heading', { name: 'Your records' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.context().clearCookies();
  await page.getByRole('link', { name: 'Conditions' }).click();
  await expect(
    page
      .getByText('You have been signed out')
      .or(page.getByRole('heading', { name: 'Sign in' }))
      .first(),
  ).toBeVisible();
  await page.goto('/login?next=//evil.example');
  await page.getByLabel('Email').fill(KAVYA);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Find a doctor');
});

test('a new doctor is checked by an administrator before anyone can book', async ({ browser }) => {
  const doctor = await person(browser);
  const lastName = `Sen${Date.now()}`;
  await doctor.goto('/join/doctor');
  await doctor.getByRole('button', { name: 'Start' }).click();
  const fill = async (fields: Record<string, string>) => {
    for (const [label, value] of Object.entries(fields)) await doctor.getByLabel(label).fill(value);
    await next(doctor);
  };
  await fill({ 'First name': 'Ira', 'Last name': lastName, Phone: '12' });
  await expect(doctor.locator('.summary')).toContainText(`Dr. Ira ${lastName}`); // the listing builds up while typing
  await fill({
    Specialty: 'Neurologist',
    Qualifications: 'DM Neurology',
    'Years of experience': '12',
    'Clinic or hospital': 'Riverbank Clinic',
    City: 'Ranchi',
    'Fee per visit': '800',
  });
  await fill({ 'Licence number': `T-${lastName}` });
  await fill({ Email: `${lastName}@example.test`, Password: 'four quiet green rivers' });
  await question(doctor, 'Who are you?'); // the server found a mistake three questions ago, so that is where it leads
  await expect(doctor.getByText('This is not a valid phone number.')).toBeVisible();
  await fill({ Phone: '+91 98765 43210' });
  await next(doctor);
  await next(doctor);
  await fill({ Password: 'four quiet green rivers' });
  await question(doctor, 'Show that you are a doctor');
  await doctor
    .locator('input[type=file]')
    .first()
    .setInputFiles({ ...pdf, name: 'Licence 2026.pdf' });
  await expect(doctor.locator('.paper-done')).toHaveCount(1);
  await doctor.reload(); // leaving and coming back continues here
  await expect(doctor.locator('.paper-done')).toHaveCount(1);
  await doctor
    .locator('input[type=file]')
    .first()
    .setInputFiles({ ...pdf, name: 'MBBS.pdf' });
  await expect(doctor.locator('.paper-done')).toHaveCount(2);
  await next(doctor);
  await doctor
    .locator('input[type=file]')
    .setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await doctor.locator('.brand svg').screenshot() });
  await expect(doctor.locator('img.portrait')).toBeVisible();
  await next(doctor);
  await question(doctor, `Thank you, Dr. Ira ${lastName}`);

  const visitor = await person(browser);
  await visitor.goto(`/doctors?q=${lastName}`);
  await expect(visitor.getByText('Nobody matches that search')).toBeVisible();

  const admin = await person(browser, ADMIN);
  const entry = admin.locator('.check', { hasText: lastName });
  const paper = await admin.request.get((await entry.getByRole('link', { name: /Open/ }).first().getAttribute('href'))!);
  expect(paper.headers()['content-type']).toBe('application/pdf');
  await entry
    .getByRole('button', { name: /Accept/ })
    .first()
    .click();
  await expect(admin.getByText('The other documents still need a look.')).toBeVisible();
  await entry.getByRole('button', { name: /Accept/ }).click();
  await expect(admin.getByText(`Dr. Ira ${lastName} is verified and can be booked.`)).toBeVisible();
  await visitor.reload();
  await expect(visitor.locator('.doctor')).toHaveCount(1);
  await doctor.goto('/inbox');
  await expect(doctor.getByText('Your credentials are verified.')).toBeVisible();
  await admin.goto('/admin/people');
  await admin.getByLabel('Search by name or email').fill(lastName);
  await admin.getByRole('button', { name: `Close account of Dr. Ira ${lastName}` }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Close account' }).click();
  await expect(admin.getByText('Account closed.')).toBeVisible();
  await doctor.goto('/practice');
  await expect(doctor.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

const SCREENS: [string | undefined, string[]][] = [
  [undefined, ['/', '/doctors', '/login', '/join', '/join/doctor', '/forgot-password', '/help', '/privacy']],
  [KAVYA, ['/visits', '/urgent', '/records', '/records/conditions', '/records/access', '/inbox', '/account']],
  [ANANYA, ['/practice', '/practice/schedule', '/practice/patients', '/practice/profile']],
  [ADMIN, ['/admin', '/admin/people', '/admin/visits', '/admin/log']],
];
for (const [name, viewport] of [
  ['desktop', { width: 1360, height: 860 }],
  ['phone', { width: 360, height: 740 }],
] as const) {
  test(`accessibility and layout on every screen: ${name}`, async ({ browser }) => {
    test.setTimeout(180_000);
    for (const [who, paths] of SCREENS) {
      const page = await person(browser, who, { viewport, reducedMotion: 'reduce' });
      const doctor = who ? [] : [(await page.goto('/doctors'), await page.locator('.doctor h2 a').first().getAttribute('href'))!];
      if (doctor[0]) doctor.push(doctor[0].replace('/doctors/', '/book/'));
      for (const path of [...paths, ...doctor]) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
        expect(violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, `${path} scrolls sideways`).toBeLessThanOrEqual(0);
      }
    }
  });
}
