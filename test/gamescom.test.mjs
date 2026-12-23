import test from 'node:test';
import assert from 'node:assert/strict';
import {createGamescom,defaultPlan,cleanPlan,cleanHotel,hotelComparison,budgetSummary,extractSignals,sources} from '../gamescom.mjs';
import {createStore} from '../storage.mjs';
import {amsterdamDay} from '../logic.mjs';
const date=amsterdamDay(),p={...defaultPlan,budget:1000,hotelTarget:400,guests:2,rooms:1,travel:150,food:100,extras:0,ticketEstimate:80};
const rawHotel={name:'Example hotel',provider:'Example',observed:date,arrival:p.arrival,departure:p.departure,guests:p.guests,rooms:p.rooms,total:350,feesIncluded:true,refundable:'yes',status:'available',conditions:'Breakfast included',url:'https://example.com/hotel'};
const rawTicket={name:'Example day ticket',provider:'Official',observed:date,status:'available',price:40,feesIncluded:true,conditions:'One day',url:'https://example.com/ticket'};
const req=(action='',data)=>new Request('http://localhost/api/gamescom'+(action?'/'+action:''),data===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
test('hotel comparison requires same trip, occupancy and rooms; preserves price history and fee distinction',()=>{
 const h=cleanHotel(rawHotel);
 const rows=[{...h,id:'1',createdAt:'1',total:370},{...h,id:'2',createdAt:'2'},{...h,id:'3',createdAt:'2',feesIncluded:false,total:200},{...h,id:'4',createdAt:'2',rooms:2,total:100},{...h,id:'5',createdAt:'2',refundable:'no',total:360}];
 const compared=hotelComparison(rows,p);assert.equal(compared.length,3);assert.equal(compared[0].id,'2');assert.equal(compared[0].history.length,2);assert.equal(compared[0].perNight,87.5);assert.equal(compared.at(-1).id,'3');
 assert.throws(()=>cleanHotel({...rawHotel,arrival:'2027-08-31'}));assert.throws(()=>cleanPlan({...p,guests:0}));
});
test('budget only uses matching hotel, ticket per person and known category amounts',()=>{
 const t={...rawTicket,id:'t'},h={...rawHotel,id:'h'};
 const b=budgetSummary({...p,ticketId:'t',hotelId:'h'},[t],[h]);assert.equal(b.components.tickets,80);assert.equal(b.total,680);assert.equal(b.remaining,320);assert.equal(b.complete,true);
 const mismatch=budgetSummary({...p,ticketId:'t',hotelId:'h',rooms:2,food:null},[t],[h]);assert.equal(mismatch.components.hotel,null);assert.ok(mismatch.unknown.includes('food'));assert.equal(mismatch.complete,false);
});
test('monitor tracks meaningful changes, ignores script and failed source, avoids duplicate slots',async()=>{
 const store=createStore(':memory:');let stage=0,calls=0;
 const gc=createGamescom(store,async url=>{calls++;if(stage===2)throw Error('offline');return '<html><body>Tickets for private visitors. Buy tickets. X-MAS BOX. Single day tickets. gamescom 2027. hotel booking system. '+(stage===1?'Sold out.':'')+'<script>coming soon</script></body></html>'});
 const s=extractSignals(await (async()=>'<html><body>Tickets for private visitors. Buy tickets.<script>Sold out</script></body></html>')(),sources[0]);assert.ok(!s.signals.includes('sold out'));
 await gc.monitor('day/10:00');assert.equal(calls,4);await gc.monitor('day/10:00');assert.equal(calls,4);
 assert.equal(gc.snapshot().monitor.changes.length,0);
 stage=1;await gc.monitor('day/12:00');assert.ok(gc.snapshot().monitor.changes.length>0);
 const old=gc.snapshot().monitor.records.tickets;stage=2;await gc.monitor('day/20:00');const failed=gc.snapshot().monitor.records.tickets;assert.equal(failed.ok,false);assert.equal(failed.hash,old.hash);assert.equal(failed.verifiedAt,old.verifiedAt);
 store.db.close();
});
test('API persists plan, ticket and hotel observations, notifications and itinerary without changing existing data',async()=>{
 const store=createStore(':memory:');await store.put('smart/claims','[{"title":"Existing"}]');await store.put('upgrade/build.json','{"budget":2500}');
 const gc=createGamescom(store,async()=>{throw Error('no network')});
 const post=async(path,data)=>{const r=await gc.route(req(path,data));assert.equal(r.status,200);return r.json()};
 await post('plan',p);let v=await post('ticket',rawTicket);const ticketId=v.tickets[0].id;
 v=await post('hotel',rawHotel);const hotelId=v.hotels[0].id;
 v=await post('plan',{...p,ticketId,hotelId});assert.equal(v.budget.total,680);
 v=await post('itinerary',{day:p.arrival,time:'12:00',title:'Train',location:'Station',notes:''});const id=v.itinerary[0].id;
 v=await post('itinerary',{id,day:p.arrival,time:'13:00',title:'Train',location:'Station',notes:''});assert.equal(v.itinerary[0].time,'13:00');
 await post('itinerary/delete',{id});assert.equal(gc.snapshot().itinerary.length,0);
 assert.equal((await(await store.get('smart/notifications')).json()).length,2);
 assert.deepEqual(await(await store.get('smart/claims')).json(),[{title:'Existing'}]);assert.equal((await(await store.get('upgrade/build.json')).json()).budget,2500);
 assert.equal((await gc.route(req('hotel',{...rawHotel,total:-10}))).status,400);
 store.db.close();
});
