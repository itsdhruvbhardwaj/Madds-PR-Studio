import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {clientReports,dayAt} from '../backend/client.mjs';

test('Instagram OAuth binds admin, project and username, renews encrypted tokens and disconnects',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 const adapter={exec:s=>db.exec(s),transaction:fn=>fn()};
 for(const method of ['get','run','all'])adapter[method]=(s,...args)=>db.prepare(s)[method](...args);
 const env={IG_APP_ID:'123',IG_APP_SECRET:'test-secret',IG_REDIRECT_URI:'https://client.example/admin',IG_TOKEN_KEY:randomBytes(32).toString('base64')};
 let renewed=false;
 const mock=async(url,opts)=>{
  const {pathname}=new URL(url);
  if(pathname==='/oauth/access_token'){
   assert.equal(opts.body.get('code'),'valid');
   return Response.json({access_token:'short'});
  }
  if(pathname==='/access_token')return Response.json({access_token:'secret-value',expires_in:7*86400});
  if(pathname==='/refresh_access_token'){
   renewed=true;
   return Response.json({access_token:'renewed-token',expires_in:60*86400});
  }
  if(pathname.endsWith('/me'))return Response.json({username:'FanPage',id:'456',followers_count:30});
  if(pathname.endsWith('/insights')){
   assert.equal(opts.headers.Authorization,'Bearer renewed-token');
   return Response.json({data:['views','likes','comments'].map(name=>({name,total_value:{value:5}}))});
  }
  if(pathname.endsWith('/media'))return Response.json({data:[]});
  throw Error('Unexpected request');
 };
 const {admin,instagramAction,refresh}=await clientReports(adapter,[],mock,env);
 const {campaign}=await admin({action:'create',client:'Client',title:'Demo',start_date:dayAt(-7),end_date:dayAt()});
 const email='admin@example.com';
 const start=handle=>instagramAction(email,{action:'instagramStart',campaign,handle});
 const finish=(state,actor=email,id=campaign)=>instagramAction(actor,{action:'instagramFinish',state,code:'valid',campaign:id});
 await assert.rejects(finish((await start('wrong')).state),/does not match/);
 const {url,state}=await start('@fanpage');
 assert.equal(new URL(url).searchParams.get('redirect_uri'),env.IG_REDIRECT_URI);
 assert.ok(!url.includes(env.IG_APP_SECRET));
 await assert.rejects(finish(state,'other@example.com'),/expired/);
 await assert.rejects(finish(state,email,2),/expired/);
 await finish(state);
 await assert.rejects(finish(state),/already used/);
 await refresh();
 assert.ok(renewed);
 const result=await admin({action:'list',campaign});
 assert.equal(result.rows.length,7);
 assert.equal(result.links[0].status,'Synced');
 assert.ok(!JSON.stringify(result).includes('renewed-token'));
 assert.ok(!adapter.get('SELECT secret FROM ig_connections').secret.includes('renewed-token'));
 await admin({action:'disconnect',campaign,handle:'fanpage'});
 assert.equal(adapter.get('SELECT count(*) AS n FROM ig_connections').n,0);
 await assert.rejects(instagramAction(email,{action:'instagramSync',campaign,handle:'fanpage'}),/Connect/);
});
