import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  roleCanManageAccounts,
  roleHasFullAccess,
  roleRequiresSignInApproval,
  roleSatisfies,
} from '../src/lib/employeeSections';
import { canEditInventoryStock } from '../src/lib/inventoryAccess';
import { canAccessAdminRoute, canAccessRoute } from '../frontend/src/lib/dashboardSettings';

describe('owner and tailor account roles', () => {
  it('lets an owner keep account powers and see only the chosen pages', () => {
    assert.equal(roleHasFullAccess('OWNER'), true);
    assert.equal(roleCanManageAccounts('OWNER'), true);
    assert.equal(roleSatisfies('OWNER', ['ADMIN']), true);
    assert.equal(roleSatisfies('OWNER', ['ADMIN', 'MANAGER']), true);
    assert.equal(canEditInventoryStock('OWNER', false), true);
    assert.equal(canAccessRoute({ role: 'OWNER', email: 'owner@shop.test' }, '/tailors'), true);
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard', 'sales'] },
        '/sales'
      ),
      true
    );
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard', 'sales'] },
        '/tailors'
      ),
      false
    );
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard', 'sales'] },
        '/employee-accounts'
      ),
      false
    );
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard', 'sales'] },
        '/sales/sale-123'
      ),
      true
    );
    assert.equal(
      canAccessRoute(
        {
          role: 'OWNER',
          email: 'owner@shop.test',
          allowedSections: ['dashboard', 'commissionPayouts'],
        },
        '/sales/sale-123'
      ),
      true
    );
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard', 'historySales'] },
        '/sales/daily'
      ),
      false
    );
    assert.equal(
      canAccessRoute(
        { role: 'OWNER', email: 'owner@shop.test', allowedSections: ['dashboard'] },
        '/sales/sale-123'
      ),
      false
    );
    assert.equal(
      canAccessRoute(
        {
          role: 'OWNER',
          email: 'owner@shop.test',
          allowedSections: ['dashboard', 'activityHistory'],
        },
        '/activity-history/entry-123'
      ),
      true
    );
    assert.equal(
      canAccessAdminRoute(
        { role: 'OWNER', allowedSections: ['dashboard', 'attendanceCheckIn'] },
        '/attendance/photos'
      ),
      true
    );
    assert.equal(
      canAccessAdminRoute({ role: 'ADMIN' }, '/attendance/photos'),
      true
    );
    assert.equal(
      canAccessAdminRoute(
        { role: 'EMPLOYEE', allowedSections: ['dashboard', 'attendanceCheckIn'] },
        '/attendance/photos'
      ),
      false
    );
    assert.equal(
      canAccessRoute(
        { role: 'EMPLOYEE', email: 'worker@shop.test', allowedSections: ['dashboard', 'attendanceCheckIn'] },
        '/attendance/check-in'
      ),
      true
    );
  });

  it('treats a tailor like a staff account that needs device approval', () => {
    assert.equal(roleHasFullAccess('TAILOR'), false);
    assert.equal(roleRequiresSignInApproval('TAILOR'), true);
    assert.equal(roleSatisfies('TAILOR', ['EMPLOYEE']), true);
    assert.equal(roleSatisfies('TAILOR', ['ADMIN', 'MANAGER']), false);
    assert.equal(canEditInventoryStock('TAILOR', false), false);
    assert.equal(
      canAccessRoute(
        { role: 'TAILOR', email: 'tailor@shop.test', allowedSections: ['dashboard', 'tailors'] },
        '/tailors'
      ),
      true
    );
  });
});
