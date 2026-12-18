import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedRoutes} from '../src/routes.ts';
test('support never receives asset-review routes',()=>{
 assert.deepEqual(allowedRoutes(['support']).map(r=>r.path),['/support']);
 assert.equal(allowedRoutes([]).length,0);
});
test('maker cannot navigate to final approval',()=>{
 assert.equal(allowedRoutes(['asset_maker']).some(r=>r.path==='/assets/review'),false);
});
