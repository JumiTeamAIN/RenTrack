// Pure, server-owned accounting foundation. No production calls or billing enforcement yet.
import {DEFAULT_ALLOWANCES,validAllowance,type Plan} from './creditPlans.ts';
export {DEFAULT_ALLOWANCES as PLAN_ALLOWANCES,type Plan} from './creditPlans.ts';
const PLAN_ALLOWANCES=DEFAULT_ALLOWANCES;
export type CreditState = {month:string; plan:Plan; included:number; purchased:number; pending:number; allowance?:number};
export type Reservation = {month:string; included:number; purchased:number; status:'reserved'|'committed'|'released'};
const MAX = 100000000;
function integer(n:number){if(!Number.isSafeInteger(n)||n<0||n>MAX)throw Error('Invalid credit quantity');return n;}
export function utcMonth(now:Date):string {return now.toISOString().slice(0,7);}
function validateMonth(month:string){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Invalid month');}
function validate(s:CreditState){validateMonth(s.month);if(!Object.hasOwn(PLAN_ALLOWANCES,s.plan))throw Error('Invalid plan');integer(s.included);integer(s.purchased);integer(s.pending);if(!validAllowance(s.allowance??PLAN_ALLOWANCES[s.plan])||s.included>(s.allowance??PLAN_ALLOWANCES[s.plan]))throw Error('Invalid allowance');}
export function newCreditState(plan:Plan,month:string,allowance:number=PLAN_ALLOWANCES[plan]):CreditState {
 if(!Object.hasOwn(PLAN_ALLOWANCES,plan))throw Error('Invalid plan');
 const s={month,plan,included:allowance,purchased:0,pending:0,allowance};validate(s);return s;
}
// The plan is trusted configuration, not a caller-supplied upgrade. Plan changes require separate policy.
export function advanceMonth(state:CreditState,month:string,nextPlan:Plan=state.plan,nextAllowance:number=PLAN_ALLOWANCES[nextPlan]):CreditState {
 validate(state);validateMonth(month);if(month<state.month)throw Error('Cannot rewind credit period');
 if(!Object.hasOwn(PLAN_ALLOWANCES,nextPlan)||!validAllowance(nextAllowance))throw Error('Invalid next allowance');
 // Snapshot the current month's allowance and plan; changes apply at the next UTC month.
 return month===state.month?{...state,allowance:state.allowance??PLAN_ALLOWANCES[state.plan]}:{...state,month,plan:nextPlan,allowance:nextAllowance,included:nextAllowance};
}
// Use only inside a trusted transaction with a unique, persisted payment/event identifier.
export function grantPurchased(state:CreditState,quantity:number):CreditState {
 validate(state);integer(quantity);if(!quantity)throw Error('Empty grant');
 return {...state,purchased:integer(state.purchased+quantity)};
}
// Reserve before provider call; consume monthly allowance before purchased balance.
export function reserve(state:CreditState,quantity=1):{state:CreditState;reservation:Reservation} {
 validate(state);integer(quantity);if(!quantity)throw Error('Empty reservation');
 if(state.included+state.purchased<quantity)throw Error('Insufficient credits');
 const included=Math.min(state.included,quantity),purchased=quantity-included;
 return {state:{...state,included:state.included-included,purchased:state.purchased-purchased,pending:integer(state.pending+quantity)},reservation:{month:state.month,included,purchased,status:'reserved'}};
}
// Transaction must read persisted reservation and write both documents atomically.
// Repeated settlement of an already terminal reservation is a no-op.
export function settle(state:CreditState,reservation:Reservation,success:boolean):{state:CreditState;reservation:Reservation} {
 validate(state);validateMonth(reservation.month);integer(reservation.included);integer(reservation.purchased);
 if(!['reserved','committed','released'].includes(reservation.status))throw Error('Invalid reservation');
 if(reservation.month>state.month)throw Error('Future reservation');
 if(reservation.status!=='reserved')return {state:{...state},reservation:{...reservation}};
 const quantity=integer(reservation.included+reservation.purchased);
 if(!quantity||quantity>state.pending)throw Error('Invalid pending balance');
 const next={...state,pending:state.pending-quantity};
 if(!success){
  // Expired complimentary credits never roll into a new month.
  if(reservation.month===state.month)next.included=integer(next.included+reservation.included);
  next.purchased=integer(next.purchased+reservation.purchased);
 }
 validate(next);
 return {state:next,reservation:{...reservation,status:success?'committed':'released'}};
}
