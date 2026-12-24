import assert from 'node:assert/strict';
import test from 'node:test';
import {adminReportCsv} from './adminReportCsv.js';
test('CSV quotes fields, neutralizes spreadsheet formula text and preserves real negative stock numbers',()=>{
  assert.equal(adminReportCsv(['Name','Stock'],[[' =1+1',-3],['A, "B"',0],['+91 8190000000',null]]),
    '"Name","Stock"\r\n"\' =1+1","-3"\r\n"A, ""B""","0"\r\n"\'+91 8190000000",""');
});
