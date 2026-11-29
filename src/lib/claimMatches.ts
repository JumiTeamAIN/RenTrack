import type { GuestClaimReport, LostFoundItem } from '../types';

const STOP = new Set(['a','an','the','of','and','or','in','on','at','to','my','i','it','is','was','lost','found','item','guest','room','pair','with','some','unknown','missing','left']);
function tokens(value: string): string[] {
  return [...new Set(value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]+/g)?.filter(t => t.length > 2 && !STOP.has(t)).map(t => {
    if (['sunglasses','sunglass','sunnies','eyewear','eyeglasses','glasses','spectacles'].includes(t)) return 'eyewear';
    if (['cellphone','smartphone','phones','phone','mobile'].includes(t)) return 'phone';
    if (['earbuds','earphones','headphones','headset','airpods'].includes(t)) return 'headphones';
    if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) return t.slice(0,-1);
    return t;
  }) ?? [])];
}
export function canReviewClaim(claim: GuestClaimReport): boolean {
  return ['Open','Potential Match'].includes(claim.claimStatus) && !claim.linkedItemId;
}
export function isAvailableClaimItem(item: LostFoundItem, hotelId: string): boolean {
  return item.hotelId === hotelId && !item.linkedClaimId && ['Unclaimed','Potential Match','Transferred'].includes(item.status);
}
export function rankClaimMatches(claim: GuestClaimReport, items: LostFoundItem[], hotelId: string) {
  if (claim.hotelId !== hotelId || !canReviewClaim(claim)) return [];
  const query = tokens(claim.itemDescription + ' ' + (claim.additionalCharacteristics ?? ''));
  const loc = (claim.suspectedLocation ?? '').trim().toLowerCase();
  const room = /^(?:guest\s+room\s*|room\s*|rm\.?\s*|#\s*)?([a-z]?\d{1,8}[a-z]?(?:-\d{1,4}[a-z]?)?)$/i.exec(loc)?.[1];
  return items.filter(item => isAvailableClaimItem(item, hotelId)).flatMap(item => {
    const kind = tokens(item.itemType + ' ' + item.category);
    const details = tokens([item.description,item.color,item.brand,item.distinguishingCharacteristics,...(item.keywords ?? [])].filter(Boolean).join(' '));
    const typeHits = query.filter(t => kind.includes(t));
    const detailHits = query.filter(t => !kind.includes(t) && details.includes(t));
    if (!typeHits.length && !detailHits.length) return [];
    const reasons: string[] = [];
    if (typeHits.length) reasons.push('Similar item type');
    if (detailHits.length) reasons.push('Similar descriptive details');
    let score = typeHits.length * 5 + detailHits.length * 2;
    if (loc && ((room && item.roomNumber?.toLowerCase() === room) || (!room && loc === item.locationFound.toLowerCase()))) {
      reasons.push('Same reported location'); score += 3;
    }
    const dateDelta = (Date.parse(item.dateFound) - Date.parse(claim.approximateDateLost))/86400000;
    if (Number.isFinite(dateDelta) && dateDelta >= 0 && dateDelta <= 3) { score += 2; reasons.push('Found close to reported loss date'); }
    else if (Number.isFinite(dateDelta) && dateDelta < 0) { score -= 2; reasons.push('Found before reported date — verify dates'); }
    return [{item,score,reasons}];
  }).sort((a,b) => b.score-a.score || b.item.dateFound.localeCompare(a.item.dateFound) || a.item.id.localeCompare(b.item.id)).slice(0,10);
}
