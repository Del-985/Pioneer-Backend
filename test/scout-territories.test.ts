import test from 'node:test';import assert from 'node:assert/strict';import {validBoundary} from '../src/modules/scout/territory-domain.js';
const p=[{latitude:41.6,longitude:-83.6},{latitude:41.6,longitude:-83.5},{latitude:41.7,longitude:-83.5},{latitude:41.7,longitude:-83.6}];
test('territory geometry rejects duplicate, intersecting and degenerate vertices',()=>{assert.equal(validBoundary(p),true);assert.equal(validBoundary([p[0]!,p[2]!,p[1]!,p[3]!]),false);assert.equal(validBoundary([p[0]!,p[1]!,p[0]!]),false);assert.equal(validBoundary(p.slice(0,2)),false);});
