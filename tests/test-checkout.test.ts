import test from 'node:test';
import assert from 'node:assert/strict';
import {testCheckoutConfig,checkoutParams} from '../server/testCheckout.ts';
const env={RENTRACK_TEST_CHECKOUT_ENABLED:'true',STRIPE_TEST_SECRET_KEY:'sk_test_example',STRIPE_TEST_PRICE_ID:'price_example',RENTRACK_BILLING_RETURN_ORIGIN:'https://example.com'};
test('disabled by default',()=>assert.equal(testCheckoutConfig({}),null));
test('live secret rejected',()=>assert.equal(testCheckoutConfig({...env,STRIPE_TEST_SECRET_KEY:'sk_live_example'}),null));
test('unsafe return origins rejected',()=>{for(const origin of ['http://example.com','https://example.com/path','https://user@example.com'])assert.equal(testCheckoutConfig({...env,RENTRACK_BILLING_RETURN_ORIGIN:origin}),null)});
test('server selects subscription price, identity and trial',()=>{const config=testCheckoutConfig(env);assert.ok(config);const p=checkoutParams(config,'uid123','qa@example.com');assert.equal(p.get('mode'),'subscription');assert.equal(p.get('line_items[0][price]'),'price_example');assert.equal(p.get('subscription_data[trial_period_days]'),'14');assert.equal(p.get('client_reference_id'),'uid123');assert.equal(p.get('success_url'),'https://example.com/?billing_test=complete');});
