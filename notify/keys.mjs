import {createECDH} from 'node:crypto';
const e=createECDH('prime256v1');e.generateKeys();
console.log('VAPID_PUBLIC_KEY='+e.getPublicKey().toString('base64url'));
console.log('VAPID_PRIVATE_KEY='+Buffer.concat([Buffer.alloc(32-e.getPrivateKey().length),e.getPrivateKey()]).toString('base64url'));
