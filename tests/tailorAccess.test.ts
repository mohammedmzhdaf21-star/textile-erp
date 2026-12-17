import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canAccessRoute } from '../frontend/src/lib/dashboardSettings';

describe('canAccessRoute tailor section', () => {
  const employee = {
    role: 'EMPLOYEE',
    email: 'worker@shop.test',
    allowedSections: ['sales', 'taskEmployee', 'dailySales', 'historySales'] as const,
  };

  it('hides the tailor page until that choice is turned on', () => {
    assert.equal(canAccessRoute(employee, '/tailors'), false);
    assert.equal(canAccessRoute({ role: 'EMPLOYEE', email: employee.email }, '/tailors'), false);
    assert.equal(
      canAccessRoute({ ...employee, allowedSections: [...employee.allowedSections, 'tailors'] }, '/tailors'),
      true
    );
    assert.equal(canAccessRoute({ role: 'ADMIN', email: 'admin@shop.test' }, '/tailors'), true);
    assert.equal(canAccessRoute({ role: 'MANAGER', email: 'manager@shop.test' }, '/tailors'), true);
    assert.equal(canAccessRoute(employee, '/sales'), true);
  });
});
