// No fetch handler and no offline cache: private dashboard data is never cached by this worker.
self.addEventListener('push',event=>{
 let p={};try{p=event.data?.json()||{}}catch{}
 const title=typeof p.title==='string'?p.title.slice(0,180):'Petrov Gaming';
 const body=typeof p.body==='string'?p.body.slice(0,220):'Nieuwe melding';
 event.waitUntil(self.registration.showNotification(title,{body,tag:typeof p.tag==='string'?p.tag.slice(0,64):'petrov',data:{path:'/#notifications'}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const target=new URL('/#notifications',self.location.origin).href;
  const clients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of clients){if(new URL(client.url).origin===self.location.origin){await client.navigate(target);return client.focus()}}
  return self.clients.openWindow(target);
 })());
});
