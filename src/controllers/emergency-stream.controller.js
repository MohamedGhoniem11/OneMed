import { httpError } from "../utils/http-error.js";
import { runEmergencyTypedTurn } from "../services/emergency-responder-ai.js";
import { MAX_CONTINUATION } from "../services/emergency-responder-history.js";

function input(req) {
  const b=req.body, keys=new Set(["message","language","continuationId"]);
  if (!req.is("application/json") || Object.keys(req.query||{}).length || !b || typeof b!=="object" || Array.isArray(b) ||
     Object.keys(b).some(k=>!keys.has(k)) || typeof b.message!=="string" || !b.message.trim() ||
     b.message.length>1000 || Array.from(b.message).some(ch=>{const n=ch.charCodeAt(0);return n===127 || (n<32 && ![9,10,13].includes(n));}) ||
     (Object.hasOwn(b,"language") && !["ar","en"].includes(b.language)) ||
     (Object.hasOwn(b,"continuationId") && (typeof b.continuationId!=="string" || !b.continuationId || b.continuationId.length>MAX_CONTINUATION)))
    throw httpError(400,"Invalid first-aid question");
  return b;
}

export async function streamEmergencyTurn(req,res,next) {
  const client = new AbortController();
  const closed = () => { if (!res.writableEnded) client.abort(); };
  res.once("close",closed);
  const frame = value => { if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(value) + "\n"); };
  try {
    const b=input(req);
    const answer=await runEmergencyTypedTurn(req.params.token,b.message,{
      req,language:b.language||"en",continuationId:b.continuationId,signal:client.signal,
      onReady:() => {
        if (res.destroyed) return;
        res.set({"Content-Type":"application/x-ndjson; charset=utf-8","Cache-Control":"private, no-store, no-transform",
          "X-Accel-Buffering":"no","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"});
        res.flushHeaders();
        frame({type:"status",stage:"checking"});
      },
      onChunk:text=>frame({type:"chunk",text}),
    });
    if (res.destroyed) return;
    frame({type:"done",answer}); res.end();
  } catch (error) {
    if (res.destroyed) return;
    if (!res.headersSent) return next(error);
    const status=[400,401,403,404,409,410,429,501].includes(error?.status)?error.status:503;
    frame({type:"error",status,retryable:status===503||status===429,
      ...(error?.retryAfterSeconds ? {retryAfterSeconds:error.retryAfterSeconds}:{})}); res.end();
  } finally { res.off("close",closed); }
}
