/* A reset password is temporary: the person must choose their own at first sign-in.
   Runs the real handlers against an in-memory store. Needs no network. */
const Module=require('module');const store=new Map();
const blob={put:async(p,b)=>{store.set(p,Buffer.from(b));return{}},get:async p=>store.has(p)?{statusCode:200,stream:new Response(store.get(p)).body}:{statusCode:404},del:async p=>{store.delete(p)},list:async()=>({blobs:[]})};
const o=Module._load;Module._load=function(r,...a){return r==='@vercel/blob'?blob:o.call(this,r,...a)};
Object.assign(process.env,{BLOB_READ_WRITE_TOKEN:'x',JWT_SECRET:'test-secret-test-secret-test-secret-12345',OWNER_EMAIL:'owner@example.com',OWNER_PASSWORD:'OwnerPass123!'});
global.fetch=async()=>({ok:true,status:200,json:async()=>({id:'x'})});
const h=require(require('path').resolve(__dirname,'..')+'/api/_handlers/auth');
let ip=0;const call=(body,token)=>new Promise(r=>{const res={status(c){this.c=c;return this},json(x){r({c:this.c,b:x})},setHeader(){},end(){r({})}};h({method:'POST',url:'/api/auth',query:{},headers:{host:'x','x-forwarded-for':'7.7.7.'+(++ip),...(token?{authorization:'Bearer '+token}:{})},body},res)});
let fails=0;const ok=(n,c,x)=>{console.log((c?'PASS ':'FAIL ')+n+(x?'  '+x:''));if(!c)fails++;};
(async()=>{
  const TEMP='TempOnce7Pass', MINE='MyOwnPass9Word';
  let r=await call({action:'signup',name:'Test Guest',email:'test.guest@example.com',password:'Original1Pass',phone:'1'});ok('a guest account exists',r.c===201);
  r=await call({action:'signin',email:'owner@example.com',password:'OwnerPass123!'});const owner=r.b.token;ok('owner signs in',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:'Original1Pass'});ok('a normal sign-in is not flagged',r.c===200&&!r.b.user.mustChangePassword);
  r=await call({action:'set-first-password',newPassword:MINE},r.b.token);ok('no flag, no first-password change',r.c===400);
  r=await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);ok('the owner sets a temporary password',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});const tok=r.b.token;
  ok('signing in with it works and is flagged',r.c===200&&r.b.user.mustChangePassword===true);
  r=await call({action:'set-first-password',newPassword:MINE});ok('it needs a signed-in person',r.c===401);
  r=await call({action:'set-first-password',newPassword:'weak'},tok);ok('a weak password is refused',r.c===400);
  r=await call({action:'set-first-password',newPassword:TEMP},tok);ok('the temporary one cannot be reused',r.c===400&&/different/i.test(r.b.error),r.b.error);
  r=await call({action:'set-first-password',newPassword:MINE},tok);ok('their own password is saved and the flag cleared',r.c===200&&!r.b.user.mustChangePassword&&!!r.b.token);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});ok('the temporary password stops working',r.c===401);
  r=await call({action:'signin',email:'test.guest@example.com',password:MINE});ok('their own works, no flag',r.c===200&&!r.b.user.mustChangePassword);
  r=await call({action:'set-first-password',newPassword:'Another9Pass'},r.b.token);ok('it cannot be used again to change it without a reset',r.c===400);
  await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});
  const t2=r.b.token;r=await call({action:'update-password',currentPassword:TEMP,newPassword:'ViaProfile3Pass'},t2);
  r=await call({action:'signin',email:'test.guest@example.com',password:'ViaProfile3Pass'});ok('changing it from the profile also clears the flag',r.c===200&&!r.b.user.mustChangePassword);
  /* the optional email switch right after choosing a password: no emailed code */
  await call({action:'admin-reset-password',email:'test.guest@example.com',newPassword:TEMP},owner);
  r=await call({action:'signin',email:'test.guest@example.com',password:TEMP});const t3=r.b.token;
  r=await call({action:'set-first-email',newEmail:'me@personal.example'},t3);ok('no email switch before the password is chosen',r.c===400);
  r=await call({action:'set-first-password',newPassword:MINE},t3);const t4=r.b.token;
  r=await call({action:'set-first-email',newEmail:'not-an-email'},t4);ok('a bad address is refused',r.c===400);
  r=await call({action:'set-first-email',newEmail:'me@personal.example'},t4);ok('the email switches with no code',r.c===200&&r.b.user.email==='me@personal.example');
  r=await call({action:'signin',email:'me@personal.example',password:MINE});ok('they sign in with the new email',r.c===200);
  r=await call({action:'signin',email:'test.guest@example.com',password:MINE});ok('the old email no longer signs in',r.c===401);
  r=await call({action:'set-first-email',newEmail:'again@personal.example'},t4);ok('the switch works only once',r.c===400||r.c===401);
  console.log(fails?'\n'+fails+' FAILED':'\nALL PASSED');process.exit(fails?1:0);
})();
