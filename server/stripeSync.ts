import {createHmac,timingSafeEqual} from 'node:crypto';
export function verifyStripeSignature(body:Buffer, header:string, secret:string, now=Date.now()) {
 const parts=header.split(',').map(x=>x.split('='));
 const timestamps=parts.filter(x=>x[0]==='t').map(x=>x[1]);
 if(timestamps.length!==1 || !/^\d{1,12}$/.test(timestamps[0]))return false;
 const t=Number(timestamps[0]);
 if(Math.abs(now/1000-t)>300)return false;
 const expected=createHmac('sha256',secret).update(timestamps[0]+'.').update(body).digest();
 return parts.some(([k,v])=>k==='v1' && /^[a-f0-9]{64}$/i.test(v||'') && timingSafeEqual(expected,Buffer.from(v,'hex')));
}
export function sandboxEntitlement(sub:any,price:string,now=Date.now()) {
 if(sub?.livemode!==false || sub.metadata?.environment!=='test' || sub.items?.data?.length!==1)return null;
 const item=sub.items.data[0];
 if(item.price?.id!==price || item.quantity!==1)return null;
 const status=String(sub.status);
 const end=status==='trialing'?sub.trial_end:(item.current_period_end ?? sub.current_period_end);
 const valid=typeof end==='number' && Number.isFinite(end) && end*1000>now;
 return {status:valid && ['trialing','active'].includes(status)?status:'inactive',validUntilMs:valid?end*1000:now,stripeStatus:status};
}
