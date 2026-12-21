import { realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createLocalStore } from '../../src/store/local.store.js';

export const adminJourneyPharmacies = Object.freeze({
  desktop: { id: 'pw_admin_pharmacy_desktop', name: 'Browser Fixture Pharmacy Desktop' },
  tablet: { id: 'pw_admin_pharmacy_tablet', name: 'Browser Fixture Pharmacy Tablet' },
  mobile: { id: 'pw_admin_pharmacy_mobile', name: 'Browser Fixture Pharmacy Mobile' },
});

// Called only by the Playwright temp-API bootstrap, after the normal demo seed.
// The canonical pending records are independent per project; no real account,
// active order, locations, emails, or phone numbers are injected or changed.
export async function seedAdminJourneyPharmacies(directory) {
  const resolved = realpathSync(directory);
  if (dirname(resolved) !== realpathSync(tmpdir()) || !basename(resolved).startsWith('onemed-playwright-')) {
    throw new Error('Admin browser fixtures require an isolated Playwright directory');
  }
  const store = createLocalStore({ dataDir: resolved });
  for (const fixture of Object.values(adminJourneyPharmacies)) {
    if (await store.get('pharmacies', fixture.id)) throw new Error('Admin browser fixture ID collision');
    await store.set('pharmacies', fixture.id, {
      ...fixture,
      institutionId: fixture.id,
      organizationType: 'pharmacy',
      organizationStatus: 'pending',
      status: 'pending',
      active: false,
      verified: false,
      city: 'Synthetic browser city',
      address: 'Synthetic browser address',
      hours: '24/7',
      permissionFlags: { manageStaff: false },
      limits: { maxStaff: 5 },
      createdAt: new Date(),
    });
  }
}
