import {createDecipheriv,timingSafeEqual} from 'crypto';
import {getSupabaseAdmin} from '../../../../lib/server/paymentSecurity';
import {hasCommunityPartnerAccess} from '../../../../lib/server/communityAccess';
function decrypt(row){const raw=process.env.CREATOR_BOT_ENCRYPTION_KEY||'';const key=/^[a-f0-9]{64}$/i.test(raw)?Buffer.from(raw,'hex'):Buffer.from(raw,'base64');if(key.length!==32)throw new Error('Bot encryption is unavailable');const d=createDecipheriv('aes-256-gcm',key,Buffer.from(row.token_iv,'base64'));d.setAuthTag(Buffer.from(row.token_auth_tag,'base64'));return Buffer.concat([d.update(Buffer.from(row.token_ciphertext,'base64')),d.final()]).toString('utf8');}
async function sendMessage(token,chatId,text,replyMarkup){const response=await fetch('https://api.telegram.org/bot'+token+'/sendMessage',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatId,text,reply_markup:replyMarkup,disable_web_page_preview:true})});if(!response.ok)throw new Error('Telegram sendMessage failed');}
export default async function handler(req,res){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).end();}
 const id=String(req.query.botId||'');if(!/^[0-9a-f-]{36}$/i.test(id))return res.status(404).end();
 try{
  const db=getSupabaseAdmin();const {data:row,error}=await db.from('creator_telegram_bots').select('*').eq('id',id).eq('status','active').maybeSingle();if(error)throw error;if(!row)return res.status(404).end();
  const expected=Buffer.from(row.webhook_secret||'');const supplied=Buffer.from(String(req.headers['x-telegram-bot-api-secret-token']||''));if(expected.length!==supplied.length||!expected.length||!timingSafeEqual(expected,supplied))return res.status(401).end();
  if(!(await hasCommunityPartnerAccess(db,row.creator_user_id))){await db.from('creator_telegram_bots').update({status:'disabled',updated_at:new Date().toISOString()}).eq('id',id);return res.status(200).json({ok:true});}
  const update=req.body||{};const message=update.message;const text=String(message?.text||'').trim();const chatId=message?.chat?.id;if(!chatId)return res.status(200).json({ok:true});
  const token=decrypt(row);const deploymentHost=String(process.env.VERCEL_URL||'').trim();const requestHost=String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();const configuredBase=process.env.VERCEL_ENV==='production'?(process.env.NEXT_PUBLIC_APP_URL||'https://abbaa-carraa-ethiopia.vercel.app'):(deploymentHost?'https://'+deploymentHost:(process.env.NEXT_PUBLIC_APP_URL||'https://abbaa-carraa-ethiopia.vercel.app'));const app=new URL(configuredBase).origin;
  if(/^\/start(?:\s|$)/i.test(text)||/^\/help(?:\s|$)/i.test(text)){
   await sendMessage(token,chatId,'Welcome! This is the Telegram bot for @'+row.bot_username+'. Browse this creator’s approved offers on Abbaa Carraa Ethiopia. Participation, payment verification and tickets remain controlled by the platform.',{inline_keyboard:[[{text:'Browse pools',web_app:{url:app+'/listings'}}]]});
  }else if(/^\/pools(?:\s|$)/i.test(text)){
   const [{data:pools,error:poolError},{data:shops,error:shopError}]=await Promise.all([
    db.from('pools').select('id,prize_name,program_type,offers_paused').eq('created_by',row.creator_user_id).eq('status','active').eq('lifecycle_status','active').limit(8),
    db.from('shops').select('id,shop_username,shop_name,prize_name,offers_paused').eq('owner_id',row.creator_user_id).eq('status','active').limit(8)
   ]);
   if(poolError)throw poolError;if(shopError)throw shopError;
   const buttons=[
    ...(pools||[]).map(p=>[{text:(String(p.prize_name||'View pool').slice(0,48)+(p.offers_paused?' · Reservations paused':'')),url:app+'/pools/'+p.id}]),
    ...(shops||[]).map(s=>[{text:(String(s.prize_name||s.shop_name||'Shop offer').slice(0,48)+(s.offers_paused?' · Reservations paused':'')),url:app+'/shops/'+encodeURIComponent(s.shop_username)}])
   ].slice(0,8);
   if(!buttons.length)buttons.push([{text:'Browse pools',web_app:{url:app+'/listings'}}]);
   await sendMessage(token,chatId,'Approved pools and active shop offers connected to this creator:',{inline_keyboard:buttons});
  }else{
   await sendMessage(token,chatId,'Use /pools to view this creator’s active pools or /help for assistance.');
  }
  return res.status(200).json({ok:true});
 }catch(error){console.error('Creator Telegram webhook error:',error);return res.status(200).json({ok:true});}
}
