import { test, expect, type Page } from '@playwright/test';

/**
 * Appointments timeline drag-and-drop E2E: moving a card reassigns the
 * barber / reschedules the appointment through the real backend.
 *
 * Fixtures are created through the API (unique customer per test) so the
 * suite is independent of seeded appointments; the drag itself is a real
 * pointer drag against the dnd-kit board, and the result is verified
 * through the API (barber/time/version), not just pixels.
 */

const E2E_API = 'http://127.0.0.1:18001/api/v1';

async function login(page: Page) {
  await page.goto('/login');
  const username = page.locator('input[autocomplete="username"]');
  await expect(username).toBeVisible({ timeout: 15000 });
  await username.fill('admin');
  await page.locator('input[autocomplete="current-password"]').fill('TestAdmin123');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((url) => !url.pathname.includes('login'), {
    timeout: 25000,
  });
}

function tomorrow(): string {
  const d = new Date(Date.now() + 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface Fixture {
  appointmentId: number;
  barberIds: number[];
  date: string;
  customerName: string;
  startTime: string;
  targetTime: string;
}

/** 24h "13:00" -> the 12-hour slot-label fragment used in aria-labels ("1:00"). */
function slotLabelFragment(time24: string): string {
  const [h, m] = time24.split(':').map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')}`;
}

async function createAppointment(
  page: Page,
  mode: 'reassign' | 'reschedule',
): Promise<Fixture> {
  const date = tomorrow();
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const customerName = `Drag${stamp.slice(-6)}`;
  const phone = `0109${stamp.slice(-7)}`;
  // The session cookie is httpOnly: read it from the Playwright context and
  // hand it to the page for the Bearer header.
  const token =
    (await page.context().cookies()).find(
      (cookie) => cookie.name === 'salonpro_access',
    )?.value ?? '';
  const fixture = await page.evaluate(
    async ({ apiBase, date, mode, customerName, phone, token }) => {
      const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      };
      const j = async (method: string, path: string, body?: unknown) => {
        const res = await fetch(`${apiBase}${path}`, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, json: (await res.json().catch(() => null)) as never };
      };
      const barbers = (await j('GET', '/barbers')).json as Array<{ id: number }>;
      const services = (await j('GET', '/services?limit=100')).json as Array<{
        id: number;
        duration_minutes?: number;
      }>;
      const existing = (await j(
        'GET',
        `/appointments?date_filter=custom&start_date=${date}&end_date=${date}&limit=1000`,
      )).json as Array<{
        barber_id: number;
        appointment_time: string;
        total_estimated_duration_minutes?: number;
        status: string;
      }>;

      const toMin = (t: string) => {
        const [h, m] = t.split(':').map(Number);
        return h * 60 + m;
      };
      const toHHMM = (min: number) =>
        `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
      const released = new Set(['cancelled', 'auto_cancelled', 'no_show']);
      const duration = services[0].duration_minutes || 30;
      const targetBarberId = mode === 'reassign' ? barbers[1].id : barbers[0].id;
      const targetOffset = mode === 'reassign' ? 0 : 60;

      const isFree = (barberId: number, start: number) => {
        const end = start + duration;
        return !existing.some((a) => {
          if (a.barber_id !== barberId || released.has(a.status)) return false;
          const aStart = toMin(a.appointment_time);
          const aEnd = aStart + (a.total_estimated_duration_minutes || 30);
          return start < aEnd && end > aStart;
        });
      };

      // First 30-minute slot (from 10:00) free on the source barber and on
      // the drag target — keeps the spec rerunnable on a reused server.
      let startMin = -1;
      for (let t = 10 * 60; t <= 20 * 60; t += 30) {
        if (isFree(barbers[0].id, t) && isFree(targetBarberId, t + targetOffset)) {
          startMin = t;
          break;
        }
      }
      if (startMin < 0) throw new Error('no free fixture slot tomorrow');

      const cust = (await j('POST', '/customers', {
        first_name: customerName,
        last_name: 'عميل',
        phone,
      })).json as { customer_id?: number; id?: number };
      const appt = await j('POST', '/appointments', {
        customer_id: cust.customer_id ?? cust.id,
        barber_id: barbers[0].id,
        appointment_date: date,
        appointment_time: toHHMM(startMin),
        services: [{ service_id: services[0].id, quantity: 1 }],
      });
      const payload = appt.json as { id?: number; barber_id?: number };
      if (appt.status !== 201 || !payload.id) {
        throw new Error(`fixture create failed: ${appt.status} ${JSON.stringify(payload)}`);
      }
      return {
        appointmentId: payload.id,
        barberIds: barbers.slice(0, 2).map((b) => b.id),
        startTime: toHHMM(startMin),
        targetTime: toHHMM(startMin + targetOffset),
      };
    },
    { apiBase: E2E_API, date, mode, customerName, phone, token },
  );
  return { ...fixture, date, customerName };
}

async function openTimelineAt(page: Page, date: string, barber2Id: number) {
  await page.goto('/appointments?view=timeline');
  const dateInput = page.locator('input[type="date"]').first();
  await dateInput.waitFor({ state: 'attached', timeout: 30000 });
  await dateInput.fill(date);
  // Slot cells only exist once the day board has mounted with barbers.
  await page.waitForFunction(
    (barberId) =>
      [...document.querySelectorAll('[role="gridcell"]')].some((el) =>
        (el.getAttribute('aria-label') || '').includes(`موظف رقم ${barberId}`),
      ),
    barber2Id,
    { timeout: 30000 },
  );
}

async function dragCardToSlot(
  page: Page,
  customerName: string,
  targetBarberId: number,
  targetTime: string,
) {
  const src = page.getByRole('button', { name: new RegExp(customerName) }).first();
  await src.scrollIntoViewIfNeeded();
  await src.waitFor({ state: 'visible', timeout: 30000 });

  const targetHandle = await page.evaluateHandle(
    ({ barberId, time }) => {
      const timeRe = new RegExp(`(^|\\s)${time}(\\s|$)`);
      const cells = [...document.querySelectorAll('[role="gridcell"]')];
      return (
        cells.find((el) => {
          const label = el.getAttribute('aria-label') || '';
          return label.includes(`موظف رقم ${barberId}`) && timeRe.test(label);
        }) || null
      );
    },
    { barberId: targetBarberId, time: targetTime },
  );
  const target = targetHandle.asElement();
  if (!target) throw new Error(`slot cell for barber ${targetBarberId} at ${targetTime} not found`);
  // Centre the target in its scroll container: scrollIntoViewIfNeeded parks
  // it at the container edge, where dnd-kit's autoscroll then shifts cells
  // mid-drag and the drop lands a slot late.
  await target.evaluate((el) =>
    el.scrollIntoView({ block: 'center', inline: 'center' }),
  );
  // Let any scroll settle before measuring, or the drag targets stale rects.
  await page.waitForTimeout(800);

  const srcBox = await src.boundingBox();
  const tgtBox = await target.boundingBox();
  if (!srcBox || !tgtBox) throw new Error('drag source/target has no bounding box');

  await page.mouse.move(srcBox.x + srcBox.width / 2, srcBox.y + srcBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(tgtBox.x + tgtBox.width / 2, tgtBox.y + tgtBox.height / 2, {
    steps: 40,
  });
  await page.waitForTimeout(500);
  await page.mouse.up();
}

async function fetchAppointment(page: Page, appointmentId: number) {
  const token =
    (await page.context().cookies()).find(
      (cookie) => cookie.name === 'salonpro_access',
    )?.value ?? '';
  return page.evaluate(
    async ({ apiBase, appointmentId, token }) => {
      const res = await fetch(`${apiBase}/appointments/${appointmentId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.json() as Promise<{
        barber_id: number;
        appointment_time: string;
        version: number;
      }>;
    },
    { apiBase: E2E_API, appointmentId, token },
  );
}

test('dragging a card to another barber reassigns it at the same time', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await login(page);
  const fixture = await createAppointment(page, 'reassign');
  await openTimelineAt(page, fixture.date, fixture.barberIds[1]);

  await dragCardToSlot(
    page,
    fixture.customerName,
    fixture.barberIds[1],
    slotLabelFragment(fixture.targetTime),
  );

  await expect
    .poll(() => fetchAppointment(page, fixture.appointmentId), { timeout: 20000 })
    .toMatchObject({ barber_id: fixture.barberIds[1] });
  const after = await fetchAppointment(page, fixture.appointmentId);
  expect(after.appointment_time.startsWith(fixture.startTime)).toBeTruthy();
  expect(after.version).toBe(2);
});

test('dragging a card to a later slot reschedules it', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await login(page);
  const fixture = await createAppointment(page, 'reschedule');
  await openTimelineAt(page, fixture.date, fixture.barberIds[1]);

  await dragCardToSlot(
    page,
    fixture.customerName,
    fixture.barberIds[0],
    slotLabelFragment(fixture.targetTime),
  );

  await expect
    .poll(
      async () =>
        (await fetchAppointment(page, fixture.appointmentId)).appointment_time.startsWith(
          fixture.targetTime,
        ),
      { timeout: 20000 },
    )
    .toBeTruthy();
  const after = await fetchAppointment(page, fixture.appointmentId);
  expect(after.barber_id).toBe(fixture.barberIds[0]);
  expect(after.version).toBe(2);
});
