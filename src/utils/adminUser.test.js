import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeAdminUserProfile, verifiedAdmin, matchesAdminStore, getAdminUserLookupValue } from './adminUser.js';

test('normalizes admin user profiles from the username field', () => {
  const user = normalizeAdminUserProfile({
    id: 1,
    username: 'nmmmart07@gmail.com',
    role: 'super_admin'
  }, 'fallback@example.com');

  assert.equal(user.email, 'nmmmart07@gmail.com');
  assert.equal(user.username, 'nmmmart07@gmail.com');
  assert.equal(user.role, 'super_admin');
});

test('uses username as the lookup value for admin users', () => {
  assert.equal(getAdminUserLookupValue('nmmmart07@gmail.com'), 'nmmmart07@gmail.com');
});

test('requires an active linked admin and matching store',()=>{
  const session={id:'auth',email:'test@example.invalid'};
  const row={id:5,auth_user_id:'auth',tenant_id:1,company_code:'A',role:'admin',status:'active',is_active:true};
  for(const invalid of [null,{...row,auth_user_id:'other'},{...row,is_active:false},{...row,status:'disabled'},{...row,role:''}])
    assert.equal(verifiedAdmin(invalid,session),null);
  const admin=verifiedAdmin(row,session);
  assert.equal(admin.role,'admin');
  assert.ok(matchesAdminStore(admin,{id:1,company_code:'A'}));
  assert.ok(!matchesAdminStore(admin,{id:2,company_code:'A'}));
  assert.ok(!matchesAdminStore(admin,{id:1,company_code:'A',status:'suspended'}));
});

import {roleForAdmin} from '../dbSchema.js';
test('missing and unknown roles do not inherit administrator access',()=>{
  for(const name of [undefined,'','random']) assert.deepEqual(roleForAdmin(name).allowedTabs,[]);
  assert.deepEqual(roleForAdmin('super_admin').allowedTabs,['*']);
  assert.ok(!roleForAdmin('admin').allowedTabs.includes('CompanyManagement'));
  assert.deepEqual(roleForAdmin('cashier').allowedTabs,['POS']);
});
