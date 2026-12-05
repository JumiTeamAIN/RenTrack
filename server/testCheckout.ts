// Test-only Stripe Checkout transport. No payment or redirect grants application access.
export function testCheckoutConfig(env: Record<string,string|undefined>) {
 const key=env.STRIPE_TEST_SECRET_KEY?.trim() || '';
 const price=env.STRIPE_TEST_PRICE_ID?.trim() || '';
 const origin=env.RENTRACK_BILLING_RETURN_ORIGIN?.trim() || '';
 if(env.RENTRACK_TEST_CHECKOUT_ENABLED!=='true' || !/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key) || !/^price_[A-Za-z0-9]+$/.test(price)) return null;
 try {const u=new URL(origin);if(u.protocol!=='https:' || u.origin!==origin || u.username || u.password)return null;}catch{return null;}
 return {key,price,origin};
}
export function checkoutParams(config:{price:string;origin:string},uid:string,email:string) {
 return new URLSearchParams({mode:'subscription','line_items[0][price]':config.price,'line_items[0][quantity]':'1','subscription_data[trial_period_days]':'14','subscription_data[metadata][rentrack_uid]':uid,'subscription_data[metadata][environment]':'test','metadata[rentrack_uid]':uid,client_reference_id:uid,customer_email:email,success_url:config.origin+'/?billing_test=complete',cancel_url:config.origin+'/?billing_test=cancelled'});
}
export async function createTestCheckout(config:NonNullable<ReturnType<typeof testCheckoutConfig>>,uid:string,email:string,attempt:string) {
 const headers={Authorization:'Bearer '+config.key,'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'rentrack-test-'+uid+'-'+attempt};
 const priceResponse=await fetch('https://api.stripe.com/v1/prices/'+config.price,{headers:{Authorization:headers.Authorization},signal:AbortSignal.timeout(10000)});
 if(!priceResponse.ok)throw new Error('Test price unavailable');
 const p=await priceResponse.json();
 if(p.livemode!==false || p.active!==true || p.currency!=='usd' || p.unit_amount!==4900 || p.recurring?.interval!=='month' || p.recurring?.interval_count!==1)throw new Error('Expected active test USD 49 monthly price');
 const response=await fetch('https://api.stripe.com/v1/checkout/sessions',{method:'POST',headers,body:checkoutParams(config,uid,email),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error('Test checkout unavailable');
 const session=await response.json();
 if(session.livemode!==false || typeof session.url!=='string')throw new Error('Invalid test session');
 const url=new URL(session.url);
 if(url.protocol!=='https:' || url.hostname!=='checkout.stripe.com')throw new Error('Unexpected checkout host');
 return url.href;
}
