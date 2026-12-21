import {describe,it,expect} from 'vitest';
import {parseReceiveInput} from '../src/lib/receive-input';
describe('receive input',()=>{
 it('code',()=>expect(parseReceiveInput(' abc234 ')).toEqual({kind:'code',code:'ABC234'}));
 it('code link',()=>expect(parseReceiveInput('https://drop.zcurv.com/s/ABC234')).toEqual({kind:'code',code:'ABC234'}));
 it('query link',()=>expect(parseReceiveInput('https://drop.zcurv.com/?c=ABC234')).toEqual({kind:'code',code:'ABC234'}));
 it('direct link',()=>expect(parseReceiveInput('https://drop.zcurv.com/r/ABC234#secret').kind).toBe('direct-link'));
 it('invalid',()=>expect(parseReceiveInput('hello').kind).toBe('invalid'));
});
