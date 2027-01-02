import test from 'node:test';
import assert from 'node:assert/strict';
import {readRateTiers} from './posRateMappingRepository.js';

test('rate tiers preserve decimals and skip only entirely blank rows',()=>{
  assert.deepEqual(readRateTiers([{qty:'5',rate:'18.25',discount:'12.5'},{qty:'',rate:'',discount:''},{qty:'1.250',rate:'20',discount:''}]),[
    {qty:1.25,rate:20,discount:0},{qty:5,rate:18.25,discount:12.5}
  ]);
  assert.throws(()=>readRateTiers([{qty:'1',rate:'',discount:'2'}]),/valid rate/);
  assert.throws(()=>readRateTiers([{qty:'0.000',rate:'2'}]),/above zero/);
  assert.throws(()=>readRateTiers([{qty:'1',rate:'2',discount:'100.01'}]),/0 to 100/);
  assert.throws(()=>readRateTiers([{qty:'1',rate:'12.345'}]),/valid rate/);
  assert.throws(()=>readRateTiers([{qty:'1',rate:'2'},{qty:'01.0',rate:'3'}]),/more than once/);
});
