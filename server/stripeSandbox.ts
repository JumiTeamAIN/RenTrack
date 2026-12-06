// Separate test-only catalog; no live entitlement or credit fulfillment.
export type Offer='professional'|'credits100';
export type SandboxConfig={key:string;account:string;origin:string;prices:Record<Offer,string>;amounts:Record<Offer,number>};
export function sandboxConfig(env:Record<string,string|undefined>):SandboxConfig|null{
 if(env.RENTRACK_STRIPE_SANDBOX_ENABLED!=='true'||env.RENTRACK_TEST_CHECKOUT_ENABLED==='true')return null;
 const key=env.RENTRACK_SANDBOX_SECRET_KEY||'',account=env.RENTRACK_SANDBOX_ACCOUNT_ID||'',origin=env.RENTRACK_SANDBOX_RETURN_ORIGIN||'';
 const professional=env.RENTRACK_SANDBOX_PRO_PRICE||'',credits100=env.RENTRACK_SANDBOX_PACK_PRICE||'';
 const pack=env.RENTRACK_SANDBOX_PACK_CENTS||'';
 if(!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key)||!/^acct_[A-Za-z0-9]+$/.test(account)||![professional,credits100].every(p=>/^price_[A-Za-z0-9]+$/.test(p))||professional===credits100||!/^\d{1,6}$/.test(pack)||Number(pack)<50)return null;
 try{const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password)return null;}catch{return null;}
 return {key,account,origin,prices:{professional,credits100},amounts:{professional:4900,credits100:Number(pack)}};
}
export function validatePrice(p:any,c:SandboxConfig,offer:Offer):boolean{
 return p?.id===c.prices[offer]&&p.livemode===false&&p.active===true&&p.currency==='usd'&&p.unit_amount===c.amounts[offer]&&p.billing_scheme==='per_unit'&&p.metadata?.app==='rentrack'&&p.metadata?.environment==='sandbox'&&p.metadata?.offer===offer&&(offer==='professional'?p.type==='recurring'&&p.recurring?.interval==='month'&&p.recurring?.interval_count===1&&p.recurring?.usage_type==='licensed':p.type==='one_time'&&!p.recurring);
}
export function sandboxParams(c:SandboxConfig,offer:Offer,orderId:string,customer:string){
 const p=new URLSearchParams({mode:offer==='professional'?'subscription':'payment',customer,client_reference_id:orderId,'line_items[0][price]':c.prices[offer],'line_items[0][quantity]':'1',success_url:c.origin+'/?rentrack_sandbox=complete',cancel_url:c.origin+'/?rentrack_sandbox=cancelled'});
 for(const [k,v] of Object.entries({app:'rentrack',environment:'sandbox',offer,order_id:orderId})){
  p.set('metadata['+k+']',v);
  p.set((offer==='professional'?'subscription_data':'payment_intent_data')+'[metadata]['+k+']',v);
 }
 return p;
}
export async function stripeRequest(c:SandboxConfig,path:string,body?:URLSearchParams,idempotency?:string,transport:typeof fetch=fetch){
 const headers:Record<string,string>={Authorization:'Bearer '+c.key};
 if(body)headers['Content-Type']='application/x-www-form-urlencoded';
 if(idempotency)headers['Idempotency-Key']=idempotency;
 const response=await transport('https://api.stripe.com/v1/'+path,{method:body?'POST':'GET',headers,body,signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error('Sandbox Stripe request failed');
 return response.json();
}
export async function verifySandboxCatalog(c:SandboxConfig,transport:typeof fetch=fetch){
 const account=await stripeRequest(c,'account',undefined,undefined,transport);
 if(account?.id!==c.account)throw Error('Unexpected Stripe account');
 for(const offer of ['professional','credits100'] as const){
  const p=await stripeRequest(c,'prices/'+c.prices[offer],undefined,undefined,transport);
  if(!validatePrice(p,c,offer))throw Error('Unexpected sandbox price');
 }
}
export async function sandboxCheckout(c:SandboxConfig,offer:Offer,orderId:string,customer:string,transport:typeof fetch=fetch){
 await verifySandboxCatalog(c,transport);
 if(!/^cus_[A-Za-z0-9]+$/.test(customer))throw Error('Invalid customer mapping');
 const current=await stripeRequest(c,'customers/'+customer,undefined,undefined,transport);
 if(current?.id!==customer||current.livemode!==false||current.metadata?.app!=='rentrack'||current.metadata?.environment!=='sandbox')throw Error('Unexpected sandbox customer');
 const session=await stripeRequest(c,'checkout/sessions',sandboxParams(c,offer,orderId,customer),'rentrack-sandbox-order-'+orderId,transport);
 if(session?.livemode!==false||!/^cs_test_[A-Za-z0-9_]+$/.test(session.id)||session.customer!==customer||session.client_reference_id!==orderId||session.mode!==(offer==='professional'?'subscription':'payment')||typeof session.url!=='string')throw Error('Invalid sandbox checkout');
 const url=new URL(session.url);
 if(url.protocol!=='https:'||url.host!=='checkout.stripe.com'||url.username||url.password)throw Error('Unexpected checkout URL');
 return {id:session.id,url:url.href};
}
