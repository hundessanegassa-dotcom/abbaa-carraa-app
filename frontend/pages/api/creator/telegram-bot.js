import { createCipheriv,createDecipheriv,randomBytes } from 'crypto';
import { getSupabaseAdmin,getAuthenticatedUser } from '../../../lib/server/paymentSecurity';
function encryptionKey(){const raw=process.env.CREATOR_BOT_ENCRYPTION_KEY||'';const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,'hex'):Buffer.from(raw,'base64');if(key.length!==32)throw new Error('Creator bot encryption key must decode to 32 bytes');return key;}
function encryptToken(token){const iv=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv);const ciphertext=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);return {token_ciphertext:ciphertext.toString('base64'),token_iv:iv.toString('base64'),token_auth_tag:cipher.getAuthTag().toString('base64')};}
function decryptToken(row){const decipher=createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(row.token_iv,'base64'));decipher.setAuthTag(Buffer.from(row.token_auth_tag,'base64'));return Buffer.concat([decipher.update(Buffer.from(row.token_ciphertext,'base64')),decipher.final()]).toString('utf8');}
async function isApprovedCreator(db,userId){
 const checks=await Promise.all([
  db.from('agents').select('id').eq('user_id',userId).eq('is_approved',true).eq('status','active').limit(1),
  db.from('vendors').select('id').eq('user_id',userId).eq('is_approved',true).eq('verified',true).eq('status','active').limit(1),
  db.from('organizations').select('id').eq('user_id',userId).eq('is_approved',true).eq('verified',true).eq('status','active').limit(1),
  db.from('pool_creators').select('id').eq('user_id',userId).eq('verification_status','verified').limit(1),
  db.from('shops').select('id').eq('owner_id',userId).eq('status','active').limit(1)
 ]);
 return checks.some(x=>!x.error&&x.data?.length);
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const db=getSupabaseAdmin();
 try{
  const user=await getAuthenticatedUser(req);if(!user)return res.status(401).json({error:'Sign in required.'});
  const {data:existing,error:readError}=await db.from('creator_telegram_bots').select('id,bot_username,bot_display_name,status,connected_at').eq('creator_user_id',user.id).maybeSingle();
  if(readError)throw readError;
  if(req.method==='GET')return res.status(200).json({bot:existing||null});
  if(req.method==='DELETE'){
   if(existing?.status==='active'){
    const {data:row,error}=await db.from('creator_telegram_bots').select('*').eq('id',existing.id).single();if(error)throw error;
    const token=decryptToken(row);
    const response=await fetch('https://api.telegram.org/bot'+token+'/deleteWebhook',{method:'POST'});
    const result=await response.json();
    if(!response.ok||!result.ok)throw new Error('Telegram could not disconnect this webhook.');
    const {error:updateError}=await db.from('creator_telegram_bots').update({status:'disabled',updated_at:new Date().toISOString()}).eq('id',existing.id);
    if(updateError)throw updateError;
   }
   return res.status(200).json({success:true});
  }
  if(req.method!=='POST'){res.setHeader('Allow','GET, POST, DELETE');return res.status(405).json({error:'Method not allowed'});}
  if(!(await isApprovedCreator(db,user.id)))return res.status(403).json({error:'Only approved Agents, Vendors, Organizations and Shop creators can connect a bot.'});
  const token=typeof req.body?.token==='string'?req.body.token.trim():'';
  if(!/^\d{5,15}:[A-Za-z0-9_-]{25,}$/.test(token))return res.status(400).json({error:'Enter a valid token issued by Telegram BotFather.'});
  const meResponse=await fetch('https://api.telegram.org/bot'+token+'/getMe');
  const me=await meResponse.json();if(!meResponse.ok||!me.ok||!me.result?.is_bot||!me.result?.username) return res.status(400).json({error:'Telegram could not verify this bot token.'});
  const deploymentHost=String(process.env.VERCEL_URL||'').trim();
  const forwardedHost=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();
  const appUrl=process.env.VERCEL_ENV==='production'
    ? (process.env.NEXT_PUBLIC_APP_URL||'https://abbaa-carraa-ethiopia.vercel.app')
    : (deploymentHost?'https://'+deploymentHost:(process.env.NEXT_PUBLIC_APP_URL||(forwardedHost?'https://'+forwardedHost:'')));
  let origin;try{const parsed=new URL(appUrl);if(parsed.protocol!=='https:'&&process.env.NODE_ENV==='production')throw new Error();origin=parsed.origin;}catch{return res.status(503).json({error:'Configure the application HTTPS URL first.'});}
  const id=existing?.id||randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  const secret=randomBytes(32).toString('hex');
  const encrypted=encryptToken(token);
  const row={id,creator_user_id:user.id,bot_username:me.result.username,bot_display_name:me.result.first_name||null,...encrypted,webhook_secret:secret,status:'active',updated_at:new Date().toISOString()};
  const {error:saveError}=await db.from('creator_telegram_bots').upsert(row,{onConflict:'creator_user_id'});
  if(saveError)throw saveError;
  const webhookUrl=origin+'/api/bot/creator/'+id;
  const hookResponse=await fetch('https://api.telegram.org/bot'+token+'/setWebhook',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:webhookUrl,secret_token:secret,allowed_updates:['message']})});
  const hook=await hookResponse.json();
  if(!hookResponse.ok||!hook.ok){await db.from('creator_telegram_bots').update({status:'disabled'}).eq('id',id);return res.status(502).json({error:'Bot was verified but Telegram webhook setup failed. Check whether another webhook is already configured.'});}
  return res.status(200).json({success:true,bot:{username:me.result.username,displayName:me.result.first_name,deepLink:'https://t.me/'+me.result.username}});
 }catch(error){console.error('Creator Telegram bot connection failed:',error);return res.status(500).json({error:error.message==='Creator bot encryption key must decode to 32 bytes'?'Creator bot encryption key is not configured on the server.':'Could not connect the Telegram bot.'});}
}
