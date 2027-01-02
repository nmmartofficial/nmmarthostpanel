import test from 'node:test';
import assert from 'node:assert/strict';
import {studioToolDestination,visibleStudioTools} from './studioToolNavigation.js';

test('overlapping editors are removed from the main menu',()=>{
  assert.deepEqual(visibleStudioTools(['Android display','Home artwork','Image shapes','Home appearance']),
    ['Android display','Home appearance']);
});
test('shortcuts open the shared editor at the requested tab',()=>{
  assert.deepEqual(studioToolDestination('Home artwork'),{section:'Android display',focus:{tab:'sections',section:'home'}});
  assert.deepEqual(studioToolDestination('Image shapes'),{section:'Android display',focus:{tab:'cards'}});
  assert.deepEqual(studioToolDestination('Android header'),{section:'Android display',focus:{tab:'header'}});
  assert.deepEqual(studioToolDestination('Home appearance'),{section:'Home appearance',focus:null});
});
